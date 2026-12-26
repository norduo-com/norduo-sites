/*
 * The browser half of the fake provider: a card field with the same contract the real one
 * will have (see `client.ts`). It is plain JavaScript in a string because the Worker serves it
 * as it is; the e2e test for the card page runs it. Its sentences come from `pay/is.json`
 * (`fake.*`), handed in by the page.
 */
export const fakeWidgetScript = String.raw`(function () {
  var base = document.currentScript.src.replace(/widget\.js.*$/, '')

  function el(tag, className, text) {
    var node = document.createElement(tag)
    if (className) node.className = className
    if (text) node.textContent = text
    return node
  }

  function field(label, name, placeholder, mode, auto) {
    var wrap = el('label', 'fld', label)
    var input = el('input', 'inp')
    input.name = name
    input.placeholder = placeholder
    input.inputMode = mode
    input.autocomplete = auto
    var error = el('span', 'ferr')
    error.setAttribute('role', 'alert')
    error.hidden = true
    wrap.appendChild(input)
    wrap.appendChild(error)
    return { wrap: wrap, input: input, error: error }
  }

  function bank(text) {
    return new Promise(function (resolve) {
      var overlay = el('div', 'ovl')
      var box = el('div', 'bank')
      box.setAttribute('role', 'dialog')
      box.setAttribute('aria-label', text.bankTitle)
      box.appendChild(el('b', '', text.bankTitle))
      box.appendChild(el('span', '', text.bankBody))
      function choice(label, value) {
        var button = el('button', '', label)
        button.type = 'button'
        button.addEventListener('click', function () {
          overlay.remove()
          resolve(value)
        })
        box.appendChild(button)
        return button
      }
      var ok = choice(text.bankOk, 'approve')
      choice(text.bankNo, 'cancel')
      overlay.appendChild(box)
      document.body.appendChild(overlay)
      ok.focus()
    })
  }

  window.NorduoPay = window.NorduoPay || {}
  window.NorduoPay.adapter = {
    mount: function (target, text) {
      var number = field(text.number, 'cardnumber', '1234 1234 1234 1234', 'numeric', 'cc-number')
      var expiry = field(text.expiry, 'cc-exp', 'MM/ÁÁ', 'numeric', 'cc-exp')
      var cvc = field(text.cvc, 'cvc', '123', 'numeric', 'cc-csc')
      var row = el('div', 'row')
      row.appendChild(expiry.wrap)
      row.appendChild(cvc.wrap)
      target.appendChild(number.wrap)
      target.appendChild(row)
      target.appendChild(el('p', 'fakehint', text.hint))
      var fields = { number: number, expiry: expiry, cvc: cvc }
      var messages = { number: text.numberShort, expiry: text.expiryBad, cvc: text.cvcBad }

      function clear() {
        Object.keys(fields).forEach(function (key) {
          fields[key].error.hidden = true
          fields[key].input.classList.remove('bad')
        })
      }

      function send(session, extra) {
        var body = Object.assign(
          {
            session: session,
            number: number.input.value,
            expiry: expiry.input.value,
            cvc: cvc.input.value,
          },
          extra
        )
        return fetch(base + 'confirm', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }).then(function (res) {
          if (!res.ok) return { status: 'lost' }
          return res.json()
        })
      }

      function answer(session, reply, hooks) {
        if (reply.status === 'invalid') {
          var bad = fields[reply.field]
          bad.error.textContent = messages[reply.field]
          bad.error.hidden = false
          bad.input.classList.add('bad')
          bad.input.focus()
          return { status: 'invalid' }
        }
        if (reply.status === 'challenge') {
          if (hooks && hooks.onBank) hooks.onBank()
          return bank(text).then(function (choice) {
            return send(session, { bank: choice }).then(function (next) {
              return answer(session, next, hooks)
            })
          })
        }
        if (reply.status === 'done') return { status: 'done', handle: reply.handle }
        return { status: 'lost' }
      }

      return {
        confirm: function (session, hooks) {
          clear()
          return send(session, {}).then(
            function (reply) {
              return answer(session, reply, hooks)
            },
            function () {
              return { status: 'lost' }
            }
          )
        },
      }
    },
  }
})()
`
