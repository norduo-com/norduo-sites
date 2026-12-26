import subscriptionIs from './locales/is/subscription.json'
import vefstjornIs from './locales/is/vefstjorn.json'

/** Vefstjórn's own strings, the `vefstjorn` namespace. The site adds `cms` and `site`. */
export const vefstjornResources = {
  is: { ...vefstjornIs, subscription: subscriptionIs },
} as const
