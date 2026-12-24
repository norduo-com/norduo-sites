// Run inside a loaded state (see check.ts). Returns its visible text and its visible defects.
;(() => {
  const root = document.documentElement
  const width = root.clientWidth
  const problems = new Set()
  const style = (el) => getComputedStyle(el)

  const describe = (el) => {
    const classes = [...el.classList].slice(0, 2).map((name) => `.${name}`)
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim()
    // Not shortened here: check.ts redacts private strings first, then shortens.
    return `<${el.tagName.toLowerCase()}${classes.join('')}>${text && ` "${text}"`}`
  }

  // Decoration (aria-hidden) and text kept for screen readers are not seen, so not checked.
  const hidden = (el) => {
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return true
    if (el.closest('[aria-hidden="true"]')) return true
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const s = style(a)
      if (s.clipPath.startsWith('inset(50%')) return true
      if (s.overflow === 'hidden' && (a.clientWidth <= 1 || a.clientHeight <= 1)) return true
    }
    return false
  }

  // Whether `rect`, the content of `start`, is cut off, sticks out of a card or leaves the screen.
  const place = (start, rect, subject, tolerance) => {
    let scrollsX = false
    let scrollsY = false
    let fixed = false
    for (let a = start; a && a !== document.body && a !== root; a = a.parentElement) {
      const s = style(a)
      const box = a.getBoundingClientRect()
      // An ellipsis or a line clamp cuts text on purpose.
      if (/auto|scroll/.test(s.overflowX) || s.textOverflow === 'ellipsis') scrollsX = true
      if (/auto|scroll/.test(s.overflowY) || s.webkitLineClamp !== 'none') scrollsY = true
      const outX = !scrollsX && (rect.left < box.left - 1.5 || rect.right > box.right + 1.5)
      const outY =
        !scrollsY && (rect.top < box.top - tolerance || rect.bottom > box.bottom + tolerance)
      if ((outX && /hidden|clip/.test(s.overflowX)) || (outY && /hidden|clip/.test(s.overflowY))) {
        problems.add(`clipped: ${subject} is cut off by ${describe(a)}`)
        return
      }
      const card =
        s.display !== 'inline' &&
        (s.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
          s.backgroundImage !== 'none' ||
          parseFloat(s.borderLeftWidth) + parseFloat(s.borderTopWidth) > 0)
      if (card && (outX || outY)) {
        problems.add(`overflow: ${subject} sticks out of ${describe(a)}`)
        return
      }
      // Positioned elements leave their parents on purpose.
      if (s.position === 'fixed') fixed = true
      if (s.position === 'fixed' || s.position === 'absolute') break
    }
    if (!scrollsX && (rect.right > width + 1 || rect.left < -1)) {
      problems.add(`overflow: ${subject} leaves the screen sideways`)
    } else if (fixed && !scrollsY && rect.bottom > window.innerHeight + tolerance) {
      problems.add(`overflow: ${subject} is below the screen and cannot be scrolled to`)
    }
  }

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement
    const from = node.data.search(/\S/)
    if (from < 0 || el.closest('script,style,template,noscript') || hidden(el)) continue
    range.setStart(node, from)
    range.setEnd(node, node.data.trimEnd().length)
    // A font's box is taller than a tight line, so allow some above and below.
    const tolerance = Math.max(2, parseFloat(style(el).fontSize) * 0.3)
    for (const rect of range.getClientRects()) {
      if (rect.width) place(el, rect, describe(el), tolerance)
    }
  }

  // Cards and controls can overflow while their text still fits.
  for (const el of document.body.querySelectorAll('*')) {
    const s = style(el)
    const control = el.matches('input,button,select,textarea')
    const card = s.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(s.borderLeftWidth) > 0
    if ((!control && !card) || s.display === 'inline' || /absolute|fixed/.test(s.position)) continue
    const rect = el.getBoundingClientRect()
    if (rect.width && rect.height && !hidden(el)) place(el.parentElement, rect, describe(el), 2)
  }

  // The text right before or after an inline element, on the same line of the same block.
  const beside = (el, direction) => {
    for (let node = el; node; node = node.parentElement) {
      for (let next = node[direction]; next; next = next[direction]) {
        if (
          next.nodeType === Node.ELEMENT_NODE &&
          (next.tagName === 'BR' || style(next).display !== 'inline')
        ) {
          return ''
        }
        if (next.nodeType !== Node.COMMENT_NODE && next.textContent) return next.textContent
      }
      if (!node.parentElement || style(node.parentElement).display !== 'inline') return ''
    }
    return ''
  }
  const ends = /[\p{L}\p{N}.,:;!?%)]$/u
  const starts = /^[\p{L}\p{N}]/u
  for (const el of document.body.querySelectorAll('*')) {
    const s = style(el)
    if (s.display !== 'inline' || el.matches('br,img,svg,svg *,sup,sub') || hidden(el)) continue
    const own = el.textContent
    const gap = (side) => parseFloat(s[`margin${side}`]) + parseFloat(s[`padding${side}`]) > 0
    const before = !gap('Left') && starts.test(own) && ends.test(beside(el, 'previousSibling'))
    const after = !gap('Right') && ends.test(own) && starts.test(beside(el, 'nextSibling'))
    if (before || after) {
      problems.add(`touching: no space ${before ? 'before' : 'after'} ${describe(el)}`)
    }
  }

  const values = [
    ...document.querySelectorAll('input:not([type=checkbox],[type=radio]),textarea,select'),
  ]
    .filter((el) => !hidden(el))
    .map((el) =>
      el.tagName === 'SELECT' ? el.selectedOptions[0]?.text : el.value || el.placeholder,
    )
    .filter(Boolean)
  const text = [document.body.innerText, ...values].join('\n')

  const bad = /(?<![\p{L}\p{N}])(undefined|NaN|Invalid Date)(?![\p{L}\p{N}])|\[object \w+\]/u.exec(
    text,
  )
  if (bad) problems.add(`text: "${bad[0]}" is on the page`)
  if (!text.trim() && !document.body.querySelector('img,svg,canvas,video,input,button')) {
    problems.add('empty: nothing is shown')
  }
  for (const image of document.images) {
    if (image.complete && image.naturalWidth === 0) {
      problems.add(`image: ${image.getAttribute('src') ?? ''} did not load`)
    }
  }
  if (root.scrollWidth > width + 1) {
    problems.add(`overflow: the page scrolls sideways by ${root.scrollWidth - width}px`)
  }
  // A box that scrolls sideways is not a defect, but from laptop width it often hides a column.
  const notes = []
  if (window.innerWidth >= 1280) {
    for (const el of document.body.querySelectorAll('*')) {
      if (!/auto|scroll/.test(style(el).overflowX) || !el.clientWidth || hidden(el)) continue
      const more = el.scrollWidth - el.clientWidth
      if (more > 1) notes.push(`scroll: ${describe(el)} holds ${more}px more than its width`)
    }
  }
  return { text, problems: [...problems], notes }
})()
