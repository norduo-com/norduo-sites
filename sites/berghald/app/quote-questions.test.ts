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
    expect(questionsFor(undefined)).toEqual([])
    expect(questionsFor('nope')).toEqual([])
  })
})

describe('cleanAnswers', () => {
  it('keeps only the set’s questions, by key, and drops what does not fit', () => {
    expect(
      cleanAnswers('garden', {
        area: '40,5',
        state: 'lawn',
        timing: 'Á þessu tímabili', // a label, not an option key
        count: '3', // belongs to another set
        extra: 'x',
      }),
    ).toEqual({ area: '40,5', state: 'lawn' })
  })

  it('rejects non-numbers for a number question and long text', () => {
    expect(cleanAnswers('garden', { area: '<b>40</b>' })).toEqual({})
    expect(cleanAnswers('crane', { load: 'x'.repeat(201), weight: '900' })).toEqual({
      weight: '900',
    })
  })

  it('keeps nothing for the general set', () => {
    expect(cleanAnswers('general', { area: '4' })).toEqual({})
  })
})
