// pnpm mockup build <name>.src.html <name>.html [--ref origin/main] [--site berghald]
// pnpm mockup check <folder> [--widths 390,1280] [--out <dir>] [--save-round]
// pnpm mockup shot <folder> [--width 760]
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { buildMockup } from './build'
import { checkFolder, formatReport } from './check'
import { shootFolder } from './shot'

const USAGE = `pnpm mockup build <name>.src.html <name>.html [--ref origin/main] [--site berghald]
pnpm mockup check <folder> [--widths 390,1280] [--out <dir>] [--save-round]
pnpm mockup shot <folder> [--width 760]`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    ref: { type: 'string' },
    site: { type: 'string' },
    out: { type: 'string' },
    widths: { type: 'string' },
    width: { type: 'string' },
    'save-round': { type: 'boolean' },
  },
})
// pnpm runs the script from the repo root; paths are meant from where it was called.
const path = (value: string) => resolve(process.env.INIT_CWD ?? process.cwd(), value)
const [command, first, second] = positionals

if (command === 'build' && first && second) {
  const out = path(second)
  const built = await buildMockup({
    source: path(first),
    out,
    ...(values.ref && { ref: values.ref }),
    ...(values.site && { site: values.site }),
  })
  console.log(`${out}: ${built.states} states, theme at ${built.commit}`)
  if (built.clashes.length > 0) {
    const names = built.clashes.map((name) => `.${name}`).join(', ')
    console.warn(
      `Warning: the site's public CSS also styles ${names}. Rename in the mock-up, unless you mean the site's look.`,
    )
  }
} else if (command === 'check' && first) {
  const report = await checkFolder({
    dir: path(first),
    ...(values.out && { out: path(values.out) }),
    ...(values.widths && { widths: values.widths.split(',').map(Number) }),
    saveRound: values['save-round'] ?? false,
  })
  console.log(formatReport(report))
  if (report.errors.length + report.problems.length > 0) process.exitCode = 1
} else if (command === 'shot' && first && /^[1-9]\d*$/.test(values.width ?? '760')) {
  const taken = await shootFolder({
    dir: path(first),
    ...(values.width && { width: Number(values.width) }),
  })
  for (const shot of taken.shots) console.log(shot)
  for (const file of taken.skipped) console.log(`${file}: skipped, it has frames.`)
  for (const problem of taken.problems) console.error(problem)
  if (taken.problems.length > 0) process.exitCode = 1
} else {
  console.error(USAGE)
  process.exitCode = 1
}
