import type { ClientUser, InviteRequest } from '@norduo/billing/admin'
import { type SyntheticEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '../ui'
import type { Change } from './Users'

interface Shared {
  busy: boolean
  refusal: string | undefined
  onClose: () => void
  onSubmit: (change: Change) => void
}

/** The dialog's last part: why it was refused, a way out and the button that does it. */
function Buttons({
  busy,
  refusal,
  onClose,
  label,
  working,
  danger = false,
}: Pick<Shared, 'busy' | 'refusal' | 'onClose'> & {
  label: string
  working: string
  danger?: boolean
}) {
  const { t } = useTranslation()
  return (
    <>
      {refusal && (
        <p className="alert" role="alert">
          {refusal}
        </p>
      )}
      <div className="btns">
        <button type="button" className="btn sec" disabled={busy} onClick={onClose}>
          {t('users.cancel')}
        </button>
        <button type="submit" className={danger ? 'btn danger' : 'btn'} disabled={busy}>
          {busy && <span className="spin" aria-hidden="true" />}
          {busy ? working : label}
        </button>
      </div>
    </>
  )
}

const submitting = (submit: () => void) => (event: SyntheticEvent) => {
  event.preventDefault()
  submit()
}

type Role = InviteRequest['role']

function RoleField({ value, onChange }: { value: Role; onChange: (role: Role) => void }) {
  const { t } = useTranslation()
  return (
    <label className="fld">
      {t('users.role')}
      <select
        className="inp"
        value={value}
        onChange={(event) => {
          onChange(event.target.value === 'admin' ? 'admin' : 'editor')
        }}
      >
        <option value="editor">{t('users.editor')}</option>
        <option value="admin">{t('users.admin')}</option>
      </select>
    </label>
  )
}

export function InviteDialog({ onSubmit, ...shared }: Shared) {
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState<Role>('editor')
  return (
    <Dialog title={t('users.inviteDialog.title')} busy={shared.busy} onClose={shared.onClose}>
      <form
        onSubmit={submitting(() => {
          const body: InviteRequest = { email, name: name || null, role }
          onSubmit({
            method: 'POST',
            path: '',
            body,
            done: () => t('users.done.invited', { email: email.trim().toLowerCase() }),
          })
        })}
      >
        <label className="fld">
          {t('users.email')}
          <input
            className="inp"
            type="email"
            required
            maxLength={254}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value)
            }}
          />
        </label>
        <label className="fld">
          {t('users.name')}
          <input
            className="inp"
            maxLength={100}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
            }}
          />
        </label>
        <RoleField value={role} onChange={setRole} />
        <p className="sub">{t('users.inviteDialog.note')}</p>
        <Buttons
          {...shared}
          label={t('users.inviteDialog.submit')}
          working={t('users.inviteDialog.working')}
        />
      </form>
    </Dialog>
  )
}

export function RoleDialog({ user, onSubmit, ...shared }: Shared & { user: ClientUser }) {
  const { t } = useTranslation()
  const [role, setRole] = useState<Role>(user.role)
  return (
    <Dialog title={t('users.roleDialog.title')} busy={shared.busy} onClose={shared.onClose}>
      <form
        onSubmit={submitting(() => {
          onSubmit({
            method: 'PATCH',
            path: `/${String(user.id)}`,
            body: { role },
            done: () => t('users.done.role'),
          })
        })}
      >
        <p>{user.email}</p>
        <RoleField value={role} onChange={setRole} />
        <Buttons
          {...shared}
          label={t('users.roleDialog.submit')}
          working={t('users.roleDialog.working')}
        />
      </form>
    </Dialog>
  )
}

export function RemoveDialog({ user, onSubmit, ...shared }: Shared & { user: ClientUser }) {
  const { t } = useTranslation()
  const withdraws = user.status === 'invited' && !user.expired && user.accessState !== 'closing'
  const words = withdraws ? 'users.withdrawDialog' : 'users.removeDialog'
  return (
    <Dialog title={t(`${words}.title`)} busy={shared.busy} onClose={shared.onClose}>
      <form
        onSubmit={submitting(() => {
          onSubmit({
            method: 'DELETE',
            path: `/${String(user.id)}`,
            done: ({ keeps }) =>
              t(keeps ? 'users.done.removedKeeps' : 'users.done.removed', { email: user.email }),
          })
        })}
      >
        <p>{t(`${words}.text`, { email: user.email })}</p>
        <Buttons
          {...shared}
          danger
          label={t(`${words}.submit`)}
          working={t('users.removeDialog.working')}
        />
      </form>
    </Dialog>
  )
}
