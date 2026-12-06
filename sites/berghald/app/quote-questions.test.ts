import { describe, expect, it } from 'vitest'

import { QUESTION_SETS } from './content'
import { resources } from './i18n'
import { cleanAnswers, QUESTIONS, questionsFor } from './quote-questions'

describe('question sets', () => {
  it('have a set for every choice a service can pick', () => {
    expect(Object.keys(QUESTIONS).sort()).toEqual([...QUESTION_SETS].sort())
  })

  it('have a label (and an option label) in both languages', () => {
    for (const lng of ['is', 'en'] as const) {
      const labels = resources[lng].site.quote.questions as Record<
        string,
        { label: string; options?: Record<string, string> }
      >
      for (const set of Object.values(QUESTIONS)) {
        for (const q of set) {
          expect(labels[q.key]?.label, `${lng} ${q.key}`).toBeTruthy()
          if (q.type === 'choice') {
            for (const o of q.options)
              expect(labels[q.key]?.options?.[o], `${lng} ${q.key}.${o}`).toBeTruthy()
          }
        }
      }
    }
  })

  it('fall back to the general set for an unknown or missing one', () => {
    expect(questionsFor(undefined)).toEqual(QUESTIONS.general)
    expect(questionsFor('nope')).toEqual(QUESTIONS.general)
  })
})

describe('cleanAnswers', () => {
  it('keeps only the set’s questions, by key, and drops what does not fit', () => {
    expect(
      cleanAnswers('garden', {
        location: 'Garðabær',
        area: '40,5',
        count: '3', // belongs to another set
        extra: 'x',
      }),
    ).toEqual({ location: 'Garðabær', area: '40,5' })
  })

  it('takes a choice by its option key, not its label', () => {
    expect(cleanAnswers('trees', { height: 'high', work: 'Fella' })).toEqual({ height: 'high' })
  })

  it('offers Annað (other) instead of a roof when clearing snow', () => {
    expect(cleanAnswers('snow', { place: 'other' })).toEqual({ place: 'other' })
    expect(cleanAnswers('snow', { place: 'roof' })).toEqual({})
  })

  it('keeps a number answer written the way a person writes it, instead of losing it', () => {
    expect(cleanAnswers('crane', { weight: '1.500 kg', load: 'x'.repeat(300) })).toEqual({
      weight: '1.500 kg',
      load: 'x'.repeat(300),
    })
    expect(cleanAnswers('garden', { area: 'ca. 40 fm' })).toEqual({ area: 'ca. 40 fm' })
  })

  it('keeps only the location for the general set', () => {
    expect(cleanAnswers('general', { area: '4', location: 'Kópavogur' })).toEqual({
      location: 'Kópavogur',
    })
  })
})
