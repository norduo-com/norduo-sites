import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { expect, test } from '@playwright/test'

import { buildMockup } from '../src/build'
import { checkFolder, type CheckOptions } from '../src/check'

const SOURCE = `<title>Prufa</title>
<style>
  .pulse { animation: pulse 1s infinite; }
  @keyframes pulse { 50% { opacity: 0.5 } }
  @media (prefers-reduced-motion: reduce) { .pulse { animation: none; } }
</style>
<template data-state="list" data-title="List" data-label="My reading: the list">
  <div class="vs"><main class="vs-main">
    <h1>Verkefni</h1>
    <section class="vs-card">
      <p>Prufuverkefni <b>eitt</b> af tveimur</p>
      <p class="pulse">Hleður…</p>
      <button type="button" class="vs-btn vs-save">Vista</button>
    </section>
  </main></div>
</template>
<template data-state="empty" data-title="Empty" data-label='Owner, #1: "show a sentence"'>
  <div class="vs"><main class="vs-main"><p>Ekkert hér enn.</p></main></div>
</template>`

const inTest = (name: string) => test.info().outputPath(name)

/** A folder of mock-ups; `check` runs the checker over it, screenshots beside it. */
function folder(files: Record<string, string>) {
  const dir = inTest('mockups')
  mkdirSync(dir, { recursive: true })
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content)
  const check = (options: Partial<CheckOptions> = {}) =>
    checkFolder({ dir, out: inTest('shots'), privateList: inTest('no-list'), ...options })
  return { dir, check }
}

async function built(source = SOURCE) {
  const mockups = folder({})
  const from = inTest('source.html')
  writeFileSync(from, source)
  const out = join(mockups.dir, 'prufa.html')
  await buildMockup({ source: from, out, ref: 'HEAD' })
  return { ...mockups, out }
}

test('a built mock-up passes at all three widths', async () => {
  const { check } = await built()
  const report = await check()
  expect(report.errors).toEqual([])
  expect(report.problems).toEqual([])
  expect(report.states).toBe(2)
})

test('the frame switches state, width and motion', async ({ page }) => {
  const { out } = await built()
  await page.goto(pathToFileURL(out).href)
  const frame = page.frameLocator('#frame')
  await expect(frame.getByRole('heading', { name: 'Verkefni', exact: true })).toBeVisible()
  await expect(page.locator('#label')).toHaveText('My reading: the list')
  await expect(frame.locator('.pulse')).toHaveCSS('animation-name', 'pulse')

  await page.getByRole('checkbox', { name: 'Reduced motion', exact: true }).check()
  await expect(frame.locator('.pulse')).toHaveCSS('animation-name', 'none')

  await page.getByRole('button', { name: 'phone', exact: true }).click()
  await expect(page.locator('#frame')).toHaveCSS('width', '390px')

  await page.getByRole('combobox', { name: 'State', exact: true }).selectOption('empty')
  await expect(frame.getByText('Ekkert hér enn.', { exact: true })).toBeVisible()
})

// Each body shows one defect the checker must name.
const BROKEN: [string, string, RegExp][] = [
  ['undefined', '<p>Verð: undefined kr.</p>', /text: "undefined"/],
  ['nan', '<p>NaN kr.</p>', /text: "NaN"/],
  ['nan-value', '<input value="NaN">', /text: "NaN"/],
  ['before', '<p>talan er<b>42</b> í dag</p>', /touching: no space before <b> "42"/],
  ['after', '<p><b>42</b>stykki</p>', /touching: no space after <b> "42"/],
  [
    'clipped',
    '<div style="height:20px;overflow:hidden;background:#eee"><p>Ein</p><p>Tvær</p></div>',
    /clipped: .*Tvær/,
  ],
  [
    'spills',
    '<div style="height:20px;background:#eee"><p>Ein</p><p>Tvær</p></div>',
    /overflow: .*Tvær.* sticks out of/,
  ],
  [
    'wide-card',
    '<div style="width:2000px;height:20px;background:#eee"></div>',
    /leaves the screen sideways/,
  ],
  [
    'dialog',
    '<div style="position:fixed;top:0;height:2000px"><p style="margin-top:1500px">Neðst</p></div>',
    /below the screen/,
  ],
  ['network', '<img src="https://example.com/a.png" alt="">', /network: .*example\.com/],
  ['image', '<img src="missing.png" alt="">', /image: missing\.png did not load/],
  ['blank', '', /empty: nothing is shown/],
]

test('each defect is found', async () => {
  const { check } = folder(
    Object.fromEntries(
      BROKEN.map(([name, body]) => [`${name}.html`, `<meta charset="utf-8"><body>${body}</body>`]),
    ),
  )
  const { problems } = await check()
  for (const [name, , expected] of BROKEN) {
    const own = problems.filter((line) => line.startsWith(`${name}.html:`))
    expect(own.join('\n'), name).toMatch(expected)
  }
})

test('what only looks like a defect passes', async () => {
  const body = `<p>(<b>42</b>), <b>PDF</b>-skjal og example<span>.com</span><br><b>2</b></p>
    <p style="display:flex"><span>Frá</span><span>Norduo</span></p>
    <div style="position:relative;overflow:hidden;height:40px;background:#eee">
      <div aria-hidden="true" style="position:absolute;right:-99px;width:300px;height:300px;background:#ccc"></div>
      <p>Ofan á</p>
    </div>
    <div style="overflow-x:auto;width:100px;white-space:nowrap">Löng tafla sem má skruna til hliðar</div>
    <p style="width:60px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Langur titill hér</p>
    <h1 style="font-size:44px;line-height:1;background:#eee">Þetta er stór<br>fyrirsögn þá.</h1>`
  const { check } = folder({ 'ok.html': `<meta charset="utf-8"><body>${body}</body>` })
  const report = await check({ widths: [390] })
  expect(report.problems).toEqual([])
})

test('a missing file and a socket are found', async () => {
  const { check } = folder({
    'file.html': '<p>Hæ</p><link rel="stylesheet" href="gone.css"><script src="gone.js"></script>',
    'socket.html': `<p>Hæ</p><script>new WebSocket('wss://example.com/live')</script>`,
  })
  const { problems } = await check()
  expect(problems.join('\n')).toContain('file.html: file: gone.css did not load')
  expect(problems.join('\n')).toContain('file.html: file: gone.js did not load')
  expect(problems.join('\n')).toContain('socket.html: network: the page requests wss://example.com')
})

test('a "#" link stays in the frame, and reduced motion keeps the script working', async ({
  page,
}) => {
  const { out } = await built(`<template data-state="a" data-title="A" data-label="My reading">
      <a href="#">Til baka</a><p id="said"></p>
    </template>
    <script>
      const match = matchMedia('(prefers-reduced-motion: reduce)').matches
      document.getElementById('said').textContent = String(match)
    </script>`)
  await page.goto(`${pathToFileURL(out).href}#a/laptop/still`)
  const frame = page.frameLocator('#frame')
  await expect(frame.locator('#said')).toHaveText('true')
  await frame.getByRole('link', { name: 'Til baka', exact: true }).click()
  await expect(frame.locator('#said')).toHaveText('true')
  await expect(frame.locator('#stage')).toHaveCount(0)
})

test('the source can sit beside its mock-up, and a changed label shows', async () => {
  const { dir, check } = folder({ 'source.html': SOURCE })
  const source = join(dir, 'source.html')
  const out = join(dir, 'prufa.html')
  await buildMockup({ source, out, ref: 'HEAD' })
  const first = await check({ saveRound: true })
  expect(first.problems).toEqual([])
  expect(first.notes).toContain('source.html: a build source, not checked as a page.')

  writeFileSync(source, SOURCE.replace('My reading: the list', 'Owner, #2: &quot;a list&quot;'))
  await buildMockup({ source, out, ref: 'HEAD' })
  expect((await check()).changes).toContain(
    'prufa.html#list:\n    - Label: My reading: the list\n    + Label: Owner, #2: "a list"',
  )
})

test('a round with script errors is not saved', async () => {
  const { dir, check } = folder({ 'a.html': '<p>Hæ</p><script>nothing()</script>' })
  const report = await check({ saveRound: true })
  expect(report.notes).toContain('Round not saved: fix the script errors first.')
  expect(existsSync(join(dir, 'round-text.json'))).toBe(false)
})

test('script errors are listed, for every state a page declares', async () => {
  const { check } = folder({
    'syntax.html': `<p>Hæ</p><script>const a = 'b''</script>`,
    'states.html': `<p id="p"></p><script>
      window.mockupStates = ['one', 'two']
      document.getElementById('p').textContent = location.hash.slice(1)
      if (location.hash === '#two') nothing()
    </script>`,
  })
  const report = await check()
  expect(report.errors.join('\n')).toMatch(/syntax\.html: .*(Unexpected|Invalid)/)
  expect(report.errors.join('\n')).toContain('states.html#two: nothing is not defined')
  expect(report.errors.join('\n')).not.toContain('states.html#one')
  expect(report.states).toBe(3)
  expect(report.notes).toContain(
    'Pages without window.mockupStates: 1. Only their opening view was checked.',
  )
})

test('wording is compared with the saved round only', async () => {
  const { dir, check } = folder({ 'a.html': '<p>Vista</p>', 'b.html': '<p>Eyða</p>' })
  expect((await check({ saveRound: true })).notes).toContain('No saved round to compare with.')

  writeFileSync(join(dir, 'a.html'), '<meta charset="utf-8"><p>Vistað</p>')
  writeFileSync(join(dir, 'b.html'), '<meta charset="utf-8"><p>Eyða</p>')
  writeFileSync(join(dir, 'c.html'), '<p>Nytt</p>')
  // Run twice: a second look must not lose the difference.
  for (let run = 0; run < 2; run++) {
    const { changes } = await check()
    expect(changes).toContain('a.html:\n    - Vista\n    + Vistað')
    expect(changes).toContain('c.html: new state')
    expect(changes.join('\n')).not.toContain('b.html')
  }
})

test('private strings are reported by place, never quoted', async () => {
  const { check } = folder({
    'a.html': `<p id="p"></p><script>document.getElementById('p').textContent = ['Invented', 'Client'].join(' ')</script>`,
    'notes.md': 'Sample\nkt. 123456-7890\n',
  })
  const list = inTest('list.txt')
  writeFileSync(list, 'invented client\n123456-7890\n')
  const { problems } = await check({ privateList: list })
  expect(problems.join('\n')).toContain('notes.md: private string in line 2 (line 2 of the list)')
  expect(problems.join('\n')).toContain('a.html: private string on screen (line 1 of the list)')
  expect(problems.join('\n')).not.toMatch(/invented|123456/i)
})

test('a listed name in a URL or a long image path is not printed', async () => {
  // Put together by the script, so only the findings could print it.
  const { check } = folder({
    'a.html': `<meta charset="utf-8"><p>Hæ</p><img id="long" alt=""><script>
      const name = ['Invented', 'Þing'].join(' ')
      new Image().src = 'https://example.com/?who=' + encodeURIComponent(name)
      new WebSocket('wss://example.com/' + name)
      new Image().src = name + '.png'
      document.getElementById('long').src = 'x'.repeat(70) + name + '.png'
    </script>`,
  })
  const list = inTest('list.txt')
  writeFileSync(list, 'invented þing\n')
  const printed = (await check({ privateList: list })).problems.join('\n')
  expect(printed).toContain('network: the page requests https://example.com/?who=[private]')
  expect(printed).toContain('network: the page requests wss://example.com/[private]')
  expect(printed).toContain('file: [private].png did not load')
  expect(printed).toMatch(/image: x{70}\[private\]\S* did not load/)
  expect(printed).not.toMatch(/invent|%C3%9E|þing/i)
})

test('findings and differences that quote the page are redacted', async () => {
  const card = (text: string) =>
    `<meta charset="utf-8"><div style="height:5px;overflow:hidden"><p>${text}</p></div>`
  const { dir, check } = folder({ 'a.html': card('Fyrir') })
  await check({ saveRound: true })
  // Long enough that shortening first would leave part of the name.
  writeFileSync(join(dir, 'a.html'), card(`${'x'.repeat(33)} Invented Client`))
  const list = inTest('list.txt')
  writeFileSync(list, 'invented client\n')
  const report = await check({ privateList: list })
  const printed = [...report.problems, ...report.changes].join('\n')
  expect(printed).toMatch(/clipped: <p> "x{33} \[priva…"/)
  expect(printed).toContain('+ xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx [private]')
  expect(printed).not.toMatch(/invented/i)
})
