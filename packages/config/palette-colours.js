// ESLint rule: Vefstjórn's class names use its colour roles (bg-vs-surface, text-vs-muted, …;
// packages/cms/DESIGN.md), not raw palette colours, so that a site's colours reach every screen.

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
    const { sourceCode } = context
    // A constant used by several class names is reported once.
    const seen = new Set()

    const check = (node, text) => {
      for (const name of text.split(/\s+/).filter(Boolean)) {
        if (PALETTE.test(utility(name))) {
          context.report({ node, messageId: 'palette', data: { name } })
        }
      }
    }

    /** The value a name was declared with in this file, e.g. a shared string or map of classes. */
    const declared = (identifier) => {
      for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name)
        if (!variable) continue
        const def = variable.defs[0]
        return def?.type === 'Variable' ? def.node.init : null
      }
      return null
    }

    /** The `base` of `styles.base` or `{ base: x }` names a member, not the variable `base`. */
    const isMemberName = (node) => {
      const { parent } = node
      if (parent.computed) return false
      if (parent.type === 'MemberExpression') return parent.property === node
      return parent.type === 'Property' && !parent.shorthand && parent.key === node
    }

    /** Every string in the expression: both sides of a ternary, `${…}` parts, clsx keys. */
    const visit = (node) => {
      if (!node || seen.has(node)) return
      seen.add(node)
      if (node.type === 'Literal') {
        if (typeof node.value === 'string') check(node, node.value)
      } else if (node.type === 'TemplateElement') check(node, node.value.cooked ?? '')
      // A constant is followed to its value in this file; an imported one isn't.
      else if (node.type === 'Identifier') {
        if (!isMemberName(node)) visit(declared(node))
      } else {
        for (const key of sourceCode.visitorKeys[node.type] ?? []) {
          for (const child of [node[key]].flat()) visit(child)
        }
      }
    }

    return {
      JSXAttribute(node) {
        if (node.name.name === 'className') visit(node.value)
      },
    }
  },
}
