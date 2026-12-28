/*
 * A client's Vefstjórn users: the only code that changes them, together with Cloudflare Access.
 *
 * The database holds what should be so, and Access is made to match it. A change is written
 * here first, then to Access, and is complete (and logged) only when Access has it too. One that
 * stops half way stays visible on the user as `opening` or `closing`, or as an invite not sent.
 */
import type { InviteRenewal, InviteState, UserRole } from '@norduo/cms/subscription'
import { and, desc, eq, exists, gte, isNull, lt, ne, or, type SQL } from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { alias } from 'drizzle-orm/sqlite-core'

import type { InviteRequest, UserChanged, UserError } from '../admin/contract'
import type { Env } from '../app'
import { appendAudit } from '../db/append'
import { clients, clientUsers, emailsSent, invites } from '../db/schema'
import { type AccessApi, accessApi, AccessError, otherWayIn, setList } from './access'
import { inviteMessage, send } from './email'

export const INVITE_DAYS = 30
/** How often a new link can be made for an address. */
const RENEW_WAIT_MS = 60 * 60 * 1000
/** Longer than the calls one change makes can take. */
const LOCK_MS = 90_000
/** Who the log names for what the daily clean-up does. */
const SYSTEM = 'system'

type Db = DrizzleD1Database
type Client = typeof clients.$inferSelect
type User = typeof clientUsers.$inferSelect
type Invite = typeof invites.$inferSelect

export interface Refused {
  ok: false
  error: UserError
}
export type Outcome = UserChanged | Refused

const done: UserChanged = { ok: true }
const refused = (error: UserError): Refused => ({ ok: false, error })

/** The code of an error that is safe to log: never its message. */
const codeOf = (error: unknown) => {
  if (!(error instanceof Error)) return 'unknown'
  return 'code' in error ? String(error.code) : error.name
}

/** What a failed Access call means to whoever asked. Anything else is a bug: rethrown. */
function accessFailure(what: string, error: unknown): Refused {
  if (!(error instanceof AccessError)) throw error
  console.warn(what, error.code)
  if (error.code === 'policy_not_ours') return refused('policy_not_ours')
  return refused(error.code === 'policy_not_attached' ? 'not_configured' : 'access_failed')
}

interface Access {
  api: AccessApi
  appId: string
  policyId: string
}

/** Undefined when a setting is missing: then nothing may be changed. */
function accessOf(env: Env, client: Client): Access | undefined {
  const api = accessApi(env)
  const { accessAppId: appId, accessPolicyId: policyId } = client
  return api && appId && policyId ? { api, appId, policyId } : undefined
}

/** What an invite needs: Access, somewhere to send the email from, and the site to link to. */
function inviting(env: Env, client: Client) {
  const access = accessOf(env, client)
  const { EMAIL: email } = env
  const { siteUrl } = client
  return access && email && siteUrl ? { access, email, siteUrl } : undefined
}
type Inviting = NonNullable<ReturnType<typeof inviting>>

const userIs = (clientId: number, email: string) =>
  and(eq(clientUsers.clientId, clientId), eq(clientUsers.email, email))

const invitesOf = (clientId: number, email: string) =>
  and(eq(invites.clientId, clientId), eq(invites.email, email))

const isExpired = (user: User, now: string) =>
  user.status === 'invited' && user.inviteExpiresAt !== null && user.inviteExpiresAt < now

/**
 * True for a row that may stop being an administrator: it isn't one, or another one remains.
 * For someone who has signed in, the other must have too; for an invite, another invite that
 * can still be used will do. In the `where` of one statement, so two requests can't both pass.
 */
function mayStopBeingAdmin(db: Db, now: string): SQL | undefined {
  const other = alias(clientUsers, 'other')
  const another = (usable: SQL | undefined) =>
    exists(
      db
        .select({ id: other.id })
        .from(other)
        .where(
          and(
            eq(other.clientId, clientUsers.clientId),
            ne(other.id, clientUsers.id),
            eq(other.role, 'admin'),
            ne(other.accessState, 'closing'),
            usable,
          ),
        ),
    )
  return or(
    ne(clientUsers.role, 'admin'),
    // Already decided: this is another try.
    eq(clientUsers.accessState, 'closing'),
    and(eq(clientUsers.status, 'invited'), lt(clientUsers.inviteExpiresAt, now)),
    and(eq(clientUsers.status, 'active'), another(eq(other.status, 'active'))),
    and(
      eq(clientUsers.status, 'invited'),
      another(
        or(
          eq(other.status, 'active'),
          isNull(other.inviteExpiresAt),
          gte(other.inviteExpiresAt, now),
        ),
      ),
    ),
  )
}

/**
 * Runs `change` as the only one writing the client's Access policy: it is replaced whole, so
 * two writers could put back what the other had taken out.
 */
async function onClient<T>(
  env: Env,
  clientId: number,
  change: (db: Db, client: Client) => Promise<T>,
): Promise<T | Refused> {
  const db = drizzle(env.DB)
  const now = Date.now()
  const until = new Date(now + LOCK_MS).toISOString()
  const [client] = await db
    .update(clients)
    .set({ accessLockedUntil: until })
    .where(
      and(
        eq(clients.id, clientId),
        or(
          isNull(clients.accessLockedUntil),
          lt(clients.accessLockedUntil, new Date(now).toISOString()),
        ),
      ),
    )
    .returning()
  if (!client) {
    const [known] = await db.select().from(clients).where(eq(clients.id, clientId))
    return refused(known ? 'busy' : 'not_found')
  }
  try {
    return await change(db, client)
  } finally {
    await db
      .update(clients)
      .set({ accessLockedUntil: null })
      .where(and(eq(clients.id, clientId), eq(clients.accessLockedUntil, until)))
  }
}

/** Makes the client's policy list everyone who should get in, and no one else. */
async function sync(db: Db, access: Access, clientId: number) {
  const now = new Date().toISOString()
  const [users, links] = await db.batch([
    db.select().from(clientUsers).where(eq(clientUsers.clientId, clientId)),
    db.select().from(invites).where(eq(invites.clientId, clientId)),
  ])
  await setList(
    access.api,
    access.policyId,
    users.filter((u) => u.accessState !== 'closing' && !isExpired(u, now)).map((u) => u.email),
    new Set([...users, ...links].map((row) => row.email)),
  )
}

/** The application, once it is known to use the client's policy: else the list does nothing. */
async function applicationOf(access: Access) {
  const application = await access.api.application(access.appId)
  if (!application.policies?.some((p) => p.id === access.policyId)) {
    throw new AccessError('policy_not_attached')
  }
  return application
}

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

export async function hashToken(token: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return hex(new Uint8Array(digest))
}

const newestInvite = async (db: Db, clientId: number, email: string): Promise<Invite | undefined> =>
  (
    await db
      .select()
      .from(invites)
      .where(invitesOf(clientId, email))
      .orderBy(desc(invites.id))
      .limit(1)
  )[0]

/**
 * A new link for a user: opens Access, logs it, sends the email. Older links stop working only
 * once the new one is on its way, so a failure leaves the person what they had.
 */
async function sendLink(
  env: Env,
  db: Db,
  client: Client,
  needs: Inviting,
  user: User,
  log: { actor: string; action: 'user.invited' | 'user.invite_resent' },
): Promise<Outcome> {
  const now = new Date()
  const at = now.toISOString()
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * 86_400_000).toISOString()
  const token = hex(crypto.getRandomValues(new Uint8Array(16)))
  const lapsed = isExpired(user, at)
  const [, inserted] = await db.batch([
    db
      .update(clientUsers)
      .set({
        invitedAt: at,
        inviteExpiresAt: expiresAt,
        accessState: lapsed ? 'opening' : user.accessState,
      })
      .where(eq(clientUsers.id, user.id)),
    db
      .insert(invites)
      .values({
        clientId: client.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tokenHash: await hashToken(token),
        createdAt: at,
        expiresAt,
      })
      .returning(),
  ])
  const invite = inserted[0]
  if (!invite) throw new Error('No invite row')

  try {
    await sync(db, needs.access, client.id)
    await applicationOf(needs.access)
  } catch (error) {
    return accessFailure('invite', error)
  }
  await db.batch([
    db.update(clientUsers).set({ accessState: 'open' }).where(eq(clientUsers.id, user.id)),
    appendAudit(db, {
      clientId: client.id,
      actor: log.actor,
      action: log.action,
      detail: { email: user.email, role: user.role },
      createdAt: at,
    }),
  ])

  // The row first: a second run of this invite finds it and sends nothing.
  const key = `invite:${String(invite.id)}`
  const [claimed] = await db
    .insert(emailsSent)
    .values({ clientId: client.id, key, kind: 'invite', recipient: user.email, createdAt: at })
    .onConflictDoNothing()
    .returning()
  if (!claimed) return done
  try {
    await send(
      needs.email,
      inviteMessage({
        to: user.email,
        name: user.name,
        role: user.role,
        link: new URL(`/bod/${token}`, needs.siteUrl).href,
        expiresAt,
        days: INVITE_DAYS,
        site: {
          url: needs.siteUrl,
          name: client.siteName,
          brandColor: client.brandColor,
          logoUrl: client.logoUrl,
        },
      }),
    )
  } catch (error) {
    const code = codeOf(error)
    console.warn('inviteEmail', code)
    await db.update(emailsSent).set({ error: code }).where(eq(emailsSent.key, key))
    return refused('send_failed')
  }
  await db.batch([
    db.update(emailsSent).set({ sentAt: new Date().toISOString() }).where(eq(emailsSent.key, key)),
    db
      .update(invites)
      .set({ replacedAt: at })
      .where(
        and(
          invitesOf(client.id, user.email),
          lt(invites.id, invite.id),
          isNull(invites.replacedAt),
        ),
      ),
  ])
  return done
}

export function inviteUser(
  env: Env,
  clientId: number,
  request: InviteRequest,
  actor: string,
): Promise<Outcome> {
  return onClient(env, clientId, async (db, client) => {
    const needs = inviting(env, client)
    if (!needs) return refused('not_configured')
    const [user] = await db
      .insert(clientUsers)
      .values({
        clientId,
        email: request.email,
        name: request.name,
        role: request.role,
        status: 'invited',
        accessState: 'opening',
        createdAt: new Date().toISOString(),
      })
      .onConflictDoNothing()
      .returning()
    if (!user) return refused('exists')
    return sendLink(env, db, client, needs, user, { actor, action: 'user.invited' })
  })
}

/** `inviteId` is the link being replaced, so that pressing twice sends one email. */
export function resendInvite(
  env: Env,
  clientId: number,
  userId: number,
  inviteId: number | null,
  actor: string,
): Promise<Outcome> {
  return onClient(env, clientId, async (db, client) => {
    const needs = inviting(env, client)
    if (!needs) return refused('not_configured')
    const [user] = await db
      .select()
      .from(clientUsers)
      .where(and(eq(clientUsers.id, userId), eq(clientUsers.clientId, clientId)))
    if (!user) return refused('not_found')
    if (user.status !== 'invited' || user.accessState === 'closing') return refused('changed')
    const newest = await newestInvite(db, clientId, user.email)
    if ((newest?.id ?? null) !== inviteId) return refused('changed')
    return sendLink(env, db, client, needs, user, { actor, action: 'user.invite_resent' })
  })
}

export async function changeRole(
  env: Env,
  clientId: number,
  userId: number,
  role: UserRole,
  actor: string,
): Promise<Outcome> {
  const db = drizzle(env.DB)
  const theirs = and(eq(clientUsers.id, userId), eq(clientUsers.clientId, clientId))
  const [user] = await db.select().from(clientUsers).where(theirs)
  if (!user) return refused('not_found')
  if (user.accessState === 'closing') return refused('changed')
  if (user.role === role) return done

  const at = new Date().toISOString()
  const changed = await db
    .update(clientUsers)
    .set({ role })
    .where(
      and(
        theirs,
        eq(clientUsers.role, user.role),
        ne(clientUsers.accessState, 'closing'),
        role === 'admin' ? undefined : mayStopBeingAdmin(db, at),
      ),
    )
    .returning()
  if (!changed.length) return refused(role === 'admin' ? 'changed' : 'last_admin')
  await db.batch([
    // A link not yet used now invites to the new role.
    db
      .update(invites)
      .set({ role })
      .where(and(invitesOf(clientId, user.email), isNull(invites.acceptedAt))),
    appendAudit(db, {
      clientId,
      actor,
      action: 'user.role_changed',
      detail: { email: user.email, role, from: user.role },
      createdAt: at,
    }),
  ])
  return done
}

/**
 * Takes a row marked `closing` out of Access and then out of the database. It answers ok only
 * once the address is off the list, the application's sessions are ended and no other rule
 * lets it in.
 */
async function finishRemoval(
  env: Env,
  db: Db,
  access: Access,
  user: User,
  log: { actor: string; action: 'user.removed' | 'user.invite_expired' },
): Promise<Outcome> {
  let keeps: UserChanged['keeps']
  try {
    await sync(db, access, user.clientId)
    const application = await applicationOf(access)
    if (otherWayIn(application, access.policyId, user.email)) {
      const ours = (env.NORDUO_EMAILS ?? '').split(',').map((email) => email.trim().toLowerCase())
      // Norduo's own people get in by Norduo's rule whatever a client's list says.
      if (!ours.includes(user.email) && log.actor.toLowerCase() !== user.email) {
        console.warn('removeUser', 'still_allowed')
        return refused('still_allowed')
      }
      keeps = 'norduo'
    }
    await access.api.revokeTokens(access.appId)
  } catch (error) {
    return accessFailure('removeUser', error)
  }
  await db.batch([
    db.delete(clientUsers).where(eq(clientUsers.id, user.id)),
    appendAudit(db, {
      clientId: user.clientId,
      actor: log.actor,
      action: log.action,
      detail: { email: user.email, role: user.role },
      createdAt: new Date().toISOString(),
    }),
  ])
  return keeps ? { ok: true, keeps } : done
}

export function removeUser(
  env: Env,
  clientId: number,
  userId: number,
  actor: string,
): Promise<Outcome> {
  return onClient(env, clientId, async (db, client) => {
    const access = accessOf(env, client)
    if (!access) return refused('not_configured')
    const theirs = and(eq(clientUsers.id, userId), eq(clientUsers.clientId, clientId))
    const at = new Date().toISOString()
    const [user] = await db
      .update(clientUsers)
      .set({ accessState: 'closing' })
      .where(and(theirs, mayStopBeingAdmin(db, at)))
      .returning()
    if (!user) {
      const [known] = await db.select().from(clientUsers).where(theirs)
      return refused(known ? 'last_admin' : 'not_found')
    }
    // Withdrawn from now on, so the link can't ask for another while Access is being changed.
    await db
      .update(invites)
      .set({ withdrawnAt: at })
      .where(and(invitesOf(clientId, user.email), isNull(invites.withdrawnAt)))
    return finishRemoval(env, db, access, user, { actor, action: 'user.removed' })
  })
}

/**
 * The daily clean-up: removes invites nobody used within `INVITE_DAYS`, and takes another try
 * at removals Access did not go through with. One failure doesn't stop the rest.
 */
export async function expireInvites(env: Env, now = new Date()) {
  const db = drizzle(env.DB)
  const at = now.toISOString()
  const due = or(
    eq(clientUsers.accessState, 'closing'),
    and(eq(clientUsers.status, 'invited'), lt(clientUsers.inviteExpiresAt, at)),
  )
  const rows = await db.select().from(clientUsers).where(due)
  let removed = 0
  let failed = 0
  for (const row of rows) {
    try {
      const outcome = await onClient(env, row.clientId, async (db, client) => {
        const access = accessOf(env, client)
        if (!access) return refused('not_configured')
        // Asked again under the lock: a sign-in or a new link that came first wins.
        const [user] = await db
          .update(clientUsers)
          .set({ accessState: 'closing' })
          .where(and(eq(clientUsers.id, row.id), due))
          .returning()
        if (!user) return undefined
        // An admin's removal withdrew the link: finishing it is a removal, not an expiry.
        const newest = await newestInvite(db, user.clientId, user.email)
        return finishRemoval(env, db, access, user, {
          actor: SYSTEM,
          action:
            isExpired(user, at) && !newest?.withdrawnAt ? 'user.invite_expired' : 'user.removed',
        })
      })
      if (outcome?.ok) removed += 1
      else if (outcome) {
        console.warn('expireInvites', outcome.error)
        failed += 1
      }
    } catch (error) {
      console.error('expireInvites', codeOf(error))
      failed += 1
    }
  }
  return { removed, failed }
}

/** What the link in an invite email leads to on the site `site`. */
export async function findInvite(db: Db, site: string, token: string) {
  const [found] = await db
    .select({ invite: invites, client: clients })
    .from(invites)
    .innerJoin(clients, eq(clients.id, invites.clientId))
    .where(and(eq(invites.tokenHash, await hashToken(token)), eq(clients.siteId, site)))
  if (!found || found.invite.replacedAt) return { state: 'invalid' as const }
  const { invite } = found
  const [user] = await db.select().from(clientUsers).where(userIs(invite.clientId, invite.email))
  const state: InviteState = invite.withdrawnAt
    ? 'withdrawn'
    : invite.acceptedAt || user?.status === 'active'
      ? 'accepted'
      : invite.expiresAt < new Date().toISOString()
        ? 'expired'
        : !user || user.accessState === 'closing'
          ? 'withdrawn'
          : 'valid'
  return { state, ...found, user }
}

/** "b•••@daemi.example": enough to know which inbox to look in. */
export const maskEmail = (email: string) =>
  `${email.slice(0, 1)}•••${email.slice(email.indexOf('@'))}`

/**
 * The person whose link ran out asks for another. It goes to the address first invited and no
 * other, at most once an hour. A withdrawn invite can't be asked for again.
 */
export async function renewInvite(env: Env, site: string, token: string): Promise<InviteRenewal> {
  const found = await findInvite(drizzle(env.DB), site, token)
  if (found.state !== 'expired') return { state: found.state }
  const { clientId, email, name, role } = found.invite
  const outcome = await onClient(env, clientId, async (db, client) => {
    // Asked again under the lock: it may have been withdrawn or renewed meanwhile.
    const again = await findInvite(db, site, token)
    if (again.state !== 'expired') return refused('changed')
    const needs = inviting(env, client)
    if (!needs) return refused('not_configured')
    const newest = await newestInvite(db, clientId, email)
    if (newest && Date.parse(newest.createdAt) > Date.now() - RENEW_WAIT_MS) {
      return refused('too_soon')
    }
    // The clean-up may have removed them already, or been stopped half way: `sendLink` opens
    // Access again for a row whose invite has run out.
    const user =
      again.user ??
      (
        await db
          .insert(clientUsers)
          .values({
            clientId,
            email,
            name,
            role,
            status: 'invited',
            accessState: 'opening',
            createdAt: new Date().toISOString(),
          })
          .returning()
      )[0]
    if (!user) return refused('changed')
    return sendLink(env, db, client, needs, user, { actor: email, action: 'user.invite_resent' })
  })
  if (outcome.ok) return { state: 'sent', email: maskEmail(email) }
  return { state: outcome.error === 'too_soon' ? 'too_soon' : 'failed' }
}
