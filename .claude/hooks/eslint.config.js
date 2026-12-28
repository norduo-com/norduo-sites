// .claude/ is outside every package: without this the pre-commit ESLint run finds no config.
import { config } from '../../packages/config/eslint.config.js'

export default config({ tsconfigRootDir: import.meta.dirname })
