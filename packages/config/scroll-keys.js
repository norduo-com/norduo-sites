// End or Home, alone or with modifiers ('Shift+End').
const SCROLL_KEY = /(^|\+)(End|Home)$/

/**
 * On macOS, End and Home scroll the page instead of moving the caret, so a test that presses
 * one can pass on CI's Linux and fail on a Mac. Where a widget handles the key itself, as the
 * month picker does, disable the rule on that line and say so.
 */
export const noScrollKeys = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      scrolls:
        'On macOS {{key}} scrolls the page. Move the caret with setSelectionRange, or disable this line where a widget handles the key.',
    },
  },
  create(context) {
    return {
      'CallExpression[callee.property.name="press"] > Literal.arguments': (node) => {
        if (typeof node.value === 'string' && SCROLL_KEY.test(node.value)) {
          context.report({ node, messageId: 'scrolls', data: { key: node.value } })
        }
      },
    }
  },
}
