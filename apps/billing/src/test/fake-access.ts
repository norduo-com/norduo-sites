/*
 * A stand-in for the parts of the Cloudflare Access API that billing calls, for tests and local
 * development. Application `app-x` uses the reusable policy `policy-x`. It answers in the shape
 * the API documents, and like it, a PUT replaces the whole policy.
 */
export const FAKE_API = 'https://api.cloudflare.com/client/v4/accounts/test-account/access/'
export const FAKE_ACCOUNT = 'test-account'
export const FAKE_TOKEN = 'test-token'

type Rule = Record<string, Record<string, unknown>>
type Policy = Record<string, unknown> & { id: string; decision: string; include: Rule[] }

/**
 * `error`: refused. `lost`: carried out, but the answer never arrives. `offline`: nothing
 * happens and nothing comes back.
 */
export type Failure = 'error' | 'lost' | 'offline'

/** What the fake reads of a request, so a Worker's, Node's and Miniflare's all do. */
export interface Asked {
  url: string
  method: string
  headers: { get: (name: string) => string | null }
  json: () => Promise<unknown>
}

export function fakeAccess() {
  const policies = new Map<string, Policy>()
  /** Policies an application has besides the client's own, e.g. Norduo's. */
  const others = new Map<string, Policy[]>()
  const detached = new Set<string>()
  const revoked: string[] = []
  const calls: string[] = []
  let failure: (call: string) => Failure | undefined = () => undefined

  const policy = (id: string) => {
    let found = policies.get(id)
    if (!found) {
      found = {
        id,
        name: `Vefstjórn ${id}`,
        decision: 'allow',
        include: [{ email: { email: 'nobody@example.invalid' } }],
        session_duration: '24h',
        reusable: true,
        created_at: '2030-01-01T00:00:00Z',
      }
      policies.set(id, found)
    }
    return found
  }

  const answer = (result: unknown, status = 200) =>
    Response.json({ success: status < 300, errors: [], result }, { status })

  async function respond(request: Asked, path: string): Promise<Response> {
    const [kind, id = '', action] = path.split('/')
    if (kind === 'policies' && request.method === 'GET') return answer(policy(id))
    if (kind === 'policies' && request.method === 'PUT') {
      const body = (await request.json()) as Policy
      if (!body.include.length) return answer(null, 400)
      policies.set(id, { ...body, id })
      return answer(policies.get(id))
    }
    if (kind === 'apps' && action === 'revoke_tokens') {
      revoked.push(id)
      return answer(null, 202)
    }
    if (kind === 'apps' && request.method === 'GET') {
      const own = detached.has(id) ? [] : [policy(id.replace(/^app-/, 'policy-'))]
      return answer({ id, policies: [...own, ...(others.get(id) ?? [])] })
    }
    return answer(null, 404)
  }

  return {
    revoked,
    /** `METHOD path` of every call, in order. */
    calls,
    /** The addresses a policy lets in, sorted. */
    list: (policyId: string) =>
      policy(policyId)
        .include.map((rule) => String(rule.email?.email))
        .filter((email) => !email.endsWith('.invalid'))
        .sort(),
    policy,
    /** Adds a second policy to an application, e.g. one letting a whole domain in. */
    addPolicy: (appId: string, include: Rule[], decision = 'allow') => {
      others.set(appId, [
        ...(others.get(appId) ?? []),
        { id: `other-${String(others.size)}`, decision, include },
      ])
    },
    /** The application no longer uses the client's policy. */
    detach: (appId: string) => detached.add(appId),
    /** Which calls fail from now on; `undefined` for those that work. */
    fail: (when: (call: string) => Failure | undefined) => {
      failure = when
    },
    reset() {
      policies.clear()
      others.clear()
      detached.clear()
      revoked.length = 0
      calls.length = 0
      failure = () => undefined
    },
    async fetch(request: Asked): Promise<Response> {
      if (request.headers.get('authorization') !== `Bearer ${FAKE_TOKEN}`) return answer(null, 403)
      const path = request.url.slice(FAKE_API.length)
      const call = `${request.method} ${path}`
      calls.push(call)
      const failed = failure(call)
      if (failed === 'error') return answer(null, 500)
      if (failed === 'offline') throw new TypeError('fetch failed')
      const response = await respond(request, path)
      if (failed === 'lost') throw new DOMException('The operation timed out.', 'TimeoutError')
      return response
    },
  }
}
