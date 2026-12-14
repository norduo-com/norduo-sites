import outfit300 from '@fontsource/outfit/files/outfit-latin-300-normal.woff2?url'
import outfit400 from '@fontsource/outfit/files/outfit-latin-400-normal.woff2?url'
import outfit500 from '@fontsource/outfit/files/outfit-latin-500-normal.woff2?url'

import { i18nFor } from '../i18n'
import { telHref } from '../shell'
import { Icon } from './Icon'

const FONTS = [
  [300, outfit300],
  [400, outfit400],
  [500, outfit500],
] as const

/**
 * The page's own CSS, inline: it is drawn without React Router, so there is no app.css to link.
 * The values are the prototype's (its closed page) and the Berghald colours in DESIGN.md.
 */
const CSS = `
${FONTS.map(
  ([weight, url]) =>
    `@font-face{font-family:Outfit;font-weight:${String(weight)};font-display:swap;src:url(${url}) format('woff2')}`,
).join('')}
*{box-sizing:border-box}html,body{margin:0;height:100%}
body{font-family:Outfit,ui-sans-serif,system-ui,sans-serif;background:#23452a;color:#fff;-webkit-font-smoothing:antialiased;display:flex;flex-direction:column;min-height:100vh;position:relative;overflow-x:hidden}
.bg{position:fixed;inset:0;background:url(/hero/poster-lg.webp) center/cover;opacity:.22;filter:grayscale(.3)}
.bg::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(35,69,42,.55),#23452a 85%)}
header,main,footer{position:relative;z-index:1}
header{padding:28px clamp(20px,5vw,64px)}header img{height:34px;width:auto}
main{flex:1;display:flex;flex-direction:column;justify-content:center;padding:24px clamp(20px,5vw,64px) 48px;max-width:980px;animation:in .7s cubic-bezier(.2,.8,.2,1)}
.eyebrow{display:inline-flex;align-items:center;gap:10px;font-size:14px;font-weight:500;letter-spacing:.14em;text-transform:uppercase;color:#ddf28c}
.eyebrow i{width:8px;height:8px;border-radius:50%;background:#ddf28c}
h1{margin:18px 0 0;font-size:clamp(44px,7.5vw,96px);line-height:.95;font-weight:500;letter-spacing:-.03em}
.lead{margin:22px 0 0;font-size:clamp(18px,2vw,22px);font-weight:300;line-height:1.5;color:rgba(255,255,255,.82);max-width:600px}
.contact{margin-top:36px;display:flex;flex-wrap:wrap;gap:12px}
.contact a{display:inline-flex;align-items:center;gap:10px;min-height:54px;padding:0 24px;border-radius:999px;background:#ddf28c;color:#14181a;font-size:17px;font-weight:500;text-decoration:none;overflow-wrap:anywhere;transition:transform .2s}
.contact a.line{background:transparent;color:#fff;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.4)}
.contact a:hover{transform:translateY(-2px)}
footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;padding:22px clamp(20px,5vw,64px);border-top:1px solid rgba(255,255,255,.12);font-size:14px;color:rgba(255,255,255,.6)}
footer a{color:rgba(255,255,255,.85);text-decoration:underline;text-underline-offset:3px}
footer a:hover{color:#ddf28c}
:focus-visible{outline:2px solid #ddf28c;outline-offset:3px;border-radius:8px}
@keyframes in{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){main{animation:none}.contact a{transition:none}}
`

/**
 * What every public address shows while the site is locked (docs/ops.md, Lock a site): that the
 * website is closed for now, how to reach the company, and the way into Vefstjórn. A whole
 * document with no script.
 */
export function LockedPage({
  locale,
  company,
  phone,
  email,
}: {
  locale: string
  company: string
  phone?: string
  email?: string
}) {
  const t = i18nFor(locale).getFixedT(locale, 'site')
  return (
    <html lang={locale}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <meta name="theme-color" content="#2f5a36" />
        <title>{t('locked.title', { company })}</title>
        <style>{CSS}</style>
      </head>
      <body>
        <div className="bg" aria-hidden="true" />
        <header>
          <img src="/logo_w.png" alt={company} />
        </header>
        <main>
          <span className="eyebrow">
            <i aria-hidden="true" />
            {company}
          </span>
          <h1>{t('locked.heading')}</h1>
          <p className="lead">{t('locked.lead')}</p>
          <div className="contact">
            {phone && (
              <a href={telHref(phone)}>
                <Icon name="phone" size={18} />
                {phone}
              </a>
            )}
            {email && (
              <a className="line" href={`mailto:${email}`}>
                <Icon name="mail" size={18} />
                {email}
              </a>
            )}
          </div>
        </main>
        <footer>
          <span>
            © {new Date().getFullYear()} {company}
          </span>
          <span>
            {t('locked.editor')} <a href="/vefstjorn">{t('locked.signIn')}</a>
          </span>
        </footer>
      </body>
    </html>
  )
}
