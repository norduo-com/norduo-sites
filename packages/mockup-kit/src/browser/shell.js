/*
 * The frame around a built mock-up: state picker, laptop, tablet and phone widths, and a
 * reduced-motion toggle. Each state is its own document in an iframe, so media queries answer
 * to the frame's width. None of this is part of the product.
 */
;(() => {
  const data = JSON.parse(document.getElementById('mockup-data').textContent)
  const frames = { laptop: [1280, 800], tablet: [820, 1180], phone: [390, 844] }
  // With the toggle on, "reduce" rules always apply and "no-preference" rules never do.
  const still = (text) =>
    text.replace(/\(\s*prefers-reduced-motion\s*:\s*(reduce|no-preference)\s*\)/g, (_all, value) =>
      value === 'reduce' ? '(min-width: 0px)' : '(max-width: 0px)',
    )
  const tag = (name, body) => `<${name}>${body}</${name}>`

  // A srcdoc document resolves "#x" against this page, which would load the frame inside itself.
  const links = tag(
    'script',
    `document.addEventListener('click', (event) => {
      const link = event.target.closest('a[href^="#"]')
      if (!link) return
      event.preventDefault()
      document.getElementById(link.getAttribute('href').slice(1))?.scrollIntoView()
    })`,
  )

  window.mockupStates = data.states.map((state) => state.id)
  window.mockupLabels = Object.fromEntries(data.states.map((state) => [state.id, state.label]))
  window.mockupFrames = frames
  window.mockupDocument = (id, reduce = false) => {
    const state = data.states.find((s) => s.id === id)
    if (!state) throw new Error(`No state ${id}`)
    const css = tag('style', data.css) + tag('style', data.styles)
    // Scripts that ask matchMedia get the same answer as the CSS.
    const media = reduce
      ? tag(
          'script',
          // In a function, so its names can't clash with the mock-up's.
          `;(() => {
            const match = window.matchMedia.bind(window)
            const still = ${still.toString()}
            window.matchMedia = (query) => match(still(query))
          })()`,
        )
      : ''
    return (
      `<!doctype html><html lang="is" data-state="${id}"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">` +
      `${reduce ? still(css) : css}${media}${links}</head>` +
      `<body data-vefstjorn>${state.html}${tag('script', data.script)}</body></html>`
    )
  }

  const select = document.getElementById('state')
  const motion = document.getElementById('motion')
  const stage = document.getElementById('stage')
  const frame = document.getElementById('frame')
  const buttons = [...document.querySelectorAll('[data-frame]')]
  select.append(...data.states.map((state) => new Option(state.title, state.id)))

  // The hash is #state, #state/phone or #state/phone/still.
  const read = () => {
    const [id, width, mode] = location.hash.slice(1).split('/')
    return {
      id: window.mockupStates.includes(id) ? id : window.mockupStates[0],
      width: frames[width] ? width : 'laptop',
      reduce: mode === 'still',
    }
  }
  const write = (change) => {
    const { id, width, reduce } = { ...read(), ...change }
    location.hash = `${id}/${width}${reduce ? '/still' : ''}`
  }
  const fit = () => {
    const [width, height] = frames[read().width]
    const scale = Math.min(1, stage.parentElement.clientWidth / width)
    Object.assign(frame.style, {
      width: `${width}px`,
      height: `${height}px`,
      transform: `scale(${scale})`,
    })
    Object.assign(stage.style, { width: `${width * scale}px`, height: `${height * scale}px` })
  }
  const show = () => {
    const { id, width, reduce } = read()
    const state = data.states.find((s) => s.id === id)
    select.value = id
    motion.checked = reduce
    for (const button of buttons) button.ariaPressed = String(button.dataset.frame === width)
    document.getElementById('label').textContent = state.label
    fit()
    frame.srcdoc = window.mockupDocument(id, reduce)
  }

  select.addEventListener('change', () => write({ id: select.value }))
  motion.addEventListener('change', () => write({ reduce: motion.checked }))
  for (const button of buttons)
    button.addEventListener('click', () => write({ width: button.dataset.frame }))
  window.addEventListener('hashchange', show)
  window.addEventListener('resize', fit)
  show()
})()
