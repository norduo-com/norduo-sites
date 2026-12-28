import type { ClientPage, ClientUser, UserChanged, UserError } from '@norduo/billing/admin'
import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ExpiredContext, Refused, send, SignInExpired } from '../api'
import { dayOf, time } from '../format'
import { InviteDialog, RemoveDialog, RoleDialog } from './UserDialogs'

/** These refusals leave a change half made, which only the list can show. */
const LEAVES_A_TRACE: readonly UserError[] = [
  'access_failed',
  'policy_not_ours',
  'still_allowed',
  'send_failed',
  'changed',
]
const TOAST_MS = 6_000

/** One change to the client's users. */
export interface Change {
  method: 'POST' | 'PATCH' | 'DELETE'
  path: string
  body?: object
  /** What to say once it is done. */
  done: (answer: UserChanged) => string
}

type Open =
  | { kind: 'invite' }
  | { kind: 'role'; user: ClientUser }
  | { kind: 'remove'; user: ClientUser }
  | null

export function Users({ data, refresh }: { data: ClientPage; refresh: () => Promise<void> }) {
  const { t } = useTranslation()
  const expire = useContext(ExpiredContext)
  const [open, setOpen] = useState<Open>(null)
  const [busy, setBusy] = useState(false)
  /** Why the change in the open dialog was refused. */
  const [refusal, setRefusal] = useState<string>()
  /** A change that stopped half way, told on the card. */
  const [problem, setProblem] = useState<string>()
  const [toast, setToast] = useState<string>()

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => {
      setToast(undefined)
    }, TOAST_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [toast])

  const base = `clients/${String(data.row.id)}/users`

  function show(next: Open) {
    setRefusal(undefined)
    setOpen(next)
  }

  /** Says it is done only when billing does. */
  async function run({ method, path, body, done }: Change) {
    setBusy(true)
    setRefusal(undefined)
    setProblem(undefined)
    setToast(undefined)
    try {
      const answer = await send(method, `${base}${path}`, body)
      await refresh()
      setOpen(null)
      setToast(done(answer))
    } catch (error) {
      if (error instanceof SignInExpired) {
        expire()
        return
      }
      const code = error instanceof Refused ? error.code : null
      console.warn('users', code ?? (error instanceof Error ? error.name : 'Error'))
      const message = t(`users.error.${code ?? 'unknown'}`)
      // Without an answer nobody knows what was done, so the list is read again.
      if (code === null || LEAVES_A_TRACE.includes(code)) {
        await refresh()
        setOpen(null)
        setProblem(message)
      } else if (open) setRefusal(message)
      else setProblem(message)
    } finally {
      setBusy(false)
    }
  }

  const resend = (user: ClientUser) =>
    void run({
      method: 'POST',
      path: `/${String(user.id)}/resend`,
      body: { inviteId: user.inviteId },
      done: () => t('users.done.resent', { email: user.email }),
    })

  const shared = {
    busy,
    refusal,
    onClose: () => {
      show(null)
    },
    onSubmit: (change: Change) => void run(change),
  }

  return (
    <section className="card">
      <div className="row between">
        <h2>{t('users.title')}</h2>
        <button
          type="button"
          className="btn sm"
          onClick={() => {
            show({ kind: 'invite' })
          }}
        >
          {t('users.invite')}
        </button>
      </div>
      {problem && (
        <p className="alert" role="alert">
          {problem}
        </p>
      )}
      {data.users.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>{t('users.user')}</th>
                <th>{t('users.role')}</th>
                <th>{t('users.status')}</th>
                <th>
                  <span className="sr-only">{t('users.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.users.map((user) => (
                <tr key={user.id}>
                  <td>
                    <b>{user.name ?? user.email}</b>
                    {user.name && <small>{user.email}</small>}
                  </td>
                  <td>{t(`users.${user.role}`)}</td>
                  <td>
                    <UserStatus user={user} />
                  </td>
                  <td>
                    <RowActions
                      user={user}
                      busy={busy}
                      onResend={() => {
                        resend(user)
                      }}
                      onRole={() => {
                        show({ kind: 'role', user })
                      }}
                      onRemove={() => {
                        show({ kind: 'remove', user })
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="sub">{t('users.none')}</p>
      )}
      {open?.kind === 'invite' && <InviteDialog {...shared} />}
      {open?.kind === 'role' && <RoleDialog user={open.user} {...shared} />}
      {open?.kind === 'remove' && <RemoveDialog user={open.user} {...shared} />}
      {/* Always there, so that what appears in it is read out. */}
      <div role="status" className="toasts">
        {toast && <p className="toast">{toast}</p>}
      </div>
    </section>
  )
}

function UserStatus({ user }: { user: ClientUser }) {
  const { t } = useTranslation()
  const sent = user.invitedAt ? dayOf(t, user.invitedAt) : null
  const until = user.inviteExpiresAt ? dayOf(t, user.inviteExpiresAt) : null

  const [tone, label, note] = ((): [string, string, string | null] => {
    if (user.accessState === 'closing') {
      return ['r', t('users.closing'), t('users.closingNote')]
    }
    if (user.status === 'active') {
      const seen = user.lastSeenAt
      return [
        '',
        t('users.active'),
        seen ? t('users.lastSeen', { date: dayOf(t, seen), time: time(seen) }) : null,
      ]
    }
    const dates = sent && until ? { date: sent, until } : null
    if (user.expired) return ['g', t('users.expired'), dates && t('users.ranOut', dates)]
    if (user.accessState === 'opening') {
      return ['r', t('users.notOpened'), dates && t('users.sentNot')]
    }
    if (!user.inviteSent) return ['r', t('users.notSent'), t('users.sentNot')]
    return ['o', t('users.invited'), dates && t('users.sent', dates)]
  })()

  return (
    <>
      <span className={`pill ${tone}`}>{label}</span>
      {note && <small className="mt-1">{note}</small>}
    </>
  )
}

function RowActions({
  user,
  busy,
  onResend,
  onRole,
  onRemove,
}: {
  user: ClientUser
  busy: boolean
  onResend: () => void
  onRole: () => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const link = (label: string, onClick: () => void) => (
    <button
      type="button"
      className="lnk"
      disabled={busy}
      // The same words stand on every row: say whose.
      aria-label={t('users.actionFor', { action: label, email: user.email })}
      onClick={onClick}
    >
      {label}
    </button>
  )
  if (user.accessState === 'closing') {
    return <div className="actions">{link(t('users.retry'), onRemove)}</div>
  }
  const invited = user.status === 'invited'
  // Not yet used, and still usable: taking it back is withdrawing it.
  const withdraws = invited && !user.expired
  return (
    <div className="actions">
      {invited && link(t(user.expired ? 'users.sendNew' : 'users.resend'), onResend)}
      {link(t('users.changeRole'), onRole)}
      {link(t(withdraws ? 'users.withdraw' : 'users.remove'), onRemove)}
    </div>
  )
}
