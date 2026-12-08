import { describe, expect, it } from 'vitest'

import { framingFor } from './hero-scene'

// Each preset belongs to one poster and one layout in app.css; these are the viewports that
// pick them there (see the media queries on the <picture> in HeroScene.tsx).
describe('framingFor mirrors the CSS breakpoints', () => {
  it('phone in portrait: sm', () => {
    expect(framingFor(390, 844)).toMatchObject({ zoom: 0.95, start: 1.5 })
    expect(framingFor(760, 760)).toMatchObject({ zoom: 0.95 }) // portrait includes square
  })
  it('phone on its side (short and wide): ls', () => {
    for (const [w, h] of [
      [667, 375],
      [844, 390],
      [932, 430],
      [1100, 520],
    ] as const) {
      expect(framingFor(w, h)).toMatchObject({ alignRight: 0.68, zoom: 1.4 })
    }
  })
  it('a landscape window under 760 px wide but taller than 520: md, like its poster', () => {
    expect(framingFor(700, 600)).toMatchObject({ zoom: 1, start: 1.4 })
  })
  it('tablets and small windows: md', () => {
    expect(framingFor(820, 1180)).toMatchObject({ zoom: 1, start: 1.4 })
    expect(framingFor(1100, 800)).toMatchObject({ zoom: 1, start: 1.4 })
  })
  it('desktop: lg, shifted right', () => {
    expect(framingFor(1440, 900)).toMatchObject({ shift: 0.14, zoom: 1, start: 1.75 })
    expect(framingFor(1101, 800)).toMatchObject({ shift: 0.14 })
  })
  it('without a height it never picks the landscape phone preset', () => {
    expect(framingFor(844)).toMatchObject({ zoom: 1, start: 1.4 })
  })
})
