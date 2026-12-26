import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { expect, type Route, test } from '@playwright/test'

import { buildMockup } from '../src/build'
import { checkFolder, type CheckOptions } from '../src/check'
import { shootFolder } from '../src/shot'
import { repoRoot } from '../src/theme'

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

test('a fixed-width page gets a PNG beside it, as tall as the page', async () => {
  const tall = (height: number) =>
    `<!doctype html><meta charset="utf-8"><body style="margin:0"><div style="height:${String(height)}px">Hæ</div>`
  const { dir } = folder({
    'long.html': tall(1400),
    'short.html': tall(40),
    'wide.html': `${tall(40)}<div style="width:900px;height:10px"></div>`,
    // Sized by the window: laid out in an ordinary one, and all of what spills out is kept.
    'full.html': `<style>html,body{height:100%}</style>${tall(1400)}`,
    'centred.html': `${tall(40)}<style>body{height:100vh;display:flex;align-items:center}</style>`,
    'screen.html': `${tall(40)}<script>window.mockupFrames = { phone: [390, 844] }</script>`,
    'broken.html': `${tall(40)}<img src="missing.png" alt="">`,
    'long.src.html': SOURCE,
  })
  const taken = await shootFolder({ dir, privateList: inTest('no-list') })
  const names = ['broken', 'centred', 'full', 'long', 'short', 'wide']
  expect(taken.shots).toEqual(names.map((name) => join(dir, `${name}.png`)))
  expect(taken.skipped).toEqual(['screen.html'])
  expect(taken.problems).toEqual(['broken.html: file: missing.png did not load'])
  // A PNG's width and height stand at bytes 16 and 20.
  const size = (name: string) => {
    const png = readFileSync(join(dir, name))
    return [png.readUInt32BE(16), png.readUInt32BE(20)]
  }
  expect(size('long.png')).toEqual([760, 1400])
  expect(size('short.png')).toEqual([760, 40])
  expect(size('wide.png')).toEqual([900, 50])
  expect(size('full.png')).toEqual([760, 1400])
  expect(size('centred.png')).toEqual([760, 900])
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

test('a box that scrolls sideways is noted from 1280 wide', async () => {
  const box = (content: number, style = 'overflow-x:auto') =>
    `<div style="${style};width:300px"><p style="width:${content}px">Dálkur</p></div>`
  const { check } = folder({
    'wide.html': `<meta charset="utf-8">${box(500)}`,
    'fits.html': `<meta charset="utf-8">${box(200)}`,
    'unseen.html': `<meta charset="utf-8"><p>Hæ</p><div aria-hidden="true">${box(500)}</div>`,
  })
  const notes = async (width: number) => {
    const report = await check({ widths: [width] })
    expect(report.problems).toEqual([])
    return report.notes.filter((line) => line.includes('scroll:'))
  }
  for (const width of [1280, 1600]) {
    expect(await notes(width)).toEqual([
      `wide.html: scroll: <div> "Dálkur" holds 200px more than its width [${width}px]`,
    ])
  }
  expect(await notes(1279)).toEqual([])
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

const CSS_URL = 'https://fonts.googleapis.com/css2?family=Invented'
const FONT_URL = 'https://fonts.gstatic.com/s/invented.woff2'
const linked = (href: string) => `<meta charset="utf-8"><link rel="stylesheet" href="${href}">`

/** Stands in for Google, and remembers what was asked for. The font file arrives late. */
function google() {
  const require = createRequire(join(repoRoot, 'sites/berghald/package.json'))
  const file = join(
    dirname(require.resolve('@fontsource/outfit/latin-400.css')),
    'files/outfit-latin-400-normal.woff2',
  )
  const asked: string[] = []
  const serveFont = async (route: Route) => {
    const url = route.request().url()
    asked.push(url)
    const headers = { 'access-control-allow-origin': '*' }
    if (url.startsWith('https://fonts.googleapis.com/')) {
      const body = `@font-face { font-family: Invented; src: url(${FONT_URL}) format('woff2') }`
      await route.fulfill({ headers, contentType: 'text/css', body })
    } else {
      await new Promise((done) => setTimeout(done, 500))
      await route.fulfill({ headers, contentType: 'font/woff2', path: file })
    }
  }
  return { asked, serveFont }
}

test('Google Fonts load, are waited for, and are a note', async () => {
  const { dir, check } = folder({
    'a.html': `${linked(CSS_URL)}<p style="font-family:Invented">Hæ</p><p id="said"></p><script>
      document.fonts.onloadingdone = ({ fontfaces }) => {
        document.getElementById('said').textContent = 'Loaded ' + fontfaces.map((f) => f.family)
      }
    </script>`,
  })
  const { serveFont } = google()
  const report = await check({ serveFont, saveRound: true })
  expect(report.errors).toEqual([])
  expect(report.problems).toEqual([])
  expect(report.notes).toContain('a.html: loaded from fonts.googleapis.com, fonts.gstatic.com.')
  expect(readFileSync(join(dir, 'round-text.json'), 'utf8')).toContain('Loaded Invented')
})

test('a stylesheet that a script adds late is waited for', async () => {
  const { dir, check } = folder({
    'a.html': `<meta charset="utf-8"><p style="font-family:Invented">Hæ</p><p id="said"></p><script>
      document.fonts.onloadingdone = () => { document.getElementById('said').textContent = 'Loaded' }
      onload = () => {
        const link = { rel: 'stylesheet', href: '${CSS_URL}' }
        document.head.append(Object.assign(document.createElement('link'), link))
      }
    </script>`,
  })
  const { serveFont } = google()
  const report = await check({
    saveRound: true,
    serveFont: async (route) => {
      await new Promise((done) => setTimeout(done, 500))
      await serveFont(route)
    },
  })
  expect(report.problems).toEqual([])
  expect(readFileSync(join(dir, 'round-text.json'), 'utf8')).toContain('Loaded')
})

test('a font that does not load is a problem', async () => {
  const { check } = folder({ 'a.html': `${linked(CSS_URL)}<p>Hæ</p>` })
  const report = await check({ serveFont: (route) => route.abort() })
  expect(report.problems).toEqual([`a.html: font: ${CSS_URL} did not load [1280px]`])
  expect(report.notes.join('\n')).not.toContain('loaded from')
})

test('only Google Fonts gets out, and never with a private string', async () => {
  const blocked = [
    'https://fonts.googleapis.com.example.com/lookalike.css',
    'http://fonts.googleapis.com/plain-http.css',
  ]
  const { check } = folder({
    'a.html': `${blocked.map(linked).join('')}<p>Hæ</p><script>
      fetch('https://fonts.googleapis.com/fetched').catch(() => {})
      const name = ['Invented', 'Client'].join('+')
      const link = Object.assign(document.createElement('link'), { rel: 'stylesheet' })
      link.href = 'https://fonts.googleapis.com/css2?text=' + name
      const family = 'https://fonts.googleapis.com/css2?family=' + ['Invented', 'Client'].join('%2520')
      document.head.append(link, Object.assign(link.cloneNode(), { href: family }))
    </script>`,
  })
  const list = inTest('list.txt')
  writeFileSync(list, 'invented client\n')
  const { asked, serveFont } = google()
  const printed = (await check({ serveFont, privateList: list })).problems.join('\n')
  expect(asked).toEqual([])
  for (const url of [...blocked, 'https://fonts.googleapis.com/fetched']) {
    expect(printed).toContain(`network: the page requests ${url}`)
  }
  expect(printed).toContain(
    'network: the page requests https://fonts.googleapis.com/css2?text=[private]',
  )
  expect(printed).toContain(
    'network: the page requests https://fonts.googleapis.com/css2?family=[private]',
  )
  expect(printed).not.toMatch(/invented/i)
})

test('a page that goes by the hash must list its states', async () => {
  const problem =
    'states: the page goes by the URL hash but sets no window.mockupStates, so only its opening view was checked'
  const { check } = folder({
    'inline.html': `<p id="p">Eitt</p><script>if (location.hash) p.textContent = 'Tvö'</script>`,
    'styled.html': `<style>#two { display: none } #two:target { display: block }</style><p>Eitt</p><p id="two">Tvö</p>`,
    'beside.html': `<p>Hæ</p><script src="router.js"></script>`,
    'router.js': `addEventListener('hashchange', () => {})`,
    'split.html': `<p>Hæ</p><script>const view = location.href.split('#')[1]</script>`,
    'keyed.html': `<p>Hæ</p><script>const view = location['hash']</script>`,
    'listed.html': `<p>Hæ</p><script>window.mockupStates = []; onhashchange = () => {}</script>`,
    'anchors.html': `<a href="#more">Meira</a><p id="more">Hæ</p>`,
    'hostless.html': `<p>Hæ</p><link rel="stylesheet" href="//example.com/a.css">`,
  })
  const report = await check()
  expect(report.problems).toEqual([
    `beside.html: ${problem}`,
    'hostless.html: file: a.css did not load [1280px]',
    `inline.html: ${problem}`,
    `keyed.html: ${problem}`,
    `split.html: ${problem}`,
    `styled.html: ${problem}`,
  ])
  expect(report.errors).toEqual([])
  expect(report.notes).toContain(
    'Pages without window.mockupStates: 2. Only their opening view was checked.',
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
