// Fails the build when the 3D hero chunk is over budget (issue #43, architecture.md §7).
// The scene is a dynamic import of app/hero-scene/hero-scene.ts, so Vite emits it as
// build/client/assets/hero-scene-<hash>.js with three inlined (nothing else imports three).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const BUDGET_KB = 150
const dir = new URL('../build/client/assets/', import.meta.url).pathname

const chunks = readdirSync(dir).filter((f) => /^hero-scene-.*\.js$/.test(f))
if (chunks.length === 0) {
  console.error(`check-hero-size: no hero-scene chunk in ${dir}. Was it renamed or inlined?`)
  process.exit(1)
}

let total = 0
for (const file of chunks) {
  const kb = gzipSync(readFileSync(join(dir, file))).length / 1024
  console.log(`check-hero-size: ${file} ${kb.toFixed(1)} KB gzip`)
  total += kb
}
if (total > BUDGET_KB) {
  console.error(`check-hero-size: ${total.toFixed(1)} KB gzip is over the ${BUDGET_KB} KB budget`)
  process.exit(1)
}
