import { useEffect, useState } from 'react'

import type { SessionAnswer } from '../subscription'
import type { AdminApi } from './api'

/**
 * What the signed-in user may open (Áskrift: the site has it, billing is connected and they are
 * an administrator), and whether this is their first visit. Asking also tells billing they were
 * seen, so billing answers the welcome once: a later answer without it never takes it back.
 */
export function useSession(api: AdminApi): SessionAnswer {
  const [session, setSession] = useState<SessionAnswer>({ subscription: false })
  useEffect(() => {
    api.session().then(
      (answer) => {
        setSession((last) => ({ ...last, ...answer }))
      },
      () => {
        // Expected when the session can't be read: the menu just has no Áskrift, and the
        // screen the user opens says what is wrong.
      },
    )
  }, [api])
  return session
}
