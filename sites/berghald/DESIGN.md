---
version: alpha
name: Berghald
description: Calm, premium landscaping site. Warm off-white canvas, white cards, big rounded green and near-black boxes, one lime accent, light-weight Outfit headings, photo-led. Scroll reveals are gentle and always optional.
colors:
  ink: '#14181A'
  muted: '#5C6460'
  bg: '#ECEEE8'
  card: '#FFFFFF'
  green: '#2F5A36'
  deep: '#23452A'
  acc: '#DDF28C'
  line: '#DDE0D9'
typography:
  family: "Outfit, 'Avenir Next', 'Segoe UI', ui-sans-serif, system-ui, sans-serif"
  weights: { body: 300, ui: 400, label: 500 }
spacing:
  {
    g: 'clamp(16px,3vw,40px)',
    in: 'clamp(20px,3.6vw,56px)',
    s: 'clamp(64px,9vw,128px)',
    s2: 'clamp(40px,5vw,72px)',
    cp: 16px,
    tp: '28px (22px mobile)',
    grid: 16px,
  }
rounded: { box: '36px (28px mobile)', card: '28px (24px mobile)', img: 18px, full: 9999px }
---

# Berghald design

How the Berghald site looks and behaves. Written from the private prototype (a single-file HTML mock-up kept outside this repo), reconciled with the code in `sites/berghald/app`.

This is the public site. The admin's rules are in [`packages/cms/DESIGN.md`](../../packages/cms/DESIGN.md); Berghald only sets its colours and the two gradients behind Áskrift's filled panels (`html:has([data-vefstjorn])` in `app/app.css`) and, in `cms.config.ts`, its logo and menu icons.

- **The prototype is normative for the look; this repo is normative for names.** Use the Tailwind token and class names below, not the prototype's CSS variables (`--g` is `p-g`, `--rb`/`--rc`/`--ri` are `rounded-box`/`rounded-card`/`rounded-img`).
- Status tags: **built** = in `app/` and matches; **differs** = built, deviates from the prototype (listed in [Known differences](#known-differences)); **not built** = specified here, no code on main yet. Grep `app/app.css` and `app/components` before building a "not built" item; another branch may have it.
- Public repo: no photos, copy or client data here. Icelandic words are UI examples only.

## 1. Visual theme

- Light page (`bg-bg`), content on white cards (`bg-card`). No dark mode.
- Hierarchy comes from **big rounded boxes**: a green gradient header (`bg-panel`), flat dark-green boxes (`bg-deep`: CTA, quote), near-black boxes (`bg-ink`: crane feature, tools, footer). Boxes sit inside the gutter, never edge to edge.
- Type is light (300) and large; weight 500 is for small uppercase labels and emphasis.
- Real photos carry the page. No stock imagery, illustrations or icons-as-decoration beyond the small line icon set.
- Motion is soft ease-out reveals; everything works without JavaScript and with `prefers-reduced-motion`.

## 2. Colour

Tailwind theme colours in `app/app.css` (`bg-ink`, `text-muted`, `border-line`, …). Use these, not hex.

| Token   | Value     | Role                                                                                 |
| ------- | --------- | ------------------------------------------------------------------------------------ |
| `ink`   | `#14181A` | Text, dark boxes, `btn-dark`, pressed chips, footer, mobile bar                      |
| `muted` | `#5C6460` | Secondary text, card descriptions, `lead` on light                                   |
| `bg`    | `#ECEEE8` | Page background, form box fill; Vefstjórn's background too                           |
| `card`  | `#FFFFFF` | Cards, inputs                                                                        |
| `green` | `#2F5A36` | Eyebrows and icons on light, switch-on, header gradient mid stop                     |
| `deep`  | `#23452A` | Flat green boxes (CTA, quote), menu overlay                                          |
| `acc`   | `#DDF28C` | Lime accent: primary button, eyebrows/hover/icons **on dark or green** surfaces only |
| `line`  | `#DDE0D9` | Hairlines, table rules                                                               |

- `bg-panel` (utility) is the header gradient: `radial-gradient(60% 55% at 68% 42%, #86B274 → transparent 70%)` over `linear-gradient(165deg, #4D7A47, #2F5A36 55%, #1F3D27)`.
- Text on dark: `text-white` for headings, `text-white/80` for leads, `/75` for card text, `/60` for footer headings and legal line, `/15`-`/40` for hairlines and chip borders.
- On light, `acc` is never text or background of a large area; it appears on a dark surface or not at all. Light-surface accent is `green`.

**Literals with no token** (keep as plain CSS in `app.css` component classes; do not invent utility names):

| Value                  | Use                                                    |
| ---------------------- | ------------------------------------------------------ |
| `#A9AFA9`              | Input, chip and option borders; steps rail dashes      |
| `#7C837E`              | Photo drop-zone dashed border                          |
| `#B3261E`              | Required star, invalid border, error text (only red)   |
| `#DCE8D3`              | Pale-green icon circles (values, steps before reached) |
| `#E6EFF9` on `#1F477F` | Season chip (the only blue)                            |
| `#3A413D`              | Long-form body text on policy pages                    |
| `#E5E8E1`              | Table header fill                                      |
| `#EEF5E6`              | Drop-zone drag-over fill                               |
| `#C9CEC8`              | Switch track off                                       |
| `rgb(20 24 26 / .16)`  | Dimmed words in the scroll-lit intro text              |

## 3. Typography

- Font: **Outfit** (latin subset, weights 300/400/500/600 via `@fontsource`; nothing in the prototype uses 600). Fallbacks in the front matter.
- Base: 300 weight, `line-height: 1.5`, antialiased. 400 for UI text (nav, chips, secondary buttons, check lists); 500 for eyebrows, labels, buttons, strong lines.
- `h1`-`h3`: weight 300, `letter-spacing: -0.02em`, `text-wrap: balance` (set globally in `app.css`).

| Role                 | Size / line height                                                                             | Where                                          |
| -------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Hero `h1`            | `clamp(42px,5.4vw,80px)` / 1.04                                                                | Home, thank-you                                |
| Page `h1`            | `clamp(40px,5vw,72px)` / 1.05                                                                  | `PageHeader`, 404                              |
| `.h2` (class)        | `clamp(32px,4vw,56px)` / 1.08                                                                  | Every section heading                          |
| Big intro text       | `clamp(28px,3.6vw,52px)` / 1.18                                                                | `.bigtext`, centred, max 1080px                |
| Service row `h2`     | `clamp(30px,3vw,40px)`                                                                         | Services page                                  |
| Project/section `h2` | `clamp(28px,3vw,40px)`                                                                         | Project "about" block                          |
| Footer tagline       | `clamp(26px,2.6vw,36px)` / 1.15                                                                | Footer                                         |
| Quote phone number   | `clamp(34px,3.6vw,48px)` / 1.1                                                                 | Contact box                                    |
| Card `h3`            | 24 (service, step; 21 on mobile steps), 22 (project, value, cookie bar), 20 (team, tool names) | Cards                                          |
| `.lead` (class)      | `clamp(17px,1.4vw,20px)`                                                                       | Intro paragraph under a heading                |
| Review quote         | 18                                                                                             | `.rev`                                         |
| Body in cards        | 15, `text-muted`                                                                               | Descriptions                                   |
| Policy prose         | 17, `#3A413D`; `h2` `clamp(24px,2.4vw,30px)`                                                   | `.prose`                                       |
| Eyebrow              | 14 / 500 / `0.14em` / uppercase                                                                | `.eyebrow`; hero kicker is 15 / 400 / `0.12em` |
| Category, fact label | 12 / 500 / `0.12em` / uppercase                                                                | `.cat`, project facts                          |
| Footer heading       | 13 / 500 / `0.14em` / uppercase, `white/60`                                                    | `.footer-heading`                              |
| Small print          | 12-14                                                                                          | Chips on photos 12, notes 13, legal line 14    |

- `.eyebrow` and `.lead` in the **prototype** carry a default colour (eyebrow `green`, lead `muted`, both flipped on dark boxes). In the repo they carry none: add `text-green` / `text-acc` and `text-muted` / `text-white/80` explicitly.
- **Hyphenation:** the prototype sets no `hyphens` and has no soft hyphens. The repo adds `hyphens-auto wrap-anywhere` to page `h1`s because long Icelandic compounds overflow at 390px; set `lang` on `<html>` so hyphenation uses Icelandic rules. Keep it on `h1` only; body text wraps normally (`overflow-wrap: anywhere` only inside narrow policy columns and the thank-you box).
- Icelandic letters (þ ð æ ö á é í ó ú ý) must render in Outfit; never swap the face.

## 4. Spacing, radius, layout

Spacing and radius are fixed by `docs/spacing-system.md` (tokens in `packages/ui/src/tokens.css`). Short form:

| Class                            | Use                                                                    |
| -------------------------------- | ---------------------------------------------------------------------- |
| `px-g`, `pt-g`                   | Outer gutter; every box, grid and heading starts here                  |
| `p-in`, `px-in`                  | Inner padding of every big box; text in a box starts at `g + in`       |
| `mt-s`, `pt-s`, `gap-s`          | Between sections, before CTA and quote boxes                           |
| `mt-s2`, `pt-s2`, `gap-s2`       | Header → first content, between sub-blocks, above the footer           |
| `p-cp`                           | Image cards (service, project, team, tool, service rows); `pb` is 24px |
| `p-tp`                           | Text cards (review, value, facts, form, cookie bar)                    |
| `gap-grid`                       | Every card grid                                                        |
| `rounded-box` / `-card` / `-img` | Big boxes / cards and standalone images / images nested in a card      |
| `rounded-full`                   | Buttons, chips, pills, circles                                         |

- **Lint (`pnpm lint`) flags, in JSX `className`:** arbitrary values on padding, margin, gap, space, inset and `top/right/bottom/left` (`p-[14px]`), and any `rounded-*` other than `box`, `card`, `img`, `full`, `none`. Not flagged: `text-[clamp(…)]`, `tracking-[…]`, `leading-[…]`, `w-[…]`. Small gaps with no token (`gap-2`, `mt-3.5`) are allowed.
- Prototype radii with no token: inputs 14, table and table wrapper 16, caption chip 16, `.toc` links 10, thumbnails 10, lightbox media 12, focus ring 8. Put them in an `app.css` component class (plain `border-radius`), not in `className`. Prefer `rounded-img` (18) when a design allows it.
- Nesting rule: image card = `rounded-card` outside + `p-cp` + `rounded-img` photo inside. A standalone photo is `rounded-card`. A box inside the page is `rounded-box`.
- **Container (built):** content sits in `wrap` (`app.css`; the `--container-wrap: 1440px` token) = `padding-inline: g; max-width: 1440px; margin-inline: auto`, so content is at most **1360px** wide at the full 40px gutter and centred above 1440px. Every page's header box, `<main>`, the CTA box and the footer use it once, at the top level; below 1440px it is the gutter and nothing else. Header and footer boxes are inside the gutter only (no extra padding), and their backgrounds are boxes, not full-bleed strips, so they are capped too. Use `wrap` for a new top-level block; don't nest one inside another.
- **Page rhythm:** header box → `s2` → first block → `s` between sections → CTA box (`mt-s`) → footer box (`mt-s2`, black) → "made by" line.
- **Grids** (16px gap): services carousel (flex, snap-x, card `clamp(270px,26vw,340px)`); project grid `1.25fr 1fr 1fr` with first card spanning two rows; 3-up for values, reviews, project list; steps 4-up with a dashed rail; feature `1fr 1.1fr`; quote `0.8fr 1.2fr`; policy `260px 1fr`; project page `1fr 340px` (facts card sticky at `top: 96px`).
- **Breakpoints:** prototype uses two: **1100px** (tablet: nav folds to menu; feature, story, quote, policy and project-body grids go single column; project grid and project list go 2-up; steps 2-up, rail hidden; service rows stay two-column) and **760px** (mobile: see section 9). Tokens switch at `max-width: 767px`. The repo mixes Tailwind `lg` (1024), `md` (768) and `app.css` queries at 1100/960/760. For new CSS in `app.css` use 1100 and 760 to match the prototype; for utilities use `lg:`/`md:`.

## 5. Components

### Buttons (built, differs)

| Class          | Spec                                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------------------- |
| `btn`          | 52px tall, `0 24px`, pill, 16/500, `gap 10`, no wrap. Hover: lift `-2px` (0.25s). Icon arrow nudges `+4px` right |
| `btn btn-acc`  | `acc` fill, `ink` text. Primary on dark/green surfaces                                                           |
| `btn btn-dark` | `ink` fill, white text. Primary on light surfaces                                                                |
| `btn btn-line` | 1px `currentColor` border, transparent, weight 400. Secondary anywhere                                           |
| `btn-sm`       | 44px, `0 18px`, 15px (nav quote button, carousel "all", form file picker)                                        |
| `icon-btn`     | 48px circle, 1px border; hover fills `ink`, text white (carousel arrows, lightbox close)                         |
| `round`        | 44px circle with `white/60` border; hover fills white (scroll-down, socials)                                     |
| `link`         | Text + arrow, 15/500; arrow nudges on hover. Used at the bottom of cards                                         |

- Pairs: on dark/green, `btn-acc` + `btn-line` (phone, with phone icon). On light, `btn-dark` + `btn-line`. One filled button per group.
- Labels are verbs or the offer: "Fáðu tilboð", "Sjá öll verkefni", "Senda fyrirspurn", with `arrow` icon for forward moves.
- The arrow slides inside the button's padding on hover, so the button never changes size. It comes with `.btn` and `.link` around `<Icon name="arrow">`.
- Anything that changes fill, text or border colour on hover (pills, chips, `icon-btn`, `round`) takes the `fade-fill` class: 0.4s, off under reduced motion.
- The prototype defines no disabled style; submitting swaps the label to "Sendi…" and disables the button. The repo uses `disabled:opacity-50` (policy page); keep that.
- Carousel arrows (`icon-btn`) use the real `disabled` attribute at the start and end of the row (both when it all fits): `opacity .5`, default cursor, no hover fill. State comes from `useScrollEnds`; the prototype has no style for it.
- Focus: prototype uses a 2px `ink` ring, offset 3px, radius 8, switching to `acc` inside dark/green boxes. The repo uses `currentColor` (white on dark boxes, no radius): a deliberate simplification, see Known differences.

### Links

Inline links in prose and leads: underline, `underline-offset: 3px`, hover `green` (on dark: `acc`) with thicker underline. Nav links: underline on hover and `aria-current=page`.

### Cards

Tags per card: service and project cards on the home page are **built** (`scard`, `pc`); the others are **built, differs** or **not built** as noted.

- **Service card (`scard`)**: white, `rounded-card`, `p-cp` (24px bottom), 4:3 image `rounded-img`, `h3` 24, text 15 `muted`, `link`. Optional season chip: pill, 12/500, `#E6EFF9`/`#1F477F`.
- **Project card (`pc`)**: same shell; image fills remaining height (min 180px) with a `cnt` chip bottom-right (`ink/75` pill, white 12px, photo icon + count); category label (12 uppercase `green`), `h3` 22, text 15, `link`.
- **Hover:** card lifts `-6px` with `0 18px 40px rgb(20 24 26 / .08)`; photo scales 1.05-1.06 over 0.8s. Only clickable cards do this. Text-only cards (value, review, facts) do not move.
- **Value card** (built, differs): white, `p-tp`, 52px pale-green circle icon (`green` line icon 24px, stroke 1.5), `h3` 22, text 15 `muted`. Repo: `h3` is `text-xl` (20), body text is default size, no circle behind the icon.
- **Review** (built): white, `p-tp`, quote 18, name 500 + place 14 `muted`.
- **Team person** (about, differs): image card, portrait 4:5 photo (`rounded-img`), name 20/400, role 15 `muted`, optional phone link. Grid `auto-fill minmax(260px,1fr)`, max 760px. Repo: 3-up, 4:3 photo.
- **Tool card** (differs): on the dark tools box, `white/6` fill, image 4:3, name 20/400, text `white/70`. Repo: equipment cards are white on the page background, no dark box.
- **Facts card** (project, differs): white, `p-tp`, `dl` with 12px uppercase `muted` terms, sticky at `top: 96px`. Repo: same card, not sticky, terms use the 14px `eyebrow` style, sits in a `1fr 2fr` grid instead of `1fr 340px`.

### Navigation

- **Header nav (built, differs):** inside the green panel, `pt` about `0.55 × in`. Logo left (wordmark image 26px tall; the repo currently sets the text "Berghald"), links centre at 16/400 with `gap-9`, right side: language pill (44px, `white/55` border, globe + "EN"), `btn-acc btn-sm` quote button, burger. Below 1100 the links fold; below 760 the pill text and quote button hide and only globe + burger remain.
- **Sticky mini header (not built):** fixed pill at `top: 12px`, inset by `g`, `ink/88` with 14px backdrop blur, white text, logo 22px, links 15 with `gap 28`, quote button and burger. Slides in from above (0.45s) once scrolled past 80% of the hero height (260px on pages with no hero); `aria-hidden` while hidden; links hidden below 1100.
- **Full-screen menu (built, `SiteMenu`, up to 1100 wide):** `bg-bg` overlay with a `bg-deep` panel revealed by a circle clip-path growing from the burger button (0.75s, closing 0.55s). Header row: logo, language pill, close. Links (home first) `clamp(38px,9vw,56px)` weight 300, rise from a mask with 70ms stagger; hover `acc`. Foot: `btn-acc` quote, `btn-line` phone and social `round`s from Stillingar. A `<dialog popover>` in the top layer: modal with JavaScript, a popover without. Traps focus, closes on Esc and on link click, locks scroll. It scrolls when it doesn't fit; low landscape screens put the foot in a row and, on a phone, the links in two columns.
- **Skip link:** first element, visually hidden until focused (built).
- **Footer (built, differs):** `bg-ink` `rounded-box`, `mt-s2`, `mx-g`, padding `in` (28px bottom). Top row: tagline (left, `clamp(26px,2.6vw,36px)`), three link columns (`footer-heading` + list, 10px gap; hover `acc`; contact items carry 16px icons). Then a large faded wordmark (`opacity .16`, 80% width, slides up as it enters; not built), a hairline (`white/14`) and the legal row: company line left, privacy/cookie/cookie-settings links right, 14px `white/60`. Below the box: centred "made by Norduo" line, 14px `muted` with logo (not built). Mobile: everything centred and stacked, contact column last, full width.
- **Mobile sticky bar (not built; repo has a single call button):** fixed, `left/right/bottom: 12px`, pill `ink/90` with 12px blur, 8px padding, two equal 52px buttons: `btn-line` (white, "Hringja") and `btn-acc` ("Fáðu tilboð"). Mobile only (≤760). Slides up (0.4s) after scrolling 400px; hidden while the quote section is on screen or the cookie bar is open. Add `pb` 96px under the footer's last line so it never covers content.

### Forms (not built on main at time of writing; spec from the prototype)

The quote form sits in `bg-bg` `rounded-card` `p-tp` (18px on mobile) with `gap 20` inside a `bg-deep` `rounded-box` contact box next to a heading, lead and phone/email block.

| Element                                | Spec                                                                                                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Label                                  | 14/500 above the field, `gap 6`. Required: red `*` (`#B3261E`, `aria-hidden`); a note explains the star                                                                               |
| Input / textarea                       | 52px (textarea 120px, vertical resize), 14px radius, 1px `#A9AFA9`, white, `0 14px` padding, 16/400                                                                                   |
| Focus                                  | outline off; border `ink` + `0 0 0 3px rgb(47 90 54 / .18)`                                                                                                                           |
| Invalid                                | border `#B3261E`, `aria-invalid`, error text 13px `#B3261E` below. Shown after submit; cleared on valid input; focus jumps to the first invalid field                                 |
| Row                                    | `repeat(auto-fit, minmax(200px,1fr))`, gap 16                                                                                                                                         |
| Option chips (type of job, checkboxes) | Pill, min 44px, 15/400, white, 1px `#A9AFA9`. Hover border `ink`. Checked: `ink` fill, white text. Real `<input>` visually hidden; focus-visible ring on the pill                     |
| Conditional fields                     | Fields below the job type swap per type; the new group fades in (8px rise, 0.35s)                                                                                                     |
| Photo drop zone                        | Dashed 1.5px `#7C837E`, 18px radius, white, icon + "Dragðu myndir hingað…" + `btn-line btn-sm` picker. Drag-over: `#EEF5E6` fill, `green` border. Up to 8 thumbnails, 64px, radius 10 |
| Submit                                 | `btn-dark` with arrow; then a 13px privacy note linking to the policy                                                                                                                 |
| Filter chips (projects)                | 44px pill, white, `#A9AFA9` border; `aria-pressed=true` is `ink` fill, white text                                                                                                     |

### Other overlays

- **Cookie bar (built, `CookieConsent.tsx`):** fixed bottom-left at `g`, max 480px (full width minus `g` on mobile), white, `rounded-card`, `p-tp`, shadow `0 20px 60px rgb(20 24 26 / .25)`. `h2` 22, text 15 `muted`, two 48px buttons, reject and accept, equally prominent (both `btn-dark`; the prototype outlines reject), a "Vafraköku stillingar" underlined text button opening the categories. The categories view replaces those with one "Vista" button. Switch (built smaller than the prototype) 44×26, track `#C9CEC8`, on = `green`, knob 20px white inside the track (left off, right on). Slides up and fades in (0.45s), back out in 0.3s before unmounting; no animation under `prefers-reduced-motion`. The necessary row has no switch: title and an "Alltaf virkar" pill (the cookies page says what the cookie is for). Appears 1.2s after load only if no choice is stored. Built differs: the choice is `berghald_samthykki` (12 months), two categories (necessary, locked on; statistics = Google Analytics), reopened from the footer link and the cookies-page button with the toggles showing (focus moves in, Esc closes, focus returns). Client-only, so SSR is the plain page. The mobile call bar slides away while it is open.
- **Toast:** fixed top-centre (`top: 20px`), `ink` pill, white 15px, slides down, auto-hides after 2.6s, `role=status`.
- **Gallery lightbox:** fixed, `rgb(10 12 13 / .96)`, top bar with count and close `icon-btn`, centred media (`object-fit: contain`, radius 12), 56px prev/next circles (hidden on mobile; swipe over 50px instead), caption, thumbnail strip (84×60, radius 10, current has `acc` border and full opacity, others 55%). Esc closes, arrows navigate, focus is trapped and restored.

## 6. Section patterns

Each page is a header box followed by sections; every section starts with an eyebrow + `.h2` (the `sechead` pattern: heading block left, an action `btn` or arrows right, wraps on narrow screens, `mb` `clamp(28px,4vw,48px)`).

- **Hero (home, built, differs):** `bg-panel` `rounded-box`, min height `min(860px, 100svh - 2g)`, so with the gutter above it the box fits the first screen and leaves a gutter below (phones in portrait size it by its content instead). Nav on top; text block (max 620px) pinned to the bottom: kicker (uppercase 15), `h1`, optional lead, a row "[short lead-in] [rotating-words pill]" (pill 48px, `white/60` border, 22px words rolling up every 2.5s; first word only under reduced motion). Foot: "scroll down" `round` with bobbing arrow, plus social `round`s (hidden on mobile). A WebGL scene is meant to play over the gradient (prototype `canvas`; a separate ticket). While scrolling one viewport height the box scales to 0.94, radius grows 36 → 60, text lifts 140px and fades.
- **Page header (built):** `PageHeader`: `bg-panel` box with the nav, then `pt-s2` row: eyebrow (`acc`), `h1` (max ~760px) left, `lead` (max 440px, `white/80`) right, bottom-aligned; the row has `py-s2`, so the space under the content equals the space between the nav and the content (the prototype's box padding `in` under it is gone). Thank-you (`fill`) and 404 follow the same rule: thank-you is as tall as the home hero (`min(860px, 100svh - 2g)`) with its content centred below the nav, at least `s2` above and below it (at least `cp` on screens wider than 760px and 521–930px high); 404 has `s2` under its text, or `in` under its photo. Detail pages add a back crumb ("Öll verkefni", 14px) above the eyebrow.
- **Intro (built):** centred eyebrow, big text where words light up from 16% opacity to `ink` as it scrolls, then a `btn-line`.
- **Services carousel (built):** section head with "see all" button and two `icon-btn` arrows (hidden on mobile where a full-width `btn-dark` follows the track); snap-x row of service cards that bleeds to the screen edge (negative `g` margin); drag to scroll with a mouse.
- **Crane / feature box (built):** `bg-ink` `rounded-box` `p-in`, text left (eyebrow `acc`, `.h2`, lead `white/78`, two-column check list as on the services page (`CheckList`, `acc` ticks), buttons `btn-acc` + `btn-line`), 4:3 `rounded-card` photo right that drifts slightly on scroll (photo is 115% tall). Single column below 1100. Light variant: white box, `green` eyebrow, `btn-dark`.
- **Recent projects (built):** project grid (see layout), "see all" `btn-line` in the head.
- **Steps (built):** four columns, 96px pale-green icon circles joined by a dashed rail. As the section scrolls, the rail fills `ink` and reached circles turn `ink` with an `acc` icon. Number (14/500 `green`) top. Mobile: one column, each step is a row (72px icon, title, number right, text below), no rail.
- **Reviews (built):** 3-up cards; mobile = horizontal snap row at 85% width. Missing reviews are placeholders, never invented.
- **Quote / contact box (not built):** `bg-deep` box with `id` for anchor links (`scroll-mt`); left: eyebrow, `.h2`, lead, "or call" label, phone number at display size, email at 18px; right: the form (section 5).
- **CTA box:** `bg-deep` `rounded-box` `p-in`, `mt-s`, flex row aligned to bottom: eyebrow + `.h2` + lead (max 640px) left; `btn-acc` quote + `btn-line` phone right. Repo version has heading + one button only (differs).
- **About: story/collage (built, differs):** two columns `1.1fr 1fr`, centre-aligned: collage (one tall photo spanning two rows + two stacked, gap 12, height `clamp(340px,36vw,520px)`, 420px on mobile, photos `rounded-card`) and text (eyebrow, `.h2`, lead, muted paragraph, `btn-line`).
- **About: values, team, equipment (built, differs):** 3 value cards. **Team:** see cards; section head has a short lead right. **Equipment/tools:** `bg-ink` box, `p-in`, head with lead, grid `auto-fill minmax(240px,1fr)` of tool cards.
- **Services page (built, close):** a row of anchor pills (40px, 14px) then alternating service rows (`svc`): white `rounded-card` `p-cp`, 1:1 columns, 4:3 photo `rounded-img` and text (season chip, `h2` 30-40, text `muted`, 2-column check list with green check icons, `btn-line btn-sm` "see projects" + primary button). Every other row mirrors. The crane row is dark. Mobile: one column, photo first.
- **Projects page (built, differs):** filter chips (44px), then 3-up `pc` grid (2-up ≤1100, 1-up ≤760); filtering hides cards in place and re-reveals the rest. Repo: filter links, `md` 2-up and `lg` 3-up, plain cards (no category label or photo-count chip, 4px lift, no shadow or photo zoom) and a spinner overlay while loading.
- **Project page (built, differs):** media grid `2fr 1fr` (one large + two small tiles, `rounded-card`, height `clamp(320px,42vw,600px)`; 1 or 2 photos reflow; a video tile gets a 64px `acc` play button; tiles open the lightbox; a white pill caption bottom-left), then body `1fr 340px` (eyebrow, `h2`, paragraphs 18px `muted` | sticky facts card), prev/next row under a `line` hairline (12px uppercase labels, titles, right-aligned next), then "more projects" 3-up. Repo, by the owner's choice: facts and text come first, the photos below them. The gallery (`.gallery`) is rows of tiles in each photo's own shape, at most 420px tall from 768px and one column on phones. Also in the repo: no lightbox; facts left and text right; prev/next are underlined links with no hairline or labels; no "more projects".
- **Thank-you (built, differs):** the green panel with nav and a centred block (min height `min(860px, 100svh - 2g)`; wider than 760px and 521–820px high, the circle is 80px, the gaps `cp` and the `h1` `clamp(40px,min(5.4vw,7svh),64px)` so it all fits; phones scroll): 112px `acc` circle with a drawn check and two expanding rings (repo: static circle and check), `h1` (`clamp(40px,5.4vw,80px)` / 1.05), `lead` (`white/85`, links underlined), a 3-column "what happens next" list under a `white/25` rule (small `acc` number, 500 title, 14px `white/75` text; stacks on mobile), then `btn-acc` + `btn-line`. Items fade in staggered (not built).
- **404 (built):** panel header with eyebrow, `h1`, lead and `btn-acc` + `btn-line`; below, a `rounded-card` photo (min height `clamp(280px,40vw,520px)`) with a white caption chip bottom-left (16px/500 title, 14px text, 16px radius).
- **Closed page (built, differs):** shown while the site is locked (`LockedPage.tsx`, its own inline CSS). Full-height `deep` page: logo, `acc` eyebrow with a dot (company name), large heading, lead, `acc` phone pill and outlined email pill, footer with the way into Vefstjórn. The backdrop is the faded hero poster, not the prototype's photo. It loads no `app.css`, so its spacing and radius are the prototype's values, not the tokens.
- **Policy pages (built):** panel header, then `260px` sticky contents list (links 15, `muted`, hover white pill) beside prose (max 760px). Cookie table: white, 16px radius, 15px, `#E5E8E1` header, `line` row rules, horizontal scroll under 560px. Stacks at 960 (repo) / 1100 (prototype), contents list becoming wrapped pills.

## 7. Depth and imagery

- Flat. Boxes and cards have no border and no shadow at rest. Shadows exist only on hovered cards, the cookie bar and the sticky pills' blur.
- Photos: always `object-fit: cover`, `loading="lazy"`, `decoding="async"`, explicit width/height (`Photo` component handles `srcSet`, blur-up `lqip` background and alt text). Hero/first-viewport image is the only eager one.
- Aspect ratios: 4:3 for cards, services, tools, features; 4:5 for people; project media keeps its own shape; collage and 404 photo are free-height.
- Crop with `object-position` per image when a face or subject is near an edge; never stretch.
- Alt text is real Icelandic description of the scene, written in Vefstjórn; decorative repeats (tool photos next to their name) use empty alt.
- Videos: poster image, `controls autoplay muted playsinline loop` only inside the lightbox.
- Icons: 24px viewBox line icons, stroke `currentColor`, 1.5-1.8; sizes 14-24 inline, 24-28 in circles. Use `Icon` and `BlockIcon`; do not add an icon font or a second set.

## 8. Motion

All motion respects `prefers-reduced-motion` (animations and transitions effectively off, content fully visible) and must leave the page readable without JavaScript.

- **Easing:** `cubic-bezier(.16, 1, .3, 1)` (ease-out) for reveals; `cubic-bezier(.76, 0, .24, 1)` for the menu; `.7, 0, .2, 1` for the rotating words.
- **Scroll reveal (built):** `data-reveal="up|left|right"` with optional `data-reveal-delay` (ms). Below-the-fold items start at `opacity 0` and `translateY(72px)` / `translateX(∓110px)`, then animate over ~1.1s once 10% inside the viewport. Stagger siblings by 100ms, capped at 3. Prototype timing: opacity 1s, transform 1.3s. Items already on screen are not animated.
- **Not built:** headline words rising out of a mask (`.split`, 1.15s, 60ms per word); photos opening from `clip-path: inset(16% 12%)` while settling from `scale(1.35)` (1.4s / 1.8s); crane, quote, CTA and tools boxes scaling `0.88 → 1` as they enter; services carousel sliding in 220px; footer wordmark rising; page fade-in (0.5s) on route change.
- **Scrolled hero, steps rail, intro word-light:** scroll-linked (see section 6).
- **Smooth scrolling:** Lenis (`lerp .085`, wheel `.95`), public site only; anchors offset by 88px for the sticky header. Pause it while the menu or lightbox is open.
- **Micro:** button lift 0.25s, card lift 0.35s, image zoom 0.8s, arrow nudge 0.25s, hover colour fade 0.4s (`fade-fill`; the prototype's is 0.2s, slower at the owner's request), scroll-down arrow bob 2.2s loop.

## 9. Responsive behaviour

- Layout collapses at **1100** then **760**; touch targets are at least 44px (buttons 44/48/52, chips 44).
- ≤1100: nav links fold into the menu; feature, story, quote, policy and project-body grids become single column; project grid and project list 2-up; steps 2-up without rail; footer columns in a 3-up row under the tagline. Values, reviews and service rows keep their columns until 760.
- ≤760: radii shrink (box 28, card 24); `tp` 22; hero fills `100svh - 8px`; hero socials, carousel arrows, nav quote button and "EN" text hide; carousel cards 80vw; all grids 1-up; reviews become a swipe row; steps become rows; quote form padding 18; footer stacks and centres; mobile sticky bar appears; cookie bar spans the width; lightbox arrows hide.
- Sideways overflow is a bug: long words wrap (`hyphens-auto`, `overflow-wrap`), wide tables scroll inside their wrapper, grid children that hold long text get `min-width: 0`.

## 10. Do and don't

Do

- Build a page as: header box → sections with eyebrow + `.h2` → CTA box → footer.
- Take every gap, padding and radius from the tokens; put one-off values in an `app.css` class.
- Use `acc` for the single most important action per dark surface, and for eyebrows and hover states on dark.
- Put photos in `rounded-card`, or `rounded-img` inside a padded card; keep 4:3 unless it is a person.
- Write all visible text as i18n keys (Icelandic first, English second); keep headings sentence-case, short, and concrete.
- Keep `lang` correct and `h1` hyphenation on; give each page one `h1` and a working skip link.
- Reveal content with `data-reveal`; keep it visible without JavaScript.

Don't

- Don't use `acc` as text on light backgrounds, a second accent colour, gradients other than `bg-panel`, or pure black (`ink` is the black).
- Don't add borders or shadows to resting cards, or lift cards that are not links.
- Don't hard-code hex, pixel spacing or off-token radii in `className`; lint fails.
- Don't use weights above 500 for headings, all-caps outside the small labels, or a second typeface.
- Don't add stock photos, emoji, decorative icons or invented testimonials, numbers or copy; show a placeholder.
- Don't put client photos, names, phone numbers, emails or other client data in this repo; they live in D1 and R2.
- Don't stack animations on the same element, or scroll-jack; no auto-playing carousels.

## Known differences

Prototype vs repo today. Prototype wins for the look unless noted; fix when touching the area.

| Area                              | Prototype                                                                                              | Repo                                                                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Breakpoints                       | 1100 / 760                                                                                             | Tailwind `lg` 1024, `md` 768; `app.css` has 1100, 960, 760; tokens at 767                                                                                         |
| Page background                   | `bg` `#F4F5F1`, table header `#EDEFEA`                                                                 | `#ECEEE8` and `#E5E8E1`, so white cards stand out more (owner's choice, intentional, keep)                                                                        |
| `.eyebrow`, `.lead`               | Default colour built in                                                                                | Colourless; add `text-green`/`text-acc`, `text-muted`                                                                                                             |
| `.btn`                            | Transparent border on all variants, colour transitions                                                 | Lift and arrow nudge; no border/transition on colour                                                                                                              |
| Focus ring                        | `ink`, radius 8, `acc` in dark boxes                                                                   | `currentColor`, no radius                                                                                                                                         |
| `h1`                              | No hyphenation                                                                                         | `hyphens-auto wrap-anywhere` (intentional, keep)                                                                                                                  |
| Logo                              | Wordmark image (26px)                                                                                  | Text "Berghald"                                                                                                                                                   |
| Menu                              | Mini sticky header + circle-reveal full-screen overlay                                                 | Overlay built; no mini header                                                                                                                                     |
| Mobile bar                        | Two-button pill bar, scroll-gated                                                                      | Single call button                                                                                                                                                |
| Footer                            | Wordmark, socials, "made by" line, 3 columns                                                           | Text, menu and contact columns, legal row                                                                                                                         |
| CTA box                           | Eyebrow, lead, quote + phone buttons                                                                   | Heading + one button                                                                                                                                              |
| Hero                              | Scroll shrinks to 0.94 over one viewport, radius 36 → 60, WebGL scene                                  | Shrinks over 800px, fixed radius, plain gradient                                                                                                                  |
| Reveal                            | 1s/1.3s; also split words, clip-path photos, box scale-in, carousel slide                              | One fade/slide at 1.1s                                                                                                                                            |
| Image zoom on hover               | 1.06 (service), 1.05 (project)                                                                         | 1.05 both                                                                                                                                                         |
| Collage gap                       | 12px                                                                                                   | `gap-grid` (16px)                                                                                                                                                 |
| Feature box list                  | Outlined pills                                                                                         | Two-column check list; the pills looked like buttons (intentional, keep)                                                                                          |
| About                             | Collage + story side by side, 4:5 team portraits, dark tools box                                       | Photos on top, 3-up 4:3 team and equipment cards                                                                                                                  |
| Value card                        | `h3` 22, 52px pale-green icon circle                                                                   | `h3` 20, no circle                                                                                                                                                |
| Services page                     | Secondary button `btn-line`, primary `btn-dark`/`btn-acc`, season chip token-like                      | `border border-current` and `bg-ink text-white` instead of the button classes; chip colours as arbitrary `bg-[#e6eff9]`; pill borders `neutral-400` not `#A9AFA9` |
| Projects page                     | Chips 44px; 3-up until 1100; `pc` cards with category and count chip                                   | Chips about 40px; 2-up from 768, 3-up from 1024; plain cards, 4px lift, no zoom                                                                                   |
| Project page                      | `2fr 1fr` media grid + lightbox, `1fr 340px` body with sticky facts, hairline prev/next, more projects | Text above the photos (intentional, keep); uncropped rows, no lightbox, `1fr 2fr` body, non-sticky facts, plain prev/next links                                   |
| Thank-you                         | Rings, drawn check, staggered "next" items                                                             | Static circle and check, no stagger                                                                                                                               |
| Form, cookie bar, toast, lightbox | Specified (section 5)                                                                                  | Not on main when this was written                                                                                                                                 |
| Missing tokens                    | Literal colours and small radii (section 2, 4)                                                         | No theme entries; add to `app.css` only when reused                                                                                                               |

## Agent quick reference

- Colours: `bg-bg`, `bg-card`, `bg-ink`, `bg-deep`, `bg-green`, `bg-acc`, `bg-panel`, `text-ink`, `text-muted`, `text-green`, `text-acc`, `border-line`.
- Spacing: `px-g`, `pt-g`, `p-in`, `px-in`, `mt-s`, `gap-s`, `mt-s2`, `gap-s2`, `p-cp`, `p-tp`, `gap-grid`.
- Radius: `rounded-box`, `rounded-card`, `rounded-img`, `rounded-full`.
- Classes in `app.css`: `btn btn-acc|btn-dark|btn-line btn-sm`, `icon-btn`, `round`, `link`, `eyebrow`, `h2`, `lead`, `sechead`, `car`, `scard`, `pc`, `pgrid`, `feature feature-dark`, `steps`, `revs`, `prose`, `legalgrid`.
- Components: `PageHeader`, `SiteNav`, `Footer`, `Photo`, `Icon`, `BlockIcon`, `Hero`, `RotatingWords`; reveal via `data-reveal` (`PageMotion`).
- Prompt starter: "Build `<section>` for Berghald following `sites/berghald/DESIGN.md`: use the tokens and classes in the quick reference, a green eyebrow plus `.h2` heading, white `rounded-card` cards on `bg-bg`, 4:3 photos, `data-reveal="up"`, and i18n keys for all text."
