/*
 * The fonts and pictures of the documents, bundled as bytes. `.bin` is a data module to
 * Wrangler and to the Cloudflare Vite plugin alike. The fonts are Inter (SIL Open Font
 * License, `assets/LICENSE-Inter.txt`), cut down to Latin and the symbols the documents use.
 */

import alert from './assets/alert.bin'
import calendar from './assets/calendar.bin'
import card from './assets/card.bin'
import check from './assets/check.bin'
import clock from './assets/clock.bin'
import download from './assets/download.bin'
import eye from './assets/eye.bin'
import glowGreen from './assets/glow-green.bin'
import glowLime from './assets/glow-lime.bin'
import glowTeal from './assets/glow-teal.bin'
import inter400 from './assets/inter-400.bin'
import inter600 from './assets/inter-600.bin'
import inter700 from './assets/inter-700.bin'
import inter800 from './assets/inter-800.bin'
import lock from './assets/lock.bin'
import logo from './assets/logo.bin'

export const fonts = { regular: inter400, semibold: inter600, bold: inter700, heavy: inter800 }

/** PNG pictures. The logo is four times the 119 × 38 it is shown at. */
export const images = { logo, check, calendar, download, alert, clock, lock, eye, card }

/**
 * The invoice's soft colour glows: round RGBA PNGs, solid at the centre and clear at the edge.
 * Pictures, because pdf-lib draws no gradients and stacked faint shapes turn grey in viewers.
 */
export const glows = { lime: glowLime, teal: glowTeal, green: glowGreen }
