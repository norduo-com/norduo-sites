import type { AmountLine } from '@norduo/cms/subscription'
import fontkit from '@pdf-lib/fontkit'
import { PageSizes, PDFDocument, type PDFFont, type PDFImage, StandardFonts } from 'pdf-lib'

import { fonts, glows, images } from './assets'
import { Canvas, colour, PAGE, type TextStyle } from './canvas'
import type { InvoiceData } from './data'
import { dkkExact, kronur, longDay, periodText, rateText, shortDay } from './format'
import type { Seller } from './seller'
import { t, type TextKey } from './text'

/*
 * The invoice on A4, after the approved design (`billing` design 02, kept outside this repo).
 * It is built once and kept: what it says comes from the invoice row and the client as they are
 * when it is built.
 */

const INK = colour('#0F4A52')
const MUTED = colour('#4C7A80')
const LEAD = colour('#3E6C72')
const ACC = colour('#1F8075')
const BG = colour('#F3FAF7')
const LINE = colour('#DCE9E6')
const MINT = colour('#DCF1EC')
const WHITE = colour('#FFFFFF')
const ON_DARK = colour('#CFE6E2')
const NOTE_BG = colour('#F7FCFA')
const NOTE_LINE = colour('#BFE0D8')
const NOTE_INK = colour('#2F5F65')

const LEFT = 56
const RIGHT = PAGE.width - 56
const WIDTH = RIGHT - LEFT

const CHECK = 'M5 12.5l4.5 4.5L19 7.5'

interface Fonts {
  regular: PDFFont
  semibold: PDFFont
  bold: PDFFont
  heavy: PDFFont
  mono: PDFFont
}

/** Draws text whose right edge is at `right`. */
const right = (
  c: Canvas,
  text: string,
  edge: number,
  top: number,
  style: TextStyle,
  line?: number,
) => {
  c.text(text, edge - c.widthOf(text, style), top, style, line)
}

/** `style` made smaller until `text` fits `width`. */
function fitted(c: Canvas, text: string, width: number, style: TextStyle): TextStyle {
  let size = style.size
  while (size > 8 && c.widthOf(text, { ...style, size }) > width) size -= 0.5
  return { ...style, size }
}

function header(c: Canvas, f: Fonts, data: InvoiceData) {
  const rows: [string, string, TextStyle][] = [
    [t('pdf.number'), data.number, { font: f.bold, size: 13, color: INK }],
    [t('pdf.issued'), longDay(data.issuedOn), { font: f.semibold, size: 13, color: INK }],
    [
      t('pdf.period'),
      periodText(data.periodStart, data.periodEnd),
      { font: f.semibold, size: 13, color: INK },
    ],
  ]
  if (data.orderId) {
    rows.push([t('pdf.reference'), data.orderId, { font: f.mono, size: 11, color: INK }])
  }
  const valueWidth = Math.max(...rows.map(([, value, style]) => c.widthOf(value, style)))
  const label: TextStyle = { font: f.regular, size: 13, color: MUTED }
  for (const [i, [name, value, style]] of rows.entries()) {
    const baseline = 48 + 12.6 + i * 20.75
    c.textAt(value, RIGHT - c.widthOf(value, style), baseline, style)
    c.textAt(name, RIGHT - valueWidth - 18 - c.widthOf(name, label), baseline, label)
  }
}

function headline(c: Canvas, f: Fonts, data: InvoiceData) {
  c.text(
    t('pdf.eyebrow').toLocaleUpperCase('is'),
    LEFT,
    172,
    { font: f.bold, size: 14, color: ACC, tracking: 1.96 },
    17,
  )

  const free = data.total === 0
  const title = t(free ? 'pdf.free' : 'pdf.paid')
  const detail = [
    shortDay(data.paidOn),
    ...(data.card ? [`${data.card.brand} •••• ${data.card.last4}`] : []),
  ].join(' · ')
  const titleStyle: TextStyle = { font: f.heavy, size: 17, color: INK, tracking: -0.2 }
  const detailStyle: TextStyle = { font: f.regular, size: 13, color: LEAD }
  const textWidth = Math.max(c.widthOf(title, titleStyle), c.widthOf(detail, detailStyle))
  const textLeft = RIGHT - textWidth
  c.circle(textLeft - 12 - 23, 231, 29, MINT)
  c.circle(textLeft - 12 - 23, 231, 23, ACC)
  c.icon(CHECK, textLeft - 12 - 34, 220, 22, WHITE, 2.6)
  c.text(title, textLeft, 212, titleStyle, 21.25)
  c.text(detail, textLeft, 233.25, detailStyle, 16.25)

  const amount = dkkExact(data.total)
  const big = fitted(c, amount, textLeft - 12 - 46 - 24 - LEFT, {
    font: f.heavy,
    size: 66,
    color: INK,
    tracking: -2.4,
  })
  c.textAt(amount, LEFT, 253.5, big)
}

type BoxLine = [string, TextStyle, number]

/** The seller's and the customer's boxes, as tall as the fuller one. */
function parties(c: Canvas, f: Fonts, data: InvoiceData, seller: Seller): number {
  const width = (WIDTH - 20) / 2
  const inner = width - 44
  const body: TextStyle = { font: f.regular, size: 13.5, color: INK }
  const name: TextStyle = { font: f.bold, size: 16, color: INK }
  const lines = (title: string, rest: (string | null | undefined)[]): BoxLine[] => [
    ...c.wrap(title, inner, name).map((l): BoxLine => [l, name, 24]),
    ...rest
      .filter((v): v is string => Boolean(v))
      .flatMap((v) => c.wrap(v, inner, body).map((l): BoxLine => [l, body, 20.25])),
  ]

  const { client } = data
  const columns: [TextKey, BoxLine[]][] = [
    [
      'pdf.seller',
      lines(seller.name, [
        seller.careOf && t('pdf.careOf', { name: seller.careOf }),
        seller.address,
        t('pdf.cvr', { cvr: seller.cvr }),
        seller.email,
      ]),
    ],
    [
      'pdf.customer',
      lines(client.name, [
        client.contactName && t('pdf.attention', { name: client.contactName }),
        [client.address, client.country].filter(Boolean).join(', '),
        client.kennitala && t('pdf.kennitala', { kennitala: client.kennitala }),
        client.vskNumber && t('pdf.vsk', { number: client.vskNumber }),
        client.email,
      ]),
    ],
  ]
  const top = 296
  const height =
    Math.max(...columns.map(([, rows]) => rows.reduce((sum, [, , line]) => sum + line + 3, 0))) + 58

  for (const [i, [heading, rows]] of columns.entries()) {
    const x = LEFT + i * (width + 20)
    c.box(x, top, width, height, 20, { fill: BG })
    c.text(
      t(heading).toLocaleUpperCase('is'),
      x + 22,
      top + 20,
      { font: f.bold, size: 11.5, color: ACC, tracking: 1.15 },
      17.25,
    )
    let y = top + 20 + 17.25 + 4 + 3
    for (const [text, style, line] of rows) {
      c.text(text, x + 22, y, style, line)
      y += line + 3
    }
  }
  return top + height
}

interface TableRow {
  title: string
  detail: string
  amount: number
}

function tableRow(data: InvoiceData, line: AmountLine): TableRow {
  const { domain } = data.client
  if (line.kind === 'plan') {
    return {
      title: t('pdf.line.hosting', { site: domain ? t('pdf.line.site', { domain }) : '' }),
      detail: t('pdf.line.hosting.en', {
        months: t(`pdf.line.months.${String(line.months)}` as TextKey),
        period: periodText(data.periodStart, data.periodEnd),
      }),
      amount: line.amount,
    }
  }
  return {
    title: line.label,
    detail: t(line.kind === 'discount' ? 'pdf.line.discount.en' : 'pdf.line.credit.en'),
    amount: line.amount,
  }
}

/** The lines. `padding` is above and below each one: less when there are many. */
function table(c: Canvas, f: Fonts, data: InvoiceData, top: number, padding: number): number {
  const head: TextStyle = { font: f.bold, size: 11.5, color: MUTED, tracking: 1.15 }
  const cell: TextStyle = { font: f.regular, size: 14.5, color: INK }
  const rows = data.lines.map((line) => tableRow(data, line))
  const widest = Math.max(...rows.map((r) => c.widthOf(dkkExact(r.amount), cell)))
  const unitEdge = Math.min(643, RIGHT - widest - 14)
  const quantityEdge = Math.min(539, unitEdge - widest - 20)
  const headings: [TextKey, number | null][] = [
    ['pdf.column.description', null],
    ['pdf.column.quantity', quantityEdge],
    ['pdf.column.unit', unitEdge],
    ['pdf.column.amount', RIGHT],
  ]
  for (const [key, edge] of headings) {
    const text = t(key).toLocaleUpperCase('is')
    c.text(text, edge === null ? LEFT : edge - c.widthOf(text, head), top, head, 14)
  }
  c.rule(LEFT, top + 25, WIDTH, 2, INK)

  const title: TextStyle = { font: f.bold, size: 14.5, color: INK }
  const detail: TextStyle = { font: f.regular, size: 13, color: MUTED }
  const inner = quantityEdge - 40 - LEFT
  let y = top + 27
  for (const row of rows) {
    const titles = c.wrap(row.title, inner, title)
    const details = c.wrap(row.detail, inner, detail)
    const height = titles.length * 17.5 + details.length * 15.75
    let lineTop = y + padding
    for (const text of titles) {
      c.text(text, LEFT, lineTop, title, 17.5)
      lineTop += 17.5
    }
    for (const text of details) {
      c.text(text, LEFT, lineTop, detail, 15.75)
      lineTop += 15.75
    }
    const middle = y + padding + height / 2 - 8.75
    right(c, '1', quantityEdge, middle, cell, 17.5)
    right(c, dkkExact(row.amount), unitEdge, middle, cell, 17.5)
    right(c, dkkExact(row.amount), RIGHT, middle, cell, 17.5)
    y += height + padding * 2
    c.rule(LEFT, y, WIDTH, 1, LINE)
    y += 1
  }
  return y
}

/** The tax note beside the totals. */
function totals(c: Canvas, f: Fonts, data: InvoiceData, top: number): number {
  const noteWidth = WIDTH - 280 - 28
  const note: TextStyle = { font: f.regular, size: 12.5, color: NOTE_INK }
  const noteLines = c.wrap(t('pdf.vat.note'), noteWidth - 32, note)
  const noteHeight = 14 + 16 + 3 + noteLines.length * 18.75 + 14
  c.box(LEFT, top, noteWidth, noteHeight, 14, {
    fill: NOTE_BG,
    border: NOTE_LINE,
    borderWidth: 1.5,
  })
  c.text(t('pdf.vat.title'), LEFT + 16, top + 14, { font: f.heavy, size: 13, color: INK }, 16)
  for (const [i, text] of noteLines.entries()) {
    c.text(text, LEFT + 16, top + 33 + i * 18.75, note, 18.75)
  }

  const x = RIGHT - 280
  const vat: TextStyle = { font: f.regular, size: 14.5, color: LEAD }
  c.text(t('pdf.vat.label'), x, top, vat, 17.5)
  right(c, t('pdf.vat.value'), RIGHT, top, vat, 17.5)
  c.rule(x, top + 26.5, 280, 2, INK)
  c.textAt(t('pdf.total'), x, top + 65, { font: f.bold, size: 14.5, color: INK })
  const amount: TextStyle = { font: f.heavy, size: 26, color: INK, tracking: -0.5 }
  c.textAt(dkkExact(data.total), RIGHT - c.widthOf(dkkExact(data.total), amount), top + 65, amount)
  let end = top + 71
  if (data.iskRate !== null && data.total > 0) {
    const small: TextStyle = { font: f.regular, size: 12.5, color: MUTED }
    c.text(t('pdf.isk', { rate: rateText(data.iskRate) }), x, top + 80, small, 15)
    right(c, kronur(data.total, data.iskRate), RIGHT, top + 80, small, 15)
    end = top + 95
  }
  return Math.max(end, top + noteHeight)
}

const CARDS_HEIGHT = 84

/** An id too long for one line, broken after the hyphen nearest its middle. */
function halves(id: string): string[] {
  const middle = id.length / 2
  const breaks = [...id.matchAll(/-/g)].map((m) => m.index + 1)
  const nearest = breaks.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0]
  const at = nearest ?? Math.ceil(middle)
  return [id.slice(0, at), id.slice(at)]
}

/** A card's value and the line under it. The provider's order ids are long: two lines then. */
function cardText(c: Canvas, f: Fonts, x: number, top: number, value: string, sub: string) {
  const room = (WIDTH - 28) / 3 - 30
  const style: TextStyle = { font: f.semibold, size: 14.5, color: INK }
  const fits = c.widthOf(value, style) <= room
  if (fits) {
    c.text(value, x, top + 33, style, 17.5)
  } else {
    for (const [i, part] of halves(value).entries()) {
      const small = fitted(c, part, room, { ...style, size: 12 })
      c.text(part, x, top + 32 + i * 15, small, 15)
    }
  }
  const under: TextStyle = { font: f.regular, size: 12, color: MUTED }
  c.text(sub, x, top + (fits ? 53.5 : 63), fitted(c, sub, room, under), 14.5)
}

/** What the next payment takes, naming its card when it isn't the one that paid this. */
function nextCharge({ total, otherCard }: NonNullable<InvoiceData['next']>): string {
  if (total === 0) return t('pdf.next.free')
  const amount = dkkExact(total)
  return otherCard
    ? t('pdf.next.amount.card', { amount, card: `${otherCard.brand} •••• ${otherCard.last4}` })
    : t('pdf.next.amount', { amount })
}

/** How it was paid, what comes next, and the provider's reference. */
function cards(c: Canvas, f: Fonts, data: InvoiceData, top: number) {
  const width = (WIDTH - 28) / 3
  const { card, next, orderId } = data
  const boxes: [string, string, string][] = [
    [
      t('pdf.method'),
      data.total === 0 || !card ? t('pdf.method.free') : `${card.brand} •••• ${card.last4}`,
      data.total === 0 || !card ? '' : t('pdf.method.paid', { date: shortDay(data.paidOn) }),
    ],
  ]
  if (next) {
    boxes.push([t('pdf.next'), longDay(next.date), nextCharge(next)])
  }
  if (orderId) boxes.push([t('pdf.order'), orderId, t('pdf.order.provider')])

  for (const [i, [label, value, sub]] of boxes.entries()) {
    const x = LEFT + i * (width + 14)
    c.box(x, top, width, CARDS_HEIGHT, 18, { border: LINE })
    c.text(
      label.toLocaleUpperCase('is'),
      x + 18,
      top + 16,
      { font: f.bold, size: 11.5, color: MUTED, tracking: 1.15 },
      14,
    )
    cardText(c, f, x + 18, top, value, sub)
  }
}

function footerLayout(c: Canvas, f: Fonts, seller: Seller) {
  const width = PAGE.width - 48
  const textWidth = ((width - 68 - 28) * 1.3) / 2.3
  const text: TextStyle = { font: f.regular, size: 12.5, color: ON_DARK }
  const lines = c.wrap(t('pdf.manage', { email: seller.email }), textWidth, text)
  const height = 26 + 27.5 + 8 + lines.length * 19.4 + 26
  return { width, text, lines, height, top: PAGE.height - 24 - height }
}

function footer(c: Canvas, f: Fonts, seller: Seller, glow: PDFImage) {
  const { width, text, lines, height, top } = footerLayout(c, f, seller)
  c.box(24, top, width, height, 26, { fill: INK })
  c.clipped(24, top, width, height, 26, () => {
    c.glow(glow, 24 + width - 130, top + height - 10, 190, 130, 0.55)
  })
  c.text(
    t('pdf.thanks'),
    58,
    top + 26,
    { font: f.heavy, size: 25, color: WHITE, tracking: -0.8 },
    27.5,
  )
  for (const [i, line] of lines.entries()) c.text(line, 58, top + 61.5 + i * 19.4, text, 19.4)

  const edge = 24 + width - 34
  const last = top + height - 26 - 15
  right(c, seller.website, edge, last - 38, { font: f.bold, size: 12.5, color: WHITE }, 15)
  right(c, seller.email, edge, last - 19, text, 15)
  right(c, t('pdf.cvr', { cvr: seller.cvr }), edge, last, text, 15)
}

export async function invoicePdf(data: InvoiceData, seller: Seller): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const embed = (bytes: ArrayBuffer) => doc.embedFont(bytes, { subset: true })
  const f: Fonts = {
    regular: await embed(fonts.regular),
    semibold: await embed(fonts.semibold),
    bold: await embed(fonts.bold),
    heavy: await embed(fonts.heavy),
    mono: await doc.embedFont(StandardFonts.CourierBold),
  }
  const logo = await doc.embedPng(images.logo)

  const issued = new Date(`${data.issuedOn}T00:00:00Z`)
  doc.setTitle(t('pdf.title', { number: data.number }))
  doc.setAuthor(seller.name)
  doc.setLanguage('is')
  doc.setCreationDate(issued)
  doc.setModificationDate(issued)

  const newPage = () => new Canvas(doc.addPage(PageSizes.A4))
  let c = newPage()
  c.glow(await doc.embedPng(glows.lime), 664, 40, 310, 260, 0.38)
  c.glow(await doc.embedPng(glows.teal), 474, 90, 280, 210, 0.3)
  c.image(logo, LEFT, 48, 119, 38)
  header(c, f, data)
  headline(c, f, data)
  const boxesEnd = parties(c, f, data, seller)
  // Many lines sit closer, so that an ordinary invoice stays on one page.
  const padding = data.lines.length > 2 ? 8 : 16
  const tableEnd = table(c, f, data, boxesEnd + 32, padding)
  let y = totals(c, f, data, tableEnd + 16) + 30
  if (y + CARDS_HEIGHT + 16 > footerLayout(c, f, seller).top) {
    c = newPage()
    y = LEFT
  }
  cards(c, f, data, y)
  footer(c, f, seller, await doc.embedPng(glows.green))
  return doc.save()
}
