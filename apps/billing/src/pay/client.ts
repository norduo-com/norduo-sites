/*
 * The card page's browser script. Plain JavaScript in a string, served inline with the page's
 * nonce; the Playwright test for the card page runs it.
 *
 * The card field is drawn by the payment provider's script (`gateway.widgetPath`), which must
 * set `window.NorduoPay.adapter` to an object with:
 *
 *   mount(target, text)        draws the card field inside `target` (`text` is `fake.*` for the
 *                              fake one) and returns a field with
 *   field.confirm(session, hooks)
 *                              confirms the session the server opened, resolving to
 *                              { status: 'done', handle }   the provider has an answer: `handle`
 *                                                           is what the server asks it about
 *                              { status: 'invalid' }        the field showed what is wrong
 *                              { status: 'lost' }           the connection broke
 *                              and calling `hooks.onBank()` when the bank's window opens.
 */
export const payScript = String.raw`(function () {
  var config = JSON.parse(document.getElementById('pay-config').textContent)
  var text = config.text
  var form = document.getElementById('card-form')
  var box = document.getElementById('field-box')
  var mount = document.getElementById('field-mount')
  var agree = document.getElementById('agree')
  var consentRow = document.getElementById('consent-row')
  var primary = document.getElementById('primary')
  var backupNote = document.getElementById('backup-note')
  var checkNote = document.getElementById('check-note')
  var errorBox = document.getElementById('form-error')
  var submit = document.getElementById('submit')
  var field = null
  var busy = false

  function url(path) {
    return new URL(path, location.href).toString()
  }

  function show(message) {
    errorBox.textContent = message
    errorBox.hidden = !message
  }

  function label() {
    var paying = config.chargeNow && (!primary || primary.checked)
    return paying ? config.labels.pay : config.labels.save
  }

  function setBusy(on, message) {
    busy = on
    submit.disabled = on || !field
    submit.textContent = ''
    if (on) {
      var spin = document.createElement('span')
      spin.className = 'spin'
      spin.setAttribute('aria-hidden', 'true')
      submit.appendChild(spin)
      submit.appendChild(document.createTextNode(message))
    } else {
      submit.textContent = label()
    }
  }

  /* The provider's card field: loading, ready or failed to load. */
  function loadField() {
    box.setAttribute('aria-busy', 'true')
    submit.disabled = true
    var loading = document.createElement('div')
    loading.className = 'loading'
    loading.setAttribute('role', 'status')
    var spin = document.createElement('span')
    spin.className = 'spin'
    spin.setAttribute('aria-hidden', 'true')
    var name = document.createElement('span')
    name.className = 'sr-only'
    name.textContent = config.widgetLoading
    loading.appendChild(spin)
    loading.appendChild(name)
    mount.replaceChildren(loading)

    var script = document.createElement('script')
    var timer = setTimeout(failed, 15000)
    function failed() {
      clearTimeout(timer)
      box.setAttribute('aria-busy', 'false')
      var wrap = document.createElement('div')
      wrap.className = 'rvfail'
      wrap.setAttribute('role', 'alert')
      var title = document.createElement('b')
      title.textContent = config.widgetFailedTitle
      var body = document.createElement('span')
      body.textContent = config.widgetFailedBody
      var retry = document.createElement('button')
      retry.type = 'button'
      retry.className = 'btn sec small'
      retry.textContent = config.widgetRetry
      retry.addEventListener('click', function () {
        script.remove()
        loadField()
      })
      wrap.appendChild(title)
      wrap.appendChild(body)
      wrap.appendChild(retry)
      mount.replaceChildren(wrap)
    }
    script.addEventListener('error', failed)
    script.addEventListener('load', function () {
      clearTimeout(timer)
      var adapter = window.NorduoPay && window.NorduoPay.adapter
      if (!adapter) return failed()
      mount.replaceChildren()
      field = adapter.mount(mount, text.fake)
      box.setAttribute('aria-busy', 'false')
      setBusy(false)
    })
    script.src = config.widget
    document.head.appendChild(script)
  }

  function post(path, body) {
    return fetch(url(path), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).then(function (res) {
      return res.json().then(function (json) {
        return { status: res.status, body: json }
      })
    })
  }

  function go(path) {
    location.assign(url(path + (path.indexOf('?') < 0 ? '?' : '&') + 't=' + encodeURIComponent(config.link)))
  }

  function submitTry(event) {
    event.preventDefault()
    if (busy || !field) return
    if (!agree.checked) {
      consentRow.classList.add('bad')
      show(text.js.consentMissing)
      agree.focus()
      return
    }
    consentRow.classList.remove('bad')
    show('')
    var choice = { t: config.link, consent: true, primary: primary ? primary.checked : true }
    var paying = config.chargeNow && choice.primary
    setBusy(true, paying ? text.js.busyPay : text.js.busyCheck)

    // After 30 seconds without an answer the bank's side is unknown: say so, and don't try again.
    var waiting = setTimeout(function () {
      go('card/pending')
    }, 30000)

    function stop() {
      clearTimeout(waiting)
    }

    // The id of the hold this try took on the debt: null when the try is only a card check.
    var hold = null

    post('card/start', choice)
      .then(function (started) {
        if (started.status !== 200) {
          stop()
          // The link ran out or was used, or there is nothing to pay any more: the page says which.
          location.reload()
          return null
        }
        // The page says it is paying but this try took no debt (another try holds it): nothing
        // has been sent, so load the page again with the wording that is true now.
        if (paying && !started.body.charging) {
          stop()
          location.reload()
          return null
        }
        hold = started.body.hold || null
        return field.confirm(started.body.session, {
          onBank: function () {
            // The bank's window waits for the person, not for us.
            stop()
            setBusy(true, text.js.busyBank)
          },
        })
      })
      .then(function (reply) {
        if (!reply) return
        if (reply.status === 'invalid') {
          stop()
          // Nothing was sent: give the debt back, so the corrected try takes it again. A try that
          // took no hold has nothing to give back.
          if (!hold) return setBusy(false)
          return post('card/release', { t: config.link, hold: hold }).then(
            function () {
              setBusy(false)
            },
            function () {
              // The debt could not be given back: load the page again to show what is true now.
              location.reload()
            },
          )
        }
        if (reply.status === 'lost') {
          stop()
          return go('card/lost')
        }
        return post('card/complete', {
          t: config.link,
          handle: reply.handle,
          consent: true,
          primary: choice.primary,
        }).then(function (result) {
          stop()
          var body = result.body
          if (body.status === 'done') return location.assign(body.next)
          if (body.status === 'retry') {
            show(text.js[body.reason] || text.js.invalid)
            setBusy(false)
            return
          }
          location.reload()
        })
      })
      .catch(function () {
        stop()
        go('card/lost')
      })
  }

  form.addEventListener('submit', submitTry)
  agree.addEventListener('change', function () {
    if (agree.checked) {
      consentRow.classList.remove('bad')
      show('')
    }
  })
  if (primary) {
    primary.addEventListener('change', function () {
      if (backupNote) backupNote.hidden = primary.checked
      // Saving as the primary card pays what is owed, so the note about the check is not needed.
      if (checkNote) checkNote.hidden = config.chargeNow && primary.checked
      if (!busy) submit.textContent = label()
    })
  }
  loadField()
})()
`
