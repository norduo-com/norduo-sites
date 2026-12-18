import { describe, expect, it } from 'vitest'

import { parseSource } from './source'

const state = (attrs: string, html = '<p>Hæ</p>') => `<template ${attrs}>${html}</template>`
const full = `data-state="a" data-title="A" data-label="My reading"`

describe('parseSource', () => {
  it('reads states, styles, script and title', () => {
    const source = parseSource(
      `<title>Gluggi</title><style>p{color:red}</style>
      <!-- <template data-state="old"> -->
      ${state(`data-state="a" data-title="A" data-label='Owner, #12: "já"'`)}
      <script>window.x = 1</script>`,
    )
    expect(source).toMatchObject({
      title: 'Gluggi',
      styles: 'p{color:red}',
      script: 'window.x = 1',
    })
    expect(source.states).toEqual([
      { id: 'a', title: 'A', label: 'Owner, #12: "já"', html: '<p>Hæ</p>' },
    ])
  })

  it.each([
    ['a missing label', state('data-state="a" data-title="A"'), /needs data-label/],
    ['a blank label', state('data-state="a" data-title="A" data-label=" "'), /needs data-label/],
    ['a repeated state', state(full) + state(full), /declared twice/],
    [
      'quotes that would cut a label short',
      state('data-state="a" data-title="A" data-label="Owner, #1: "já""'),
      /Broken quotes/,
    ],
    ['no states', '<p>Hæ</p>', /No <template data-state>/],
    ['markup outside a state', `<div></div>${state(full)}`, /Markup outside/],
    [
      'a stray quote in the script',
      `${state(full)}<script>const a = 'b''</script>`,
      /Invalid or unexpected token/,
    ],
  ])('refuses %s', (_name, source, message) => {
    expect(() => parseSource(source)).toThrow(message)
  })
})
