import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'

import { emailsSent } from './db/schema'

export interface Attachment {
  content: Uint8Array
  filename: string
  type: string
  disposition: 'attachment' | 'inline'
  /** What an inline picture is referred to by: `cid:<contentId>`. */
  contentId?: string
}

/** The message shape of Cloudflare Email Service's `send()`. */
export interface Email {
  from: { email: string; name: string }
  replyTo: string
  to: string
  subject: string
  html: string
  text: string
  attachments: Attachment[]
}

export interface Mailer {
  send(email: Email): Promise<unknown>
}

/**
 * True when the error says the message was not taken: Email Service names its refusals with a
 * code, and a malformed call is a TypeError. Anything else leaves it unknown.
 */
const notSent = (error: unknown) =>
  error instanceof TypeError ||
  (error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code.startsWith('E_'))

export type SendResult = 'sent' | 'already' | 'unknown'

/**
 * Sends the email `key` names unless it has been sent. The row is written first, so two runs
 * can't both send it, and marked once the message is taken. A send the service refused is tried
 * again by a later run; one whose outcome nobody knows (the Worker died on it) never is, since
 * it may have gone.
 */
export async function sendOnce(
  db: DrizzleD1Database,
  mailer: Mailer,
  { key, clientId, kind, email }: { key: string; clientId: number; kind: string; email: Email },
  now = new Date(),
): Promise<SendResult> {
  const claimed = await db
    .insert(emailsSent)
    .values({ clientId, key, kind, recipient: email.to, createdAt: now.toISOString() })
    .onConflictDoNothing()
    .run()
  if (claimed.meta.changes !== 1) {
    const again = await db
      .update(emailsSent)
      .set({ error: null, recipient: email.to })
      .where(and(eq(emailsSent.key, key), isNull(emailsSent.sentAt), isNotNull(emailsSent.error)))
      .run()
    if (again.meta.changes !== 1) {
      const [row] = await db.select().from(emailsSent).where(eq(emailsSent.key, key))
      return row?.sentAt ? 'already' : 'unknown'
    }
  }

  try {
    await mailer.send(email)
  } catch (error) {
    if (notSent(error)) {
      const reason = error instanceof Error && 'code' in error ? String(error.code) : 'TypeError'
      await db.update(emailsSent).set({ error: reason }).where(eq(emailsSent.key, key))
    }
    throw error
  }
  await db.update(emailsSent).set({ sentAt: now.toISOString() }).where(eq(emailsSent.key, key))
  return 'sent'
}
