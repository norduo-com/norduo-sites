// ESLint rule: Vefstjórn's class names use its colour roles (bg-vs-surface, text-vs-muted, …;
// packages/cms/DESIGN.md), not raw palette colours, so that a site's colours reach every screen.

import { classNames } from './class-names.js'

// A palette colour is a one-word name and a shade: bg-neutral-100, hover:border-t-red-700/50.
const PALETTE =
  /^(?:(?:bg|text|border(?:-[trblxyse])?)-[a-z]+-(?:50|[1-9]00|950)|bg-white)(?:\/.+)?$/

/** The utility itself, without variants like `md:` or `hover:` and the `!` of an important one. */
const utility = (name) => name.slice(name.lastIndexOf(':') + 1).replace(/^!|!$/g, '')

/** @type {import('eslint').Rule.RuleModule} */
export const paletteColours = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Use the vs- colour roles in class names' },
    messages: {
      palette: '"{{name}}": use a vs- colour role (packages/cms/DESIGN.md), not a palette colour.',
    },
    schema: [],
  },
  create(context) {
    return classNames(context, (node, text) => {
      for (const name of text.split(/\s+/).filter(Boolean)) {
        if (PALETTE.test(utility(name))) {
          context.report({ node, messageId: 'palette', data: { name } })
        }
      }
    })
  },
}
