// `.vs-save` as a whole class: not `.vs-save-check` or `.vs-save-delete`.
const SAVE_BUTTON = /\.vs-save(?![\w-])/

/**
 * Specs find Vefstjórn's save button through `saveButton(scope)` in e2e/admin.ts, which never
 * matches Eyða. A spec's own selector breaks when another change alters the markup.
 */
export const saveButtonLocator = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      own: 'Use saveButton(scope) from the site\'s e2e/admin.ts. Its parts: saveButton(scope).locator(".vs-save-check").',
    },
  },
  create(context) {
    const check = (node, text) => {
      if (SAVE_BUTTON.test(text)) context.report({ node, messageId: 'own' })
    }
    return {
      Literal: (node) => {
        if (typeof node.value === 'string') check(node, node.value)
      },
      TemplateElement: (node) => check(node, node.value.raw),
    }
  },
}
