# Design mock-ups

For any mock-up, prototype or email design made to get a decision. The files stay outside this repo, and their sample data is invented. The kit is `packages/mockup-kit`; run it from the repo root.

## Who decided what

- **An owner answer is quoted from the issue**, with its number: `Owner, #123: "…"`. An answer relayed any other way counts once it is on the issue.
- **Everything else is your reading**: `My reading: …`. That includes what you inferred from an answer. Put a rule that has no source on the issue as an open question before the design is approved.
- **Every state sets its label explicitly.** Never derive it from a question number, a group or a default.

## Build

```sh
git fetch origin main
pnpm mockup build <source.html> <out.html>
```

The output is one HTML file: the admin theme as it is on `origin/main`, the fonts, laptop, tablet and phone frames and a reduced-motion toggle. The source file holds one template per state:

```html
<title>Project editor</title>
<style>
  /* what the theme doesn't have yet */
</style>
<template data-state="delete" data-title="Delete dialog" data-label="My reading: a dialog">
  <div class="vs">…</div>
</template>
<script>
  /* runs in each state; document.documentElement.dataset.state says which */
</script>
```

Inside a double-quoted label, write the owner's quote marks as `&quot;`. Use the admin's classes (`.vs-*` and Tailwind). Images and fonts referenced by a relative path are inlined. `--ref` reads the theme from another commit and `--site` from another site.

## Check

```sh
pnpm mockup check <folder> --widths 390,1280
```

Run it on the folder of any mock-up or email design, built with the kit or not. It lists script errors first, then states that don't load, `undefined` or `NaN` text, overflow and clipped cards, text touching an inline tag, network requests and private strings (the list the pre-commit check reads, `NORDUO_PRIVATE_STRINGS`). Screenshots, with animations off, go to the folder it prints.

- Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`) load and are listed as a note; one that fails to load is a problem. Every other request is blocked and reported.
- A hand-built page with several states sets `window.mockupStates = ['a', 'b']` and shows state `a` at `#a`. Without the list only the opening view is checked, and a page that goes by the URL hash (`location.hash`, `hashchange`, `:target`) is then a problem. If the hash doesn't switch states there, set `window.mockupStates = []`.
- `--widths` sets the widths for pages without frames (default 1280). Screen mock-ups take `390,1280`; leave it off for fixed-width email pages.
- **Rounds:** each run prints what changed in every state's text since the saved round. After you report a round, run it with `--save-round`. That writes `round-text.json` beside the mock-ups; keep it with them.

## Review, then report

A clean check does not show a wrong label or two answers that contradict each other. Before the report:

1. Look at the screenshots, not the source.
2. Read the issue and its comments again. Every quote matches, everything else says `My reading`, and no two states contradict.
3. Every bullet of the issue has a state.
4. List the changed states from the check's text difference, not from memory.
