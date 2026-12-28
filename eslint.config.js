// For the root's own files, which are outside every package: without this the pre-commit ESLint run
// finds no config. A package's own config still wins inside it.
import { config } from './packages/config/eslint-factory.js'

export default config({ tsconfigRootDir: import.meta.dirname })
