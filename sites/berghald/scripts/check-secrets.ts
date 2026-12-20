/**
 * Runs in `deploy` and `deploy:preview`. Warns about each secret the site needs that its Worker
 * lacks, as that otherwise only shows as a feature silently dropped (docs/ops.md, Secrets).
 *
 *   tsx scripts/check-secrets.ts production|preview
 *
 * Always exits 0. Reads names only, as the API never returns a secret's value, and never prints
 * wrangler's output: it holds plain vars and account details, and CI logs are public.
 */
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

/** Every secret both Workers need, and what happens without it. Add a new secret here. */
const REQUIRED: Record<string, string> = {
  ENQUIRY_SECRET: 'enquiry photos and email links are dropped',
  PREVIEW_SECRET: 'Forskoða draft previews do not open',
  TURNSTILE_SECRET: 'the quote form refuses every enquiry',
  R2_ACCOUNT_ID: 'video upload fails',
  R2_ACCESS_KEY_ID: 'video upload fails',
  R2_SECRET_ACCESS_KEY: 'video upload fails',
  SENTRY_DSN: 'Worker errors are not reported',
  SENTRY_ADMIN_DSN: 'Vefstjórn errors are not reported',
}

/** Per wrangler call: `versions view` sometimes hangs, and must not hold up a deploy. */
const timeout = Number(process.env.SECRETS_CHECK_TIMEOUT_MS) || 60_000

/** Runs wrangler and reads its JSON. Errors carry a fixed message, never wrangler's output. */
function wrangler(...args: string[]): unknown {
  const command = `wrangler ${args[0]} ${args[1]}`
  const result = spawnSync('wrangler', args, {
    cwd: join(import.meta.dirname, '..'),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout,
  })
  if (result.error) {
    const timedOut = (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT'
    throw new Error(`${command} ${timedOut ? 'timed out' : 'could not run'}`)
  }
  if (result.status !== 0) throw new Error(`${command} failed`)
  try {
    return JSON.parse(result.stdout)
  } catch {
    throw new Error(`${command} gave unreadable output`)
  }
}

interface Named {
  name: string
  type?: string
}

/** Production is deployed, so its secrets are the Worker's own. */
function productionSecrets(worker: string): string[] {
  const secrets = wrangler('secret', 'list', '--name', worker) as Named[]
  return secrets.map((secret) => secret.name)
}

/**
 * The preview Worker only gets version uploads, so its secrets are on the newest version, which
 * the next upload inherits them from. (`versions secret list` crashes in wrangler 4.171.)
 */
function previewSecrets(worker: string): string[] {
  const versions = wrangler('versions', 'list', '--name', worker, '--json') as {
    id: string
    number: number
  }[]
  const [newest] = [...versions].sort((a, b) => b.number - a.number)
  if (!newest) throw new Error('it has no versions')
  const version = wrangler('versions', 'view', newest.id, '--name', worker, '--json') as {
    resources: { bindings: Named[] }
  }
  return version.resources.bindings
    .filter((binding) => binding.type === 'secret_text')
    .map((binding) => binding.name)
}

const TARGETS: Record<string, { worker: string; secrets: (worker: string) => string[] }> = {
  production: { worker: 'berghald', secrets: productionSecrets },
  preview: { worker: 'berghald-preview', secrets: previewSecrets },
}

/** A GitHub Actions annotation, so it shows on the run and not only in its log. */
function warn(message: string) {
  console.log(`::warning::${message}`)
}

function check(name = '') {
  const target = TARGETS[name]
  if (!target) {
    warn('Secrets not checked: pass "production" or "preview".')
    return
  }
  const { worker, secrets } = target
  try {
    const present = new Set(secrets(worker))
    const missing = Object.keys(REQUIRED).filter((secret) => !present.has(secret))
    for (const secret of missing) {
      warn(`Worker ${worker} lacks the secret ${secret}: ${REQUIRED[secret]} (docs/ops.md).`)
    }
    if (missing.length === 0) console.log(`Worker ${worker} has every required secret.`)
  } catch (error) {
    // A TypeError here means the JSON had another shape; its message could quote it.
    const reason =
      error instanceof Error && error.name === 'Error' ? error.message : 'unexpected output'
    warn(`Secrets of Worker ${worker} not checked: ${reason}.`)
  }
}

check(process.argv[2])
