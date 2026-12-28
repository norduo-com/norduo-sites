# Norduo billing design

How Norduo's own surfaces look: the super admin (admin.norduo.com), the card page and terms page (pay.norduo.com), the billing emails and the invoice PDF. Written from the private prototype and email designs (both kept outside this repo).

- **Built so far:** the card page and the terms page ([#202](https://github.com/norduo-com/norduo-sites/issues/202), `src/pay`), the receipt email and the invoice PDF ([#204](https://github.com/norduo-com/norduo-sites/issues/204), `src/documents`), and the payment-failed and final-warning emails ([#206](https://github.com/norduo-com/norduo-sites/issues/206)), against a fake card provider, and the super admin's overview and client page, read only (`apps/super-admin`, [#210](https://github.com/norduo-com/norduo-sites/issues/210)). The super admin follows the states page the owner approved in [#221](https://github.com/norduo-com/norduo-sites/issues/221), which wins over the prototype; its tabs are Yfirlit, Reikningar, Velta og PMV, Skilmálar and Kerfið. The other emails are not built yet; the billing Worker in this folder also answers Vefstjórn's subscription screen ([#201](https://github.com/norduo-com/norduo-sites/issues/201)).
- **The prototype is normative for the look; the [billing PRD](https://github.com/norduo-com/norduo-sites/issues/194) is normative for behaviour.** Where they disagree, see [Known differences](#known-differences).
- The client's side of billing is Vefstjórn › Áskrift, specified in [`packages/cms/DESIGN.md`](../../packages/cms/DESIGN.md). It wears the site's colours, not these.
- The invite email is the exception below: it wears the site's brand.
- Public repo: no client names, amounts, photos or sample data here. `{client}`, `{site}`, `{amount}` and `{date}` are placeholders.

Before building a screen from a design page, read [Building from a design page](../../docs/agents/design-mockups.md#building-from-a-design-page).

## 1. Visual theme

- Fresh and open: a very pale green-white page, white cards with large radii and a soft wide shadow, deep teal text.
- A faint lime and teal glow in the top right of each page, behind the content.
- Big, tight, extra-bold headings. Dark teal panels carry the one number that matters.
- One line icon set, 24px viewBox, round caps, stroke 1.8–2.4.
- No dark mode.

## 2. Colour

Define these once as Tailwind theme colours and use them for all three web surfaces.

| Token       | Value     | Role                                                       |
| ----------- | --------- | ---------------------------------------------------------- |
| `ink`       | `#0F4A52` | Text, dark panels, the current tab, toasts, email footer   |
| `muted`     | `#4C7A80` | Secondary text, table headings                             |
| `lead`      | `#3E6C72` | The sentence under a page or email heading                 |
| `bg`        | `#F3FAF7` | Page, rows inside cards, grey-green boxes                  |
| `card`      | `#FFFFFF` | Cards, inputs                                              |
| `mint`      | `#DCF1EC` | Default tag, icon tiles                                    |
| `acc`       | `#1F8075` | Primary button, links, success, progress (hover `#186B62`) |
| `line`      | `#DCE9E6` | Hairlines, input borders, empty part of a bar              |
| `warn`      | `#8A4A0C` | Warning text, on `warn-bg` `#FBE7CF`                       |
| `danger`    | `#A1332A` | Errors and destructive actions; `#8E2A22` on `danger-bg`   |
| `danger-bg` | `#F6DAD6` | Failed and locked tags and boxes                           |
| `neutral`   | `#ECEFEE` | Tags for ended and paused                                  |
| `info`      | `#1F477F` | A change that is scheduled, on `#EEF3FB`                   |
| `on-dark`   | `#CFE6E2` | Secondary text on `ink`; fainter labels `#9CC4BE`          |

Decoration only: glows `rgb(188 220 73 / .28)` and `rgb(79 190 168 / .22)` on pages, `rgb(117 184 59 / .55)` inside dark panels; a second bar series `#7FC3A5`.

The final-warning email alone uses an orange `#B4600F` for its icon and label, on a `warn-bg` ring.

Text must reach 4.5:1. `muted` does on `card` and only just on `bg`, so don't set it on anything darker.

## 3. Typography

The emails and the invoice PDF are set in **Inter**: the approved pictures use it, and where they and their HTML differ the picture wins ([#222](https://github.com/norduo-com/norduo-sites/issues/222)). The web surfaces use **Bricolage Grotesque** (variable, weights 300–800), falling back to `ui-sans-serif, system-ui, sans-serif`. Self-host it with `@fontsource`: the card page loads nothing from a font CDN. Icelandic letters must render in it. Base `line-height: 1.45` (card page 1.5, terms 1.6), antialiased.

| Role                     | Size / weight / tracking                             |
| ------------------------ | ---------------------------------------------------- |
| Page heading             | `clamp(40px, 5vw, 64px)` / 800 / -2px, line 0.95     |
| Client heading           | `clamp(34px, 4vw, 52px)` / 800 / -1.5px              |
| Card page heading        | 34 (28 at ≤480px) / 800 / -1px                       |
| Card heading; subheading | 24 / 800 / -0.6px; 17 / 700                          |
| Turnover number; KPI     | 44 / 800; 36 / 800                                   |
| Body, table cell         | 15 (terms 16)                                        |
| Sub text                 | 14, `muted`                                          |
| Table heading            | 12 / 700 / uppercase / `0.1em`                       |
| Tag                      | 13 / 600                                             |
| Field label              | 14 / 600                                             |
| Input                    | 15; 16 on the card page, so phones don't zoom        |
| Payment reference        | monospace 13, `muted`                                |
| Email heading; lead      | 44 / 800 / -1.6px, line 1; 18                        |
| Email eyebrow            | 13 / 700 / uppercase / `0.14em`, in the email's tone |

Amounts are written `1.234 DKK`, with two decimals on emails' summary rows and the invoice. Dates are Icelandic (`1. janúar 2027`, short `1. jan. 2027`), formatted without `Intl`, as Vefstjórn's `dates.ts` does.

## 4. Spacing, radius, layout

Use the shared tokens ([`docs/spacing-system.md`](../../docs/spacing-system.md), `packages/ui/src/tokens.css`), not the prototype's pixel values:

| Token          | Here                                                    |
| -------------- | ------------------------------------------------------- |
| `g`            | Page gutter and the header                              |
| `wrap`         | The super admin's width                                 |
| `tp`           | Card padding                                            |
| `cp`           | A box or row inside a card                              |
| `grid`         | Gap between cards and KPI cards                         |
| `rounded-box`  | The card page's box, the dark sign-off panel on the PDF |
| `rounded-card` | Cards, dialogs, the email shell                         |
| `rounded-img`  | Inputs, rows, boxes and panels inside cards             |
| `rounded-full` | Buttons, tags, chips, tabs, bars                        |

Card shadow: `0 10px 30px rgb(15 74 82 / .06)`; the card page's box and dialogs `0 24px 60px rgb(15 74 82 / .12)`.

- **Super admin**: header (logo and "Stjórnborð", main tabs centred, who is signed in), then one column. Detail views split into a main column (from 560px) and a side column (from 360px) that wraps under it.
- **Card page**: header, one centred box at most 520px wide, a small footer.
- **Terms page**: header, one column at most 820px.
- **Email**: one card at most 600px wide on `bg`.

## 5. Components

### Buttons and links

| Kind      | Spec                                                                 |
| --------- | -------------------------------------------------------------------- |
| Primary   | `acc` fill, white, 46px, 15 / 600, pill. Hover: darker and lifts 1px |
| Secondary | white, `ink`, 1.5px `line` border                                    |
| Danger    | white, `danger` text, pale red border                                |
| Small     | 38px, 14px                                                           |
| Large     | 54px, full width: the card page's one action. Email buttons are 50px |
| Link      | `acc` underlined text, 14 / 700: row actions                         |
| Remove    | 36px round button with a cross, `danger`                             |

One primary button per card.

### Fields

Label above, 6px gap. Inputs 46px (card page 48px), white, 1.5px `line` border. Selects draw their own chevron. A segmented control sits in a `bg` track, the chosen segment white with a small shadow. Quick-amount chips are 36px outlined pills. The consent checkbox is 20px with an `acc` border and a white tick when checked.

An error is one `danger` sentence by the form (`role="alert"`), and focus moves to the field it is about.

### Status tags

26px pills. A client has one status; the first that applies wins:

| Status        | Tone      | Meaning                             |
| ------------- | --------- | ----------------------------------- |
| Lokaður       | `danger`  | The site is closed                  |
| Áskrift lokið | `neutral` | Cancelled and past its end date     |
| Segir upp     | `warn`    | Cancelled, still in the paid period |
| Mistókst n/3  | `danger`  | A payment is failing                |
| Vantar kort   | `warn`    | No card on file                     |
| Pásuð         | `neutral` | No payments are taken               |
| Virk          | `mint`    | All well                            |

### Data

- **KPI card**: big number, label, one line of explanation. One may be a link (lifts 2px) with a progress bar.
- **Table**: in a card, uppercase headings, `line` rules, amounts right-aligned. A clickable row has a real link in its name cell and tints to `#F7FCFA`. It scrolls sideways inside the card when it must.
- **Tabs**: the main tabs are pills in a white pill, current one `ink`. A client's subtabs are underlined in `acc`, each with a count where useful.
- **Summary bar**: a `bg` strip with the count, the sum and the export buttons.
- **Progress bar**: 8px (18px on turnover, with two series, a legend and a mark at 80%). The label says the number too.
- **Log**: rows of date (92px, `muted`) and event, hairlines between.
- **Item row**: a `bg` row with title, detail and a remove button.
- **Card chip**: brand and last four over its role and expiry. The main card has an `acc` border; "none" is dashed.

### Panels

- **Next payment**: `ink` panel with a glow: a small uppercase label, one line per part, a hairline, the total at 30px.
- **Issue tile**: `warn-bg` or `danger-bg`, title and one sentence.
- **Cancellation box**: `warn-bg`: when it was registered, when it ends, the reason, and the client's own words quoted in a white inset.
- **Note**: a small `bg` box with a lock or info icon.
- **Dialog**: a dimmed backdrop, a 480px box near the top: title, one paragraph saying exactly what will happen (who, how much, when), "Hætta við" and the action. Escape and the backdrop close it; focus returns.
- **Toast**: an `ink` pill, top right, about 2.5s, `role="status"`.

## 6. States

| State    | How it looks                                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------- |
| Focus    | 2px `ink` ring, offset 2px. Inputs: `acc` border and the ring, never the border alone                                  |
| Hover    | Buttons lift 1px; rows and tabs tint                                                                                   |
| Current  | Main tab `ink` fill; subtab `acc` underline; row `bg`                                                                  |
| Disabled | Half opacity, `not-allowed`; no lift                                                                                   |
| Busy     | The button is disabled, with a spinner and what it is doing                                                            |
| Loading  | A spinner where the content will be, named for screen readers ("Hleður…"); no visible words (owner, 26 Dec 2026, #221) |
| Empty    | One `muted` sentence in the card or the table body                                                                     |
| Error    | A `role="alert"` sentence; a whole page that can't be shown keeps its header and says why                              |
| Success  | A toast in the super admin; a full success box on the card page                                                        |
| Confirm  | A dialog before anything that moves money, closes a site or removes a person                                           |

## 7. Screens

### Super admin

Sign-in is Cloudflare Access; the app draws no login screen.

- **Yfirlit**: heading and a sentence; four KPI cards (monthly recurring revenue, active subscriptions, subscription income this year, turnover against the yearly limit). The second shows a `danger` pill "n need attention" that opens a list of client, problem and "Opna →". Then the client table (client and site, frequency, per month, users, status) with "new client" in its head.
- **Client**: way back; name, status tag and a line of facts; issue tiles; subtabs:
  - **Áskrift**: main column: cards and recorded consents, the cancellation box, price (input, what each frequency then costs, the notice to the client), discount (percent or amount, number of payments or open-ended, the invoice text), credit (quick amounts, amount, reason, optional email, or refund instead). Side column: next payment, the collection timeline while failing, and actions (charge now, close or open the site, pause, cancel or undo).
  - **Notendur**: table of users (name and email, role, invited or active, resend and remove); beside it the invite form (email, name, role with a sentence saying what it may do). The last administrator can't be removed or demoted.
  - **Reikningar**: table (number, date, period, amount, reference, PDF) and "all PDFs (ZIP)".
  - **Saga**: the client's log, newest first.
- **Reikningar**: year and client filters, summary bar with CSV and ZIP, the table with the client linked.
- **Velta**: the year's turnover with its bar against the limit, then "other invoices" (table, add and edit form beside it, delete with a dialog). The tag turns `warn` at 60% and `danger` at 80%.
- **New client**: a dialog: company, site, kennitala, the administrator's email, monthly price.

### Card page

Reached only by a signed link from Áskrift.

1. Header: logo and a "secure payment page" pill with the host.
2. Heading (add a card, or register one), then who it is for: an initial, the client, the site and frequency.
3. What happens now: an `ink` panel with the amount owed, or a `mint` panel saying nothing is charged and when the next payment is.
4. The provider's card field in a bordered box (it is Revolut's widget: style what it allows to match the inputs).
5. "Make this the main card" when one exists, ticked when money is owed.
6. The consent, unticked, with a link to the terms.
7. One large button: save the card, or save and pay the amount. Busy while the provider answers.
8. A quiet "cancel and go back" link.

Success replaces the box: a check in a ringed circle, the heading, the masked card, what was paid, and a button back to Vefstjórn, which it also does by itself after a moment. A refused or expired link shows the same box with a `danger` message and the way back.

Footer: the seller's legal line, the terms and the contact address.

The card page is made on the server (`src/pay`), with one script (`client.ts`) for the card field and the save. The card field is the provider's: `src/gateway.ts` is the one interface, and `src/fake-gateway.ts` stands in until the Revolut sandbox is connected (#226). Every page carries a striped bar saying nothing is real while the provider isn't live.

States built: link refused (made up, expired, used, expired while the form was open), card field loading and failing to load, consent missing, the provider's own field errors, busy, the bank's window (3-D Secure) cancelled or done, declined (a general sentence, plus "not enough funds" or "card expired" only when the provider says exactly that), saved but payment failed, no answer after 30 seconds, connection lost, a payment already with the bank, first card, backup card, money owed paid at once, and a closed site with money owed (saved, nothing taken). The result page names the card and what was taken, and goes back to Áskrift by itself after 6 seconds, except when the payment failed or is pending.

### Terms page

Header with the logo and a way back. A large heading, a line with the version, the date it applies from and the seller, a lead sentence, a contents card (numbered, two columns), then one card per section with its number in `acc` before the heading. Worked dates sit in a two-column `bg` box. The footer repeats the version. It prints cleanly: no glow or shadows, cards outlined. Every version stays readable at its own address.

The text itself is written and versioned apart from this document.

## 8. Emails and invoice PDF

### Shell

Top to bottom, in one white card:

1. Header: logo over the glows; a 60px round icon with a white and tinted ring; the eyebrow; the heading (it may greet by first name); the lead with the key facts in bold `ink`.
2. Body: the blocks below, then small `muted` text.
3. Footer: an `ink` panel with a short sign-off, how to get help, and the address line.

Blocks: **summary rows** (label left, value right, hairlines, in a `bg` box), **callout** (icon tile, bold line, explanation; outlined, or filled `danger-bg`), **numbered steps** (28px `ink` circles), **action** (primary pill button, then a link or a short note).

### Each email

| Email                         | Sender       | Tone     | Blocks                                       |
| ----------------------------- | ------------ | -------- | -------------------------------------------- |
| Receipt, PDF attached         | `kvittun@`   | `acc`    | summary rows, action, next payment callout   |
| Payment failed (try n of 3)   | `greidslur@` | `danger` | closing-date callout (filled), steps, action |
| Final warning                 | `greidslur@` | orange   | what visitors see, steps, action             |
| Paid, site open               | see below    | `acc`    | summary rows, next payment callout, action   |
| Before a 6 or 12 month charge | `greidslur@` | `acc`    | summary rows, "change something?", action    |
| Card expiring                 | `greidslur@` | `acc`    | the card callout, action                     |

An email not listed here follows the reminder before a charge. The subject says what happened and to which site, with the amount or date when there is one.

### Invite

In the site's brand, from the site's side: a band in the site's colour with its logo, a greeting by name, a sentence, one button, how long the link lasts (7 days, with the date), the link written out in a box, and a short footnote. No password is mentioned.

### Building them

- Tables and inline CSS; no flex, grid, classes or SVG. Logos and icons are PNGs with `alt` text, sent inside the email (`cid:`), so nothing has to be hosted.
- Glows, gradients, shadows and round corners are extras: the email must read without them (Outlook draws none or few).
- The web font usually won't load; check the layout in the system fallback.
- One fluid column: the card's side padding drops from 40px to 20px on a phone, and the button may go full width.
- Send a plain-text part too.
- The "from, to, subject" box in the mock-ups is not part of the email.
- To compare with the approved design, `pnpm --filter @norduo/billing render <folder outside the repository>` draws every email (HTML and PNG, desktop and phone width) and the PDF (PNG, by pdf.js in Chromium) from invented data. Add a new email to `scripts/examples.ts`.

### Invoice PDF

A4, drawn with pdf-lib, labels in Icelandic and English. Embed the font, with the Icelandic glyphs.

1. Logo left; on the right: invoice number, issue date, service period, payment reference.
2. "Invoice" eyebrow and the total very large; a "paid" mark with the date and card.
3. Seller and customer in two `bg` boxes.
4. Lines: description (with a second line in English), quantity, unit price, amount. Each discount and credit is its own line.
5. A tax note box beside the totals.
6. Three boxes: payment method, next payment, the provider's reference.
7. An `ink` panel at the foot: thanks, how to change card or cancel, contact.

A credit note takes the next number in the same series and names the invoice it reverses.

## 9. Depth and motion

- Shadows and the glows are the only depth. Dialogs sit on a 35% `ink` backdrop.
- Motion is short: boxes and dialogs scale in from 0.97, toasts slide down, buttons lift. All of it is off under `prefers-reduced-motion`.

## 10. Responsive behaviour

| Surface     | Narrow screens                                                                                                                          |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Super admin | ≤ 760px: main tabs take their own row and scroll; the signed-in name hides. KPI cards and columns wrap; tables scroll inside their card |
| Card page   | ≤ 480px: less box padding, smaller heading, the host in the header pill hides                                                           |
| Terms       | ≤ 620px: the contents list is one column                                                                                                |
| Email       | One column at every width                                                                                                               |

The card page is used on phones as much as anywhere: check it at 360px. Controls there are at least 44px tall.

## 11. Do and don't

Do

- Say what an action will do, with the amount and date, before doing it.
- Take spacing and radius from the shared tokens, colours from the table above.
- Give every status a word, never just a colour.
- Keep user-facing text in locale files, in Icelandic.

Don't

- Don't use these colours in Vefstjórn: it wears the site's.
- Don't ask for or show a full card number outside the provider's widget.
- Don't add a password, login or reset screen.
- Don't put a client's name, price or address in fixtures, snapshots or this repo.

## Known differences

Card page, built from the approved states ([#221](https://github.com/norduo-com/norduo-sites/issues/221), 26 Dec 2026):

| Design                                                                 | Build                                                                                                                                                                   |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Checking the link" skeleton (K1)                                      | Not drawn: the server checks the link before it sends the page, so there is no such moment                                                                              |
| The client's site address in the heading line and the consent sentence | The client's name: billing doesn't know the site's address                                                                                                              |
| Logo, and the seller's legal line in the footer                        | The word "Norduo", and no legal line, until the real ones are given                                                                                                     |
| Bricolage Grotesque                                                    | The system font, until the font is self-hosted with the page's other assets                                                                                             |
| "Kvittun kemur í tölvupósti" on the paid pages                         | Left out: receipts are sent by the daily charge ([#204](https://github.com/norduo-com/norduo-sites/issues/204))                                                         |
| "Greitt – vefurinn er opinn" and "opnast innan nokkurra mínútna"       | Not built: a closed site is not charged here; reopening it with a payment is [#207](https://github.com/norduo-com/norduo-sites/issues/207)                              |
| "Reyna annað kort" after "saved but payment failed"                    | Only the way back: the link is used up by the save, and a new one comes from Áskrift                                                                                    |
| Closed by Norduo, opened without payment, reactivation                 | Not built: billing has no manual lock or "opened without payment" yet (super admin, [#213](https://github.com/norduo-com/norduo-sites/issues/213)), and no reactivation |
| Receipt wording on Áskrift's "Greiðsla tókst."                         | "Greiðsla tókst." alone, for the same reason                                                                                                                            |

Receipt and invoice PDF, built from the approved designs ([#204](https://github.com/norduo-com/norduo-sites/issues/204)):

| Design                                              | Build                                                                                                                                     |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| The third box on the PDF is a transaction number    | "Tilvísun", the provider's order id: the only reference the PRD keeps. A long one takes two lines                                         |
| "Sækja reikning" downloads the invoice              | Opens Vefstjórn › Áskrift, where downloads arrive with [#209](https://github.com/norduo-com/norduo-sites/issues/209). The PDF is attached |
| The client's site is named, with links to Vefstjórn | Only when billing knows the site's address (`clients.domain`, which nothing sets yet): otherwise no site name and no links                |
| "Next payment" is always there                      | Left out while the client is paused, cancelled or without a card                                                                          |
| Blurred glows on the PDF                            | The same gradients without the blur                                                                                                       |

Failed payments, built from the approved designs ([#206](https://github.com/norduo-com/norduo-sites/issues/206)):

| Design                                         | Build                                                                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Emails name the site and greet by first name   | Without `clients.domain`: "vefurinn" and no button. Without a contact name: no greeting by name                                             |
| A card declined the payment                    | With no card on file: "Greiðslan tókst ekki" and that no card is registered                                                                 |
| "Reynum aftur" with two dates                  | After the second try one date; after the third, that the automatic tries are over                                                           |
| Final warning: two days left                   | Sent late, it counts what is left ("1 dag"); none goes on the day of the lock or after                                                      |
| Final warning: visitors see the client's name  | "fyrirtækisins": billing can't inflect a name                                                                                               |
| Final warning: reopening costs both months     | A 6 or 12 month period: the unpaid period. Left out when the subscription is cancelled                                                      |
| Yfirlit banner and "Greiða og opna" on Áskrift | Not built: the banner is not in the ticket, and reopening is [#207](https://github.com/norduo-com/norduo-sites/issues/207)                  |
| (no state drawn) a retry that got no answer    | A general line under the button, and the screen loads again                                                                                 |
| Not drawn                                      | A total of 0 says nothing was charged. The footer's company lines come from the `SELLER` setting; the VAT note and tagline are the design's |

Prototype and PRD:

The PRD or the public tickets win over the prototype.

| Prototype                                                           | Build                                                                          |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Own login (Google or email code) and log-out                        | Cloudflare Access                                                              |
| Invites "choose a password"; password reset links                   | No passwords and no reset                                                      |
| A new price applies at once; the notice can be unticked             | At least 30 days' notice, so it is scheduled and shown as pending              |
| Attention list warns of an expiring card 60 days ahead              | The email goes 30 days ahead; use one number                                   |
| Demo bars, "sample" tags and links between prototype files          | Not part of the product                                                        |
| Radii and padding of its own                                        | Shared tokens                                                                  |
| Fonts from Google                                                   | Self-hosted                                                                    |
| Emails laid out with flex and SVG icons                             | Table layout and PNGs                                                          |
| `acc` text on `mint` and `muted` on `neutral` tags                  | Under 4.5:1 at tag size; darken the text                                       |
| "Paid, site open": the mock-up and its notes name different senders | It carries an invoice, so the PRD points to `kvittun@`; settle before building |
