import { RuleTester } from 'eslint'
import { afterAll, describe, it } from 'vitest'

import { paletteColours } from './palette-colours.js'

RuleTester.describe = describe
RuleTester.it = it
RuleTester.afterAll = afterAll

const tester = new RuleTester({
  languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
})

const jsx = (className) => `const a = <div className=${className} />`
const palette = (name) => ({ messageId: 'palette', data: { name } })

tester.run('palette-colours', paletteColours, {
  valid: [
    jsx('"bg-vs-surface text-vs-muted border-vs-line"'),
    jsx('"hover:bg-vs-bg bg-vs-warn-bg border-transparent"'),
    // Not colours, though the prefix is the same.
    jsx('"text-sm text-2xl border-2 border-t bg-none"'),
    // Text on an ink fill has no role.
    jsx('"text-white"'),
    jsx('{`vs-card ${x}`}'),
    jsx("{tone === 'error' ? 'vs-error' : 'sr-only'}"),
    // Outside className a string is only a string.
    "const a = 'bg-neutral-100'",
    // A member's name is not the constant of the same name.
    "const base = 'bg-neutral-100'; const a = (styles) => <p className={styles.base} />",
    "const base = 'bg-neutral-100'; const a = <p className={cx({ base: true })} />",
  ],
  invalid: [
    { code: jsx('"p-2 bg-neutral-100"'), errors: [palette('bg-neutral-100')] },
    { code: jsx('"text-slate-950"'), errors: [palette('text-slate-950')] },
    { code: jsx('"border-t-mauve-50"'), errors: [palette('border-t-mauve-50')] },
    { code: jsx('"bg-white"'), errors: [palette('bg-white')] },
    { code: jsx('"md:hover:!bg-white/80"'), errors: [palette('md:hover:!bg-white/80')] },
    { code: jsx('"text-red-700!"'), errors: [palette('text-red-700!')] },
    { code: jsx('{`flex ${x} text-green-900`}'), errors: [palette('text-green-900')] },
    { code: jsx("{`flex ${on ? 'bg-green-100' : ''}`}"), errors: [palette('bg-green-100')] },
    {
      code: jsx("{on ? 'bg-blue-100' : 'text-blue-900'}"),
      errors: [palette('bg-blue-100'), palette('text-blue-900')],
    },
    { code: jsx("{on && 'border-red-700'}"), errors: [palette('border-red-700')] },
    { code: jsx("{cx('p-2', { 'bg-white': on })}"), errors: [palette('bg-white')] },
    {
      code: "const warn = 'bg-red-100'; const a = <p className={cx({ warn })} />",
      errors: [palette('bg-red-100')],
    },
    // Classes kept in a constant, reported once however often it is used.
    {
      code: `const TONE = 'bg-orange-100'
        const a = <><p className={TONE} /><p className={TONE} /></>`,
      errors: [palette('bg-orange-100')],
    },
    {
      code: `const TONES = { ok: 'vs-badge', warn: 'text-orange-900' }
        const a = (tone) => <p className={TONES[tone]} />`,
      errors: [palette('text-orange-900')],
    },
  ],
})
