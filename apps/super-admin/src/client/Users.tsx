import type { ClientPage, ClientUser } from '@norduo/billing/admin'
import { useTranslation } from 'react-i18next'

import { dayOf } from '../format'

export function Users({ data }: { data: ClientPage }) {
  const { t } = useTranslation()
  return (
    <section className="card">
      <div>
        <h2>{t('users.title')}</h2>
        <p className="sub">{t('users.lead', { name: data.row.name, site: data.row.site })}</p>
      </div>
      {data.users.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>{t('users.user')}</th>
                <th>{t('users.role')}</th>
                <th>{t('users.status')}</th>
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="sub">{t('users.none')}</p>
      )}
    </section>
  )
}

function UserStatus({ user }: { user: ClientUser }) {
  const { t } = useTranslation()
  const invited = user.status === 'invited'
  const when = invited ? user.invitedAt : user.lastSeenAt
  return (
    <>
      <span className={invited ? 'pill o' : 'pill'}>
        {t(invited ? 'users.invited' : 'users.active')}
      </span>
      {when && (
        <small className="mt-1">
          {t(invited ? 'users.sent' : 'users.lastSeen', { date: dayOf(t, when) })}
        </small>
      )}
    </>
  )
}
