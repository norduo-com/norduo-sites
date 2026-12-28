// The rules for Playwright specs, and which files the shared config gives them to.
import { ESLint, RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { afterAll, describe, expect, it } from 'vitest'

import { config } from './eslint-factory.js'
import { pageWideStatus } from './page-wide-status.js'
import { saveButtonLocator } from './save-button-locator.js'
import { noScrollKeys } from './scroll-keys.js'

RuleTester.describe = describe
RuleTester.it = it
RuleTester.afterAll = afterAll

const tester = new RuleTester()

tester.run('save-button-locator', saveButtonLocator, {
  valid: [
    "button.locator('.vs-save-check')",
    "button.locator('.vs-save-fill')",
    "card.locator('button.vs-save-delete')",
    "saveButton(page).locator('.vs-save-saving')",
    "page.locator('.vs-saved-list')",
    "page.locator('.vs-birting:visible')",
  ],
  invalid: [
    { code: "saved.locator('button.vs-save')", errors: [{ messageId: 'own' }] },
    {
      code: "page.locator('button.vs-save:not(.vs-save-delete):visible')",
      errors: [{ messageId: 'own' }],
    },
    { code: "card.locator('.vs-save')", errors: [{ messageId: 'own' }] },
    { code: 'card.locator(`${form} .vs-save`)', errors: [{ messageId: 'own' }] },
    { code: "const selector = 'button.vs-save'", errors: [{ messageId: 'own' }] },
  ],
})

tester.run('no-scroll-keys', noScrollKeys, {
  valid: [
    "page.keyboard.press('ArrowRight')",
    "field.press('Enter')",
    "page.keyboard.press('ControlOrMeta+a')",
    // Typing the word, not pressing the key.
    "body.pressSequentially('End')",
    "page.getByRole('button', { name: 'Home', exact: true })",
    'page.keyboard.press(`${modifier}+End`)',
    'page.mouse.down()',
  ],
  invalid: [
    ...['End', 'Home', 'Shift+End', 'Control+Home'].flatMap((key) => [
      { code: `page.keyboard.press('${key}')`, errors: [{ messageId: 'scrolls' }] },
      { code: `field.press('${key}')`, errors: [{ messageId: 'scrolls' }] },
    ]),
    { code: "page.keyboard.down('End')", errors: [{ messageId: 'scrolls' }] },
    { code: 'field.press(`Home`)', errors: [{ messageId: 'scrolls' }] },
  ],
})

// This rule reads types, so its cases declare their own Page and Locator.
const typed = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: {
      projectService: { allowDefaultProject: ['*.ts'] },
      tsconfigRootDir: import.meta.dirname,
    },
  },
})

const spec = (line) => ({
  filename: 'file.ts',
  code: `
    interface Locator {
      getByRole(role: string, options?: object): Locator
      filter(options: object): Locator
      click(): void
    }
    interface Page { getByRole(role: string, options?: object): Locator }
    declare const page: Page
    declare const other: Page
    declare const card: Locator
    ${line}
  `,
})

typed.run('page-wide-status', pageWideStatus, {
  valid: [
    spec("card.getByRole('status')"),
    spec("page.getByRole('main').getByRole('status')"),
    spec("page.getByRole('status').filter({ hasText: /^Hleður…$/ })"),
    spec("page.getByRole('status').filter({ has: card })"),
    spec("page.getByRole('alert')"),
  ],
  invalid: [
    "page.getByRole('status')",
    // A name alone can still match several regions (`name: ''`, a loose pattern).
    "page.getByRole('status', { name: /./ })",
    "other.getByRole('status')",
    "page.getByRole('status').click()",
    "page.getByRole('status').filter({ visible: true })",
  ].map((line) => ({ ...spec(line), errors: [{ messageId: 'wide' }] })),
})

describe('which files get the spec rules', () => {
  const eslint = new ESLint({
    cwd: import.meta.dirname,
    overrideConfigFile: true,
    overrideConfig: config({ tsconfigRootDir: import.meta.dirname }),
  })
  const rules = ['save-button-locator', 'page-wide-status', 'no-scroll-keys']
  /** 2 is an error, 0 off, undefined not configured. */
  const severities = async (file) => {
    const { rules: configured } = await eslint.calculateConfigForFile(file)
    return rules.map((rule) => configured[`norduo/${rule}`]?.[0])
  }

  it.each(['e2e/a.spec.ts', 'e2e-production/production.spec.ts', 'e2e-screenshots/admin.spec.ts'])(
    'all of them in %s',
    async (file) => expect(await severities(file)).toEqual([2, 2, 2]),
  )

  it('lets e2e/admin.ts own the save button selector', async () => {
    expect(await severities('e2e/admin.ts')).toEqual([0, 2, 2])
  })

  it('leaves other code alone', async () => {
    expect(await severities('app/a.ts')).toEqual([undefined, undefined, undefined])
  })

  // A second `no-restricted-syntax` block would replace the text rules, not add to them.
  it('keeps the text matching rules on e2e specs', async () => {
    const { rules: configured } = await eslint.calculateConfigForFile('e2e/a.spec.ts')
    expect(configured['no-restricted-syntax']).toHaveLength(4)
  })
})
