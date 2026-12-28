import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'

import is from './locales/is.json'

void i18next.use(initReactI18next).init({
  lng: 'is',
  resources: { is: { stjornbord: is } },
  defaultNS: 'stjornbord',
  // React escapes what it draws.
  interpolation: { escapeValue: false },
  initAsync: false,
})

export { i18next }
