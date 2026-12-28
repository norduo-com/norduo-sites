import { InvitePage } from '@norduo/cms/admin'
import { type CmsBindings, readInvite, requestNewInvite } from '@norduo/cms/server'
import * as Sentry from '@sentry/cloudflare'
import { data } from 'react-router'

import cms from '../../cms.config'
import { cloudflare } from '../context'
import { i18n } from '../i18n'
import { notFound } from '../not-found'
import type { Route } from './+types/bod'

/*
 * The page behind the link in an invite email: outside /vefstjorn, so it shows before signing
 * in. workers/cache.ts keeps it out of every cache.
 */

export function meta(_: Route.MetaArgs) {
  return [
    { title: i18n.t('invite.pageTitle', { ns: 'vefstjorn' }) },
    { name: 'robots', content: 'noindex' },
  ]
}

/** Without billing there are no invites, so there is no such page. */
function askingBilling(context: Route.LoaderArgs['context'], token: string) {
  // The CMS's view of the bindings: wrangler.jsonc has no BILLING until billing is deployed.
  const bindings: CmsBindings = context.get(cloudflare).env
  if (!bindings.BILLING) notFound()
  return {
    billing: bindings.BILLING,
    siteId: cms.site.id,
    token,
    reportError: (error: unknown) => void Sentry.captureException(error),
  }
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const invite = await readInvite(askingBilling(context, params.token))
  return data({ invite }, { status: invite ? 200 : 503 })
}

/** The one form on the page: send a new link to the address first invited. */
export async function action({ context, params }: Route.ActionArgs) {
  return requestNewInvite(askingBilling(context, params.token))
}

export default function Invite({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <div data-vefstjorn>
      <InvitePage site={cms.site} invite={loaderData.invite} renewal={actionData} />
    </div>
  )
}
