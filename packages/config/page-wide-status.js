const property = (object, name) =>
  object?.type === 'ObjectExpression' &&
  object.properties.some((p) => p.type === 'Property' && p.key.name === name)

/** Whether the locator is narrowed by what it holds: `.filter({ hasText })` or `({ has })`. */
function isFiltered(call) {
  const member = call.parent
  if (member.type !== 'MemberExpression' || member.object !== call) return false
  if (member.property.name !== 'filter') return false
  const options = member.parent.arguments?.[0]
  return property(options, 'hasText') || property(options, 'has')
}

/**
 * A page holds more than one status region (a save's line, a loading spinner, a banner), so
 * `page.getByRole('status')` passes or fails with timing. The receiver's type says whether it is
 * a page, whatever it is called; a card or a panel is fine.
 */
export const pageWideStatus = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      wide: "A page-wide getByRole('status') also matches spinners. Scope it to a card or add .filter({ hasText }); for a save, use expectSaved or saveStatus from e2e/admin.ts.",
    },
  },
  create(context) {
    const services = context.sourceCode.parserServices
    // Plain JavaScript has no types to read.
    if (!services?.program) return {}
    return {
      'CallExpression[callee.property.name="getByRole"][arguments.0.value="status"]': (node) => {
        if (property(node.arguments[1], 'name') || isFiltered(node)) return
        const type = services.getTypeAtLocation(node.callee.object)
        if (type.getSymbol()?.name === 'Page') context.report({ node, messageId: 'wide' })
      },
    }
  },
}
