/*
 * Cloudflare Access, which decides who gets into a site's Vefstjórn. Billing owns one reusable
 * policy per client, on that site's Access application, and keeps its list equal to the users
 * in the database.
 * https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/
 */

const API = 'https://api.cloudflare.com/client/v4'
const TIMEOUT_MS = 10_000

export interface AccessEnv {
  CF_ACCOUNT_ID?: string
  /** A Cloudflare API token limited to the client policies and applications. A secret. */
  ACCESS_API_TOKEN?: string
}

/** An include rule, e.g. `{ email: { email: "…" } }`. */
type Rule = Record<string, Record<string, unknown>>

interface Policy {
  name: string
  decision: string
  include: Rule[]
  require?: Rule[]
  exclude?: Rule[]
  [key: string]: unknown
}

export interface Application {
  policies?: { id: string; decision: string; include?: Rule[] }[]
}

/** A call that failed, or whose outcome is unknown. `code` is safe to log. */
export class AccessError extends Error {
  readonly code: string

  constructor(code: string) {
    super(code)
    this.code = code
  }
}

export function accessApi({ CF_ACCOUNT_ID: account, ACCESS_API_TOKEN: token }: AccessEnv) {
  if (!account || !token) return null

  async function call(method: string, path: string, body?: unknown): Promise<unknown> {
    let status: number
    let answer: unknown
    try {
      const response = await fetch(
        `${API}/accounts/${encodeURIComponent(account ?? '')}/access/${path}`,
        {
          method,
          headers: {
            authorization: `Bearer ${token ?? ''}`,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      )
      status = response.status
      answer = await response.json()
    } catch (error) {
      throw new AccessError(error instanceof Error ? error.name : 'unreachable')
    }
    const { success, result } = (answer ?? {}) as { success?: boolean; result?: unknown }
    if (status >= 300 || !success) throw new AccessError(`status_${String(status)}`)
    return result
  }

  const id = encodeURIComponent
  return {
    policy: async (policyId: string) => (await call('GET', `policies/${id(policyId)}`)) as Policy,
    savePolicy: (policyId: string, policy: Policy) =>
      call('PUT', `policies/${id(policyId)}`, policy),
    application: async (appId: string) => (await call('GET', `apps/${id(appId)}`)) as Application,
    /** Ends every session of the application: everyone signs in again, where they may. */
    revokeTokens: (appId: string) => call('POST', `apps/${id(appId)}/revoke_tokens`),
  }
}

export type AccessApi = NonNullable<ReturnType<typeof accessApi>>

/** What the list holds when nobody is a user: Access takes no policy without a rule. */
export const NOBODY = 'nobody@example.invalid'

/** Fields of a policy that Access sets itself. */
const READ_ONLY = ['id', 'uid', 'created_at', 'updated_at', 'app_count', 'reusable']

const emailOf = (rule: Rule) => {
  const email = rule.email?.email
  return Object.keys(rule).length === 1 && typeof email === 'string' ? email.toLowerCase() : null
}

const sameList = (listed: (string | null)[], wanted: string[]) =>
  listed.length === wanted.length && wanted.every((email) => listed.includes(email))

/**
 * Makes the policy list exactly `wanted`, and reads it back. It refuses a policy that holds
 * anything billing did not put there (`known` is every address it ever has), so a wrong id in
 * the database can't wipe someone else's access.
 */
export async function setList(
  api: AccessApi,
  policyId: string,
  wanted: string[],
  known: ReadonlySet<string>,
): Promise<void> {
  const policy = await api.policy(policyId)
  const listed = policy.include.map(emailOf)
  const ours =
    policy.decision === 'allow' &&
    !policy.require?.length &&
    !policy.exclude?.length &&
    listed.every((email) => email !== null && (email === NOBODY || known.has(email)))
  if (!ours) throw new AccessError('policy_not_ours')

  const list = wanted.length ? wanted : [NOBODY]
  if (sameList(listed, list)) return

  // The PUT replaces the whole policy, so what billing doesn't manage goes back as it was read.
  const kept = Object.fromEntries(
    Object.entries(policy).filter(([field]) => !READ_ONLY.includes(field)),
  )
  await api.savePolicy(policyId, {
    ...(kept as Policy),
    include: list.map((email) => ({ email: { email } })),
  })
  const saved = await api.policy(policyId)
  if (!sameList(saved.include.map(emailOf), list)) throw new AccessError('not_saved')
}

/** Rules that never let a person in by their address. */
const NOT_BY_ADDRESS = new Set([
  'service_token',
  'any_valid_service_token',
  'certificate',
  'common_name',
])

/** Whether a rule could let `email` in. A rule this can't judge counts as yes. */
const mayAdmit = (rule: Rule, email: string) =>
  Object.entries(rule).some(([kind, value]) => {
    if (kind === 'email') return String(value.email).toLowerCase() === email
    if (kind === 'email_domain') return email.endsWith(`@${String(value.domain).toLowerCase()}`)
    return !NOT_BY_ADDRESS.has(kind)
  })

/** Whether a policy other than the client's own lets `email` into the application. */
export const otherWayIn = (application: Application, policyId: string, email: string) =>
  (application.policies ?? []).some(
    (policy) =>
      policy.id !== policyId &&
      (policy.decision === 'allow' || policy.decision === 'bypass') &&
      // A policy listed without its rules can't be judged either.
      (policy.include ?? [{ unknown: {} }]).some((rule) => mayAdmit(rule, email)),
  )
