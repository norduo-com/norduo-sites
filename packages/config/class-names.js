// The strings a `className` can be built from, for the lint rules that read class names.

/**
 * An ESLint listener that calls `check(node, text)` for every string in a `className`: both sides
 * of a ternary, `${…}` parts, clsx keys and the constants declared in the same file.
 */
export function classNames(context, check) {
  const { sourceCode } = context
  // A constant used by several class names is checked once.
  const seen = new Set()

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

  const visit = (node) => {
    if (!node || seen.has(node)) return
    seen.add(node)
    // Only `+` builds a string: the operands of `shape === 'rounded'` are no class names.
    if (node.type === 'BinaryExpression' && node.operator !== '+') return
    // A ternary's condition picks a class name; it isn't one.
    if (node.type === 'ConditionalExpression') {
      visit(node.consequent)
      visit(node.alternate)
    } else if (node.type === 'Literal') {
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
}
