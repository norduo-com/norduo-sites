# Vefstjórn design

How the admin looks, and what a new screen should do to match. Written from the private prototype (a single-file HTML mock-up kept outside this repo): the prototype is normative for the look, this package for names.

## Who owns what

- **Shapes and layout** are the CMS's: `vs-` classes in `src/admin/theme.css`. A site imports `@norduo/cms/admin/theme.css` after Tailwind and `@norduo/ui/tokens.css`.
- **Colours** are the site's. Each `--color-vs-*` variable has a neutral default; the site overrides them under `html:has([data-vefstjorn])`. No brand colour goes in this package.
- **Logo, title, menu order and menu icons** come from `admin` in `cms.config.ts`.
- **The font** is the site's.

Prefix every new class with `vs-`: the stylesheet shares a page with the site's own (`.btn`, `.prose` and the like belong to the site).

## Colour roles

Use them as Tailwind colours (`text-vs-muted`, `bg-vs-bg`).

| Role                   | Used for                                                  |
| ---------------------- | --------------------------------------------------------- |
| `ink`                  | Text, the sidebar, the main button, a pressed pill        |
| `muted`                | Help texts, subtitles, table headings                     |
| `bg`                   | Behind the cards, the segmented control, shortcut rows    |
| `surface`              | Cards and inputs                                          |
| `subtle`               | A box inside a card, row hover, the rich text toolbar     |
| `chip`                 | Grey tags, hover on quiet buttons, a photo not yet loaded |
| `line`, `border`       | Hairlines; the outline of inputs and secondary buttons    |
| `accent`, `accent-ink` | The current menu item                                     |
| `on`                   | A switch that is on                                       |
| `ok`, `warn`, `info`   | Birt, Drög and notices; each has a `-bg` to sit on        |
| `danger`, `danger-bg`  | Deleting, errors                                          |

## Type, spacing and radius

- Text is weight 400. Screen title 32px/400, card title 19px/500, label 14px/500, help 13px `muted`.
- Spacing and radius are the shared tokens (`docs/spacing-system.md`): a card is `rounded-card` with `p-tp`; inputs, boxes, rows and photos are `rounded-img`; buttons, pills and menu items are fully round.
- `gap-grid` between cards, in a column or side by side.

## Hover and state

- Everything that can be pressed answers a pointer, fading over `--vs-fade` (none under reduced motion). Hover styles for pills and rows sit under `@media (hover: hover)`.
- Rows of every list and table tint to `bg` and their name steps 4px in.
- A chosen pill or segment is filled with `ink`.
- A tag (`vs-badge`) does nothing, so it looks like nothing to press: small, squared, no hover.

## Dates

Format them with `dates.ts` ("13. desember kl. 08:30") and pick them with `DateInput`. Never `Intl` or `<input type="date">`: many browsers have no Icelandic date data, and the native input follows the browser's own language.

## Screens

- A dark sidebar with an icon per item; the current one is filled with `accent`. At 900px and below a button in a top bar opens it over the whole screen: it drops from the top and the items follow one by one (no motion under reduced motion). The top bar is a box in the same gutter as the screen.
- Every screen starts with `PageHead`: the way back, the title, and the screen's one main action on the right.
- **Yfirlit**: a count card per collection, then the latest edits beside the shortcuts.
- **A collection**: a table in a card (`table` layout), or a list card beside the editor (`split`).
- **Editor**: the main column holds cards of fields; a gallery, group or repeater has its own, and each block is a card. Neighbouring photo fields, or neighbouring one-line inputs, share the width where it fits (`rows.ts`), in config order. The side column starts with Birting (Drög/Birt, yes/no fields, the address, Vista, Forskoða, Eyða), then relations and search engines. It is one column when the editor is narrower than 56rem.

## Components

| Class                                                      | Use                                                  |
| ---------------------------------------------------------- | ---------------------------------------------------- |
| `vs-card`                                                  | A section of a screen                                |
| `vs-btn`, `-sec`, `-danger`, `-danger-solid`, `-lg`, `-sm` | Buttons. One solid button per screen or card         |
| `vs-link`, `-danger`                                       | A quiet action: move, remove, cancel                 |
| `vs-input` (`inputClass`)                                  | Text fields, selects, textareas                      |
| `vs-label`, `vs-help`, `vs-error`                          | Around a field                                       |
| `vs-switchrow` + `vs-switch`                               | A yes/no field                                       |
| `vs-seg`                                                   | One of two or three (radios)                         |
| `vs-pill`                                                  | Any of several (checkboxes), language tabs           |
| `vs-badge`, `-ok`, `-warn`, `-info`                        | Tags                                                 |
| `vs-banner`, `-warn`                                       | A notice above a list                                |
| `vs-box`                                                   | One item of a repeater, a confirmation inside a card |
| `vs-panel` + `vs-table`                                    | A table                                              |
| `vs-menu` + `vs-item`                                      | A card of items to pick from                         |
| `vs-rows` + `vs-row`                                       | Rows divided by hairlines, inside a card             |
| `vs-photos` + `vs-photo`                                   | A grid of photos                                     |

- Radios and checkboxes stay real inputs, restyled, so keyboards and screen readers work as before.
- Icons are in `Icon.tsx` and are decoration: the control carries the name.
- Deleting asks first, in place.

## Known differences from the prototype

Deliberate; don't "fix" them on the way past.

- Corners are rounder: the shared tokens give cards 28px, inputs 18px and round buttons, where the prototype has 20px, 12px and 12px.
- Cards sit `gap-grid` (16px) apart and the screen is padded with `g` and `s`, a little off the prototype's own measures.
- The media filter is a select, not a row of pills.
- Tags are squared, not pills, and the chosen Drög/Birt segment is dark, so neither is mistaken for the other.
- The background is the site's own, not the prototype's lighter one.
- In one column, Vista comes before relations and search engines, as it does in the prototype.
- Anything the prototype shows that the CMS can't do yet is left out until the feature exists, rather than drawn without working.
