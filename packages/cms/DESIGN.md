# Vefstjórn design

How the admin looks, and what a new screen should do to match. Written from the private prototype (a single-file HTML mock-up kept outside this repo) and reconciled with `packages/cms/src/admin`.

- **The prototype is normative for the look, this package for names, and the [billing PRD](https://github.com/norduo-com/norduo-sites/issues/194) for how the subscription behaves.**
- **built** = in `src/admin`; **not built** = specified here only. Unless marked otherwise, what is described here is built.
- Generic: no site's wording, colours or content. Icelandic words are UI examples only.

## Visual theme

- A dark sidebar beside a light screen of white cards. One column of cards, or a main column and a narrow side column.
- Calm and flat: hairlines and background tints separate things. Cards have no border and no shadow at rest.
- Weight 400 text, large light headings, round buttons, soft corners.
- No dark mode.

## Who owns what

- **Shapes and layout** are the CMS's: `vs-` classes in `src/admin/theme.css`. A site imports `@norduo/cms/admin/theme.css` after Tailwind and `@norduo/ui/tokens.css`.
- **Colours** are the site's. Each `--color-vs-*` variable has a neutral default; the site overrides them under `html:has([data-vefstjorn])`. No brand colour goes in this package.
- **Logo, title, menu order and menu icons** come from `admin` in `cms.config.ts`.
- **The font** is the site's.

Prefix every new class with `vs-`: the stylesheet shares a page with the site's own (`.btn`, `.prose` and the like belong to the site).

## Colour roles

Use them as Tailwind colours (`text-vs-muted`, `bg-vs-bg`). Never a hex value in a screen, nor a palette colour (`bg-neutral-100`, `bg-white`): `pnpm lint` rejects a shade after `bg-`, `text-` or `border-`, and `bg-white`.

| Role                   | Default               | Used for                                                  |
| ---------------------- | --------------------- | --------------------------------------------------------- |
| `ink`                  | neutral-900           | Text, the sidebar, the main button, a pressed pill        |
| `muted`                | neutral-600           | Help texts, subtitles, table headings                     |
| `bg`                   | neutral-100           | Behind the cards, the segmented control, shortcut rows    |
| `surface`              | white                 | Cards and inputs                                          |
| `subtle`               | neutral-50            | A box inside a card, row hover, the rich text toolbar     |
| `chip`                 | neutral-200           | Grey tags, hover on quiet buttons, a photo not yet loaded |
| `line`, `border`       | neutral-200/300       | Hairlines; the outline of inputs and secondary buttons    |
| `accent`, `accent-ink` | neutral               | The current menu item                                     |
| `on`                   | green-700             | A switch that is on                                       |
| `ok`, `warn`, `info`   | green/orange/blue 900 | Birt, Drög and notices; each has a `-bg` (100) to sit on  |
| `danger`, `danger-bg`  | red-700/100           | Deleting, errors                                          |

The subscription screen's filled panels are variables of their own, because a site may give them a gradient: they are backgrounds, not colours, so there is no `bg-vs-*` for them. Set them beside the colours.

| Variable              | Default  | Behind                                |
| --------------------- | -------- | ------------------------------------- |
| `--vs-feature`        | `ink`    | The next payment and the card picture |
| `--vs-feature-ink`    | white    | The text on `--vs-feature`            |
| `--vs-feature-danger` | `danger` | A failed or locked payment (on white) |

State never rests on colour alone: a tag says its state in words, and an error has a text message.

## Type, spacing and radius

Text is weight 400, `line-height: 1.45`, in the site's font.

| Role                            | Size / weight                        |
| ------------------------------- | ------------------------------------ |
| Screen title (`h1`)             | 32 / 400, `-0.01em`, line 1.15       |
| Card title (`h2`)               | 19 / 500                             |
| `h3`                            | 15 / 500                             |
| Screen subtitle (`vs-sub`)      | 15, `muted`                          |
| Label (`vs-label`)              | 14 / 500                             |
| Help, error                     | 13, `muted` / `danger`               |
| Inputs, buttons                 | 15 (buttons 500; `-lg` 16, `-sm` 14) |
| Table heading                   | 12 / 500, uppercase, `0.08em`        |
| Table cell; row heading         | 14; 15 / 500                         |
| Tag                             | 12 / 500                             |
| Overview count                  | 36 / 300                             |
| Sidebar item; in the phone menu | 15; 26 / 300                         |
| Sidebar kicker                  | 12 / 500, uppercase, `0.14em`        |

Spacing and radius are the shared tokens ([`docs/spacing-system.md`](../../docs/spacing-system.md)):

| Token          | In the admin                                        |
| -------------- | --------------------------------------------------- |
| `g`            | Padding around the screen (with `s` at the bottom)  |
| `tp`           | A card's padding; the table's outer columns         |
| `cp`           | A box inside a card; table outer columns on a phone |
| `grid`         | Gap between cards, in a column or side by side      |
| `rounded-card` | Cards, table panels, menus                          |
| `rounded-img`  | Inputs, boxes, rows, photos, banners                |
| `rounded-full` | Buttons, pills, menu items, segmented control       |

The sidebar is 264px wide. A tag has a 6px radius.

## Hover and state

- Everything that can be pressed answers a pointer, fading over `--vs-fade` (none under reduced motion). Hover styles for pills and rows sit under `@media (hover: hover)`.
- Rows of every list and table tint to `bg` and their name steps 4px in.
- A chosen pill or segment is filled with `ink`.
- A tag (`vs-badge`) does nothing, so it looks like nothing to press: small, squared, no hover.

| State       | How it looks                                                                                |
| ----------- | ------------------------------------------------------------------------------------------- |
| Focus       | 2px `ink` ring, offset 2px (`accent` on the sidebar). Inputs: `ink` border and soft glow    |
| Current     | Menu: `accent` fill. List item: `chip` fill, weight 600                                     |
| Disabled    | Half opacity (links 0.4), `not-allowed` or default cursor                                   |
| Invalid     | `aria-invalid` gives a `danger` border; `vs-error` under the field                          |
| Loading     | `Loading`: a ring spinner in a `role="status"` box that keeps the content's room            |
| Empty       | One sentence in `muted` where the list would be, saying what is missing                     |
| Busy        | The button is disabled and says what it is doing. A save button shows a spinner instead     |
| Saved       | In the save button (`SaveButton`): `on` fill and "Vistað" with a check, then "Vista" again  |
| Save failed | A `role="status"` line by the button, `danger`. "Vistað" is read out from the same line     |
| Load failed | A `role="alert"` sentence that says to try again                                            |
| Confirm     | A `vs-box` in `danger-bg` or `warn-bg` in place, with the confirm and cancel buttons        |
| Deleting    | Eyða (a red outline `DeleteButton`) asks in a dialog, then runs: spinner, red sweep, "Eytt" |

Under forced colours (Windows contrast themes) the real checkboxes and radios show again and the current item gets a `Highlight` border.

## Dates

Format them with `dates.ts` ("13. desember kl. 08:30") and pick them with `DateInput`. Never `Intl` or `<input type="date">`: many browsers have no Icelandic date data, and the native input follows the browser's own language.

A `monthYearRange()` field is two pickers, "Frá" and "Til" (`MonthYearRangeInput`): a button showing "maí 2025" that opens a panel that floats over the page, as wide as its picker, with a soft shadow (the card behind it keeps its height; opening it scrolls it into view). It has a year with `left`/`right` icon arrows centred in round buttons, the twelve months as pills, "Hreinsa". Keys: arrows, Home/End, Page up/down for the year, Enter picks, Esc closes. An end before the start shows `errors.range` and can't be saved.

## Screens

**built**

- A dark sidebar with an icon per item; the current one is filled with `accent`. Below it, at 900px and narrower, see [Responsive behaviour](#responsive-behaviour).
- Every screen starts with `PageHead`: the way back, the title, and the screen's one main action on the right.
- **Yfirlit**: a banner while the site is locked, a count card per collection, then the latest edits beside the shortcuts.
- **A collection**: a table in a card (`table` layout), or a list card beside the editor (`split`).
- **Editor**: the main column holds cards of fields; a gallery, group or repeater has its own, and each block is a card. Neighbouring photo fields, or neighbouring one-line inputs, share the width where it fits (`rows.ts`), in config order. The side column starts with **Birting**: the status (Drög/Birt, where the collection has drafts), then Forskoða (a draft that has a preview), Vista and Eyða, always in that order. The heading has "Óvistaðar breytingar" beside it from the first edit to the next save; its room is always kept. A page or settings screen has Vista only. Under Birting come **Stillingar** (the yes/no fields and the address, when there are any), then relations and search engines. The English tab has the same card with Vista only.
- **Birting's place**: in two columns it is the top of the side column, 340px wide, and scrolls away with the page (not sticky). In one column it is above the fields, at most 340px wide and the full width on a phone. It is one element: `EditorColumns` puts it first with `order`, so the keyboard reaches it after the fields in one column.
- **Translation**: language pills over the editor; only texts can be edited. A text says when it is waiting for translation or its translation failed, and otherwise carries no tag: nothing asks for a translation to be checked. The line about machine translation shows on the default language's tab only and keeps its room on the others. Another language's form has its columns and Birting from the start, so nothing moves when the texts arrive.
- **Myndasafn**: upload as the main action, a filter and search, then a grid. Each photo or video has its description field, where it is used and Eyða.

## Components

| Class                                                      | Use                                                   |
| ---------------------------------------------------------- | ----------------------------------------------------- |
| `vs-head`, `vs-crumb`, `vs-sub`                            | The top of a screen                                   |
| `vs-card`                                                  | A section of a screen                                 |
| `vs-btn`, `-sec`, `-danger`, `-danger-solid`, `-lg`, `-sm` | Buttons. One solid button per screen or card          |
| `vs-link`, `-danger`                                       | A quiet action: move, remove, cancel                  |
| `vs-input` (`inputClass`)                                  | Text fields, selects, textareas                       |
| `vs-input-sm` (with `vs-input`)                            | Small textarea for a short note; grows with its text  |
| `vs-label`, `vs-help`, `vs-error`                          | Around a field                                        |
| `vs-fieldgrid`                                             | Fields side by side where there is room               |
| `vs-search`                                                | A search field with its icon                          |
| `vs-switchrow` + `vs-switch`                               | A yes/no field                                        |
| `vs-seg`                                                   | One of two or three (radios)                          |
| `vs-pill`                                                  | Any of several (checkboxes), language tabs            |
| `vs-rte`, `vs-tool`                                        | The rich text editor                                  |
| `vs-badge`, `-ok`, `-warn`, `-info`, `-danger`             | Tags                                                  |
| `vs-banner`, `-warn`, `-danger`                            | A notice above a screen's content                     |
| `vs-box`                                                   | One item of a repeater, a confirmation inside a card  |
| `vs-panel` + `vs-table`                                    | A table                                               |
| `vs-menu` + `vs-item`                                      | A card of items to pick from                          |
| `vs-rows` + `vs-row`                                       | Rows divided by hairlines, inside a card              |
| `vs-photos` + `vs-photo`                                   | A grid of photos (4:3)                                |
| `vs-stats` + `vs-stat`, `vs-shortcut`                      | The overview's counts and shortcuts                   |
| `vs-loading` (`Loading`), `-card`, `-fill`, `-field`       | A spinner while data loads, sized to what replaces it |

- Buttons are 44px tall (`-lg` 52, `-sm` 36) and lift 1px on hover.
- Every button that saves a form is a `SaveButton`, and never adds a "saved" line of its own: a successful save must move nothing. It says "Vistað" for three seconds (`SAVED_MS`), or until an edit, and is then "Vista" again. Its form says "Vistað" in a `role="status"` element that is `sr-only` unless it holds an error.
- A panel, menu or picker floats over the page: it never changes the height of the card behind it, and is scrolled fully into view when it opens. A site's e2e spec checks the height with `openKeepingHeight` (`e2e/admin.ts`).
- Inputs are at least 46px tall.
- Radios and checkboxes stay real inputs, restyled, so keyboards and screen readers work as before.
- Icons are in `Icon.tsx` and are decoration: the control carries the name.
- Deleting a document asks first, in a dialog (`DeleteDialog`, `vs-dialog`): the question, what goes with it and what stays, "Hætta við" focused, then the confirm button. The question and that button name the kind of item ("Eyða þessu verkefni?", "Já, eyða verkefni"), from `collections.<c>.deleteTitle` and `.deleteConfirm` in the site's `cms` labels. Escape or a click outside cancels. Eyða then runs the save button's animation in red (`DeleteButton`) and the screen moves on when "Eytt" has shown; the form is inert meanwhile. Other deletes (a photo) ask in place.
- Loading always uses `Loading`, never bare text. `card` stands in for a screen's main card (24rem), `fill` for a list inside a box (12rem), `field` for one input (46px, the least a many-choice list will take), so the content that arrives moves little. The spinner turns only when motion is not reduced; under reduced motion it stands still and "Hleður…" shows beside it (otherwise it is read out only).

## Áskrift

The subscription screen, in `src/admin/subscription`. Generic, turned on per site (`subscription: true`), with its data from billing. **Built** ([#201](https://github.com/norduo-com/norduo-sites/issues/201), [#202](https://github.com/norduo-com/norduo-sites/issues/202), [#206](https://github.com/norduo-com/norduo-sites/issues/206)): the next payment, what happens next, the payment frequency, discounts and credits, history and cards, "Bæta við korti", trying a failed payment again and the menu dot, in the site's colours (its classes are under Áskrift in `theme.css`). **Not built:** the rest of what acts (managing cards, changing frequency, reopening a locked site, cancelling, PDFs) and the overview banners. Norduo's card page, terms and emails are in [`apps/billing/DESIGN.md`](../../apps/billing/DESIGN.md).

Order: `PageHead` ("Áskrift" and one sentence), the next-payment panel, "what happens next" while a payment is failing, then a main column (frequency, discounts and credits, history) and a 340px side column (cards, cancel).

### Next payment panel

Full width, `rounded-card`, `p-tp`. Left: a small uppercase label, a large line (`clamp(26px, 3vw, 38px)` / 300) and one explaining sentence. Right: the amount (`clamp(30px, 3.4vw, 44px)` / 300) and the card as a pill, or one button. With discounts, credits or two periods to pay, the right side is a breakdown box instead: a line each, a hairline, then the total.

The first state that fits wins:

| State     | Panel                 | Large line                | Right side            |
| --------- | --------------------- | ------------------------- | --------------------- |
| With bank | `info`                | The amount owed           | Nothing               |
| Locked    | `feature-danger`      | Closed since a date       | What to pay to reopen |
| Ended     | dashed outline, plain | The site is closed        | Start again           |
| Cancelled | dashed outline, plain | Ends on a date            | Undo the cancellation |
| Failed    | `feature-danger`      | The date that failed      | Amount and card       |
| No card   | dashed outline, plain | No payment scheduled      | Add a card            |
| Active    | `feature`             | The next date, days to go | Amount and card       |

An approximate amount in another currency may sit under the total, marked as approximate. It is for reference only.

### What happens next

A card with a vertical timeline, shown while failed or locked (not while the bank has the payment): three tries, the final warning, then the closing of the site. Each step has a 32px round mark joined by a 2px line, a title and a date with what happened; a failed try the client was emailed about says so.

- Failed try: `danger-bg` mark with a cross.
- Next try: `ink` mark with its number.
- Not yet: `chip` mark.
- The closing step has a lock icon on `ink`, filled `danger` once it has happened.

The card's subtitle says how to fix it: add a card, or top up the current one and try again.

### Payment frequency

A card with the subscription's status tag in its head and three choices side by side (monthly, 6 months, 12 months): name, price per month (34 / 300), what is charged each time, what is saved, and a discount tag on the longer ones.

- **Current**: 2px `on` border, tinted with `ok-bg`, tagged "Núverandi".
- **Pending**: tagged `info` with the date it starts; an `info` box below names it and can undo it.
- **Others**: "Velja þessa leið →" at the foot. On hover only that choice lifts and grows slightly (not under reduced motion).
- Choosing one confirms in place, saying the date and amount. Nothing is prorated.

### Discounts and credits

Only shown when there are any. One row each: a 42px icon tile, title and explanation, the amount on the right with a tag under it (active, on the next payment, used, ended, refunded).

### History

A table: invoice number, date, period, amount, Revolut reference, status (`ok` paid, `danger` failed) and "PDF" on paid rows. The card's head has "Sækja allar (ZIP)", busy while the file is built. Empty before the first charge.

### Cards

- The main card as a picture: `aspect-ratio: 1.586`, at most 340px, `feature` background: a "main card" pill, the brand, `•••• ` and the last four digits, the holder and expiry.
- With no card, the same shape as a dashed outline saying so.
- Other cards as rows: icon, brand and last four, expiry, "make main" link, remove button (confirms in place; the last card can't be removed while the subscription is active).
- While a payment is owed and a card is on file, a large solid button "Reyna greiðslu aftur": busy with a spinner, disabled while the bank has the payment. A refusal is said under it in `danger`; a payment that goes through, in a `role="status"` banner above the panel. A locked site gets "pay the amount and reopen" instead (not built).
- "Bæta við korti" with an external-link icon opens Norduo's card page, in the same tab (the page comes back by itself). It is the solid button when there is no card, secondary otherwise; while the link is made it is busy, with a spinner and "Opna kortasíðu…". Back on Áskrift, a `role="status"` banner above the panel says what happened (`?card=` on the address, read once and taken out): the card saved as main or backup, the payment made, or that money is still owed. It never says a receipt is coming or that the site is open: sending receipts and opening the site are not built yet.
- Then the consent on record (when, which terms version, a link to the terms) and a note that the card number goes straight to the payment provider.

### Cancelling

A quiet card at the foot of the side column with a `-danger` button. It confirms in place: the end date, what happens to the site and content, an optional reason (a select; "Annað" opens a text field), then keep the subscription or cancel it (`-danger-solid`). Once cancelled, the card says when it ends.

### Outside the screen

- **Overview banners**: no card or ended (`-warn`), failed or locked (`-danger`), each with a title, a sentence and a button to Áskrift.
- **Menu**: a red dot with "!" on the Áskrift item while a payment needs attention, and a small one on the phone menu button. The item's accessible name says it needs attention. No dot while the bank has the payment, and none for editors.

### Who may act

Administrators (Stjórnandi) manage cards, frequency and cancelling. Editors (Ritstjóri) can't.

## Responsive behaviour

| Width                       | What changes                                                                                                                             |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Editor narrower than 56rem  | The editor is one column (a container query, not the window), with Birting first, at most 340px wide                                     |
| Editor narrower than 36rem  | Birting is as wide as the cards of fields                                                                                                |
| ≤ 900px                     | The sidebar becomes a top bar (a box in the screen's gutter) and a full-screen menu that drops from the top; the items follow one by one |
| ≤ 900px, landscape, ≤ 520px | The menu's items are in two columns                                                                                                      |
| ≤ 767px                     | `tp` is 22px and `rounded-card` 24px (the shared tokens)                                                                                 |
| ≤ 600px                     | Table cells and headings are tighter                                                                                                     |

- While the menu is open the page behind is inert and doesn't scroll, and Escape closes it. No motion under reduced motion.
- A wide table scrolls inside its panel; the page never scrolls sideways. Long words wrap.
- Touch targets are at least 44px where they are the main action.
- Áskrift: the side column drops under the main one, the frequency choices stack below about 200px each, and the next-payment panel stacks with its amounts left-aligned.

## Do and don't

- Do start a screen with `PageHead` and give it one solid button.
- Do use `vs-` roles for colour and the shared tokens for spacing and radius.
- Do put every string in the `vefstjorn` or `cms` namespace.
- Don't name a site, its fields or its colours in this package.
- Don't add a control that does nothing yet.
- Don't give resting cards borders or shadows, or make a tag look pressable.

## Known differences from the prototype

Deliberate; don't "fix" them on the way past.

- Corners are rounder: the shared tokens give cards 28px, inputs 18px and round buttons, where the prototype has 20px, 12px and 12px.
- Cards sit `gap-grid` (16px) apart and the screen is padded with `g` and `s`, a little off the prototype's own measures.
- The media filter is a select, not a row of pills.
- Tags are squared, not pills, and the chosen Drög/Birt segment is dark, so neither is mistaken for the other.
- The background is the site's own, not the prototype's lighter one.
- In one column, Vista comes before relations and search engines, as it does in the prototype.
- No login screen, password, "forgot password", user block or log-out: sign-in is Cloudflare Access.
- No dialogs or toasts: confirming and saying "saved" happen in place. The prototype's subscription dialogs become in-place confirmations. The one dialog is the question before a document is deleted (the owner's choice, #230).
- The prototype's history lists neither number nor reference; the PRD has both, so the screen does too.
- The prototype's receipt preview dialog is left out: the row downloads the PDF.
- The prototype's state switcher on Áskrift is a demo tool, not part of the screen.
- Anything else the prototype shows that the CMS can't do yet is left out until the feature exists, rather than drawn without working.
