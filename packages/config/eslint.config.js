// Lints this package only. The config every package shares is in eslint-factory.js.
import { config } from './eslint-factory.js'

export default config({ tsconfigRootDir: import.meta.dirname })
