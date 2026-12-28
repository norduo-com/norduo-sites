// .claude/ is outside every package: without this the pre-commit ESLint run finds no config.
import { config } from '../../packages/config/eslint-factory.js'

export default config({ tsconfigRootDir: import.meta.dirname })
