import type { Attachment } from '../mailer'
import { images } from './assets'
import { periodText, wholeMonth } from './format'
import { t } from './text'

/*
 * What Norduo's emails share, after the approved designs (kept outside this repo): one card at
 * most 600px wide, built of tables with inline styles. Glows and round corners are extras that
 * Outlook drops. The pictures travel with the email, so nothing has to be hosted.
 */

export const FONT = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Arial, sans-serif"
export const INK = '#0F4A52'
export const MUTED = '#4C7A80'
export const LEAD = '#3E6C72'
export const ACC = '#1F8075'
export const BG = '#F3FAF7'
export const LINE = '#DCE9E6'

export const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`)

/** A table that only lays out. */
export const table = (rows: string, style = '', width = '100%') =>
  `<table role="presentation" width="${width}" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;${style}">${rows}</table>`

export const img = (cid: string, width: number, height: number, alt: string, style = '') =>
  `<img src="cid:${cid}" width="${String(width)}" height="${String(height)}" alt="${escape(alt)}" style="display:block;border:0;${style}">`

export const paragraph = (html: string, style: string) =>
  `<p style="margin:0;font-family:${FONT};${style}">${html}</p>`

/** The one button: a row holding a pill with a small picture, and what stands beside it. */
export const button = (url: string, icon: keyof typeof images, label: string, beside: string) =>
  `<tr><td style="padding-top:24px">${table(
    `<tr><td bgcolor="${ACC}" style="border-radius:999px;background:${ACC}"><a href="${escape(url)}" style="display:inline-block;padding:0 26px;font-family:${FONT};font-size:16px;font-weight:600;line-height:50px;color:#FFFFFF;text-decoration:none;white-space:nowrap"><img src="cid:${icon}" width="18" height="18" alt="" style="border:0;vertical-align:-3px;margin-right:8px">${escape(label)}</a></td><td style="padding-left:20px">${beside}</td></tr>`,
    '',
    'auto',
  )}</td></tr>`

export interface EmailPage {
  subject: string
  /** The round picture above the eyebrow, 80 × 80 with its ring. */
  icon: keyof typeof images
  eyebrow: string
  /** The eyebrow's colour, which is the email's tone. */
  tone: string
  heading: string
  /** The sentence under the heading, already escaped. */
  lead: string
  /** Table rows between the heading and the footer. */
  body: string
  help: string
  line: string
}

export function emailPage(page: EmailPage): string {
  const header = [
    `<tr><td>${img('logo', 107, 34, 'Norduo')}</td></tr>`,
    `<tr><td style="padding-top:34px">${img(page.icon, 80, 80, '', 'margin-left:-10px')}</td></tr>`,
    `<tr><td style="padding-top:12px">${paragraph(escape(page.eyebrow), `font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${page.tone}`)}</td></tr>`,
    `<tr><td style="padding-top:12px"><h1 style="margin:0;font-family:${FONT};font-size:44px;line-height:1;font-weight:800;letter-spacing:-1.6px;color:${INK}">${escape(page.heading)}</h1></td></tr>`,
    `<tr><td style="padding-top:12px">${paragraph(page.lead, `font-size:18px;line-height:1.5;color:${LEAD}`)}</td></tr>`,
  ].join('')

  const footer = [
    `<tr><td>${paragraph(escape(t('email.footer.tagline')), 'font-size:22px;font-weight:800;letter-spacing:-.6px;color:#FFFFFF')}</td></tr>`,
    `<tr><td style="padding-top:8px">${paragraph(escape(page.help), 'font-size:13px;color:#CFE6E2')}</td></tr>`,
    `<tr><td style="padding-top:14px">${paragraph(escape(page.line), 'font-size:12px;color:#9CC4BE')}</td></tr>`,
  ].join('')

  const glows =
    'radial-gradient(ellipse 230px 180px at 82% 40px, rgba(188,220,73,.45), rgba(188,220,73,0) 100%), radial-gradient(ellipse 210px 150px at 55% 90px, rgba(79,190,168,.35), rgba(79,190,168,0) 100%), linear-gradient(180deg, #F3FAF7 0%, #FFFFFF 100%)'
  const footerGlow =
    'radial-gradient(ellipse 160px 110px at 82% 100%, rgba(117,184,59,.55), rgba(117,184,59,0) 100%)'

  const card = table(
    [
      `<tr><td bgcolor="#FFFFFF" style="padding:32px 6.6% 40px;background-color:#FFFFFF;background-image:${glows};border-radius:28px 28px 0 0">${table(header)}</td></tr>`,
      `<tr><td bgcolor="#FFFFFF" style="padding:0 6.6% 36px;background-color:#FFFFFF">${table(page.body)}</td></tr>`,
      `<tr><td bgcolor="${INK}" style="padding:40px 8% 44px;background-color:${INK};background-image:${footerGlow};border-radius:0 0 28px 28px">${table(footer)}</td></tr>`,
    ].join(''),
    'max-width:600px;margin:0 auto;box-shadow:0 18px 50px rgba(15,74,82,.10);border-radius:28px',
  )

  return `<!doctype html>
<html lang="is">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(page.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${BG};color:${INK}">
${table(
  `<tr><td align="center" style="padding:28px 12px 40px"><!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->${card}<!--[if mso]></td></tr></table><![endif]--></td></tr>`,
  `background:${BG}`,
)}
</body>
</html>`
}

/** Where Vefstjórn's Áskrift is, when we know the site's address. */
export const subscriptionUrl = (domain: string | null) =>
  domain ? `https://${domain}/vefstjorn/subscription` : null

/** How a sentence names the period a charge is for: "í desember", or the days it covers. */
export function periodPhrase(planMonths: number, start: string, end: string): string {
  const month = planMonths === 1 ? wholeMonth(start, end) : null
  return month
    ? t('email.lead.month', { month })
    : t('email.lead.period', { period: periodText(start, end) })
}

/** The pictures `html` shows, attached so that the email carries them. */
export const inlinePictures = (html: string): Attachment[] =>
  (Object.keys(images) as (keyof typeof images)[])
    .filter((cid) => html.includes(`cid:${cid}"`))
    .map((cid) => ({
      content: new Uint8Array(images[cid]),
      filename: `${cid}.png`,
      type: 'image/png',
      disposition: 'inline',
      contentId: cid,
    }))
