import type { QUESTION_SETS } from './content'

/*
 * What each question set asks on the quote form (GLOSSARY: Question set). Shared by the form
 * and the server's check of the answers. Labels are in `locales/<lng>/site.json` under
 * `quote.questions.<key>` (and `.options.<option>` for a choice).
 */

export type QuestionSet = (typeof QUESTION_SETS)[number]

export type Question =
  | { key: string; type: 'number' | 'text' }
  | { key: string; type: 'choice'; options: readonly string[] }

export const QUESTIONS: Record<QuestionSet, readonly Question[]> = {
  garden: [
    { key: 'area', type: 'number' },
    { key: 'state', type: 'choice', options: ['bare', 'lawn', 'paving', 'other'] },
    { key: 'timing', type: 'choice', options: ['asap', 'season', 'flexible'] },
  ],
  trees: [
    { key: 'count', type: 'number' },
    { key: 'height', type: 'choice', options: ['low', 'medium', 'high'] },
    { key: 'work', type: 'choice', options: ['fell', 'trim', 'stump'] },
  ],
  snow: [
    { key: 'area', type: 'number' },
    { key: 'place', type: 'choice', options: ['driveway', 'lot', 'roof'] },
    { key: 'frequency', type: 'choice', options: ['once', 'season'] },
  ],
  crane: [
    { key: 'load', type: 'text' },
    { key: 'weight', type: 'number' },
    { key: 'address', type: 'text' },
    { key: 'date', type: 'text' },
  ],
  general: [],
}

export function questionsFor(set: string | undefined): readonly Question[] {
  return (set && set in QUESTIONS ? QUESTIONS[set as QuestionSet] : undefined) ?? QUESTIONS.general
}

/**
 * The answers a question set accepts: keys from the set only, by their key (a choice by its
 * option key, never its label). A number is digits with an optional decimal; anything that
 * doesn't fit, or is empty, is dropped.
 */
export function cleanAnswers(
  set: string | undefined,
  answers: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const q of questionsFor(set)) {
    const value = (answers[q.key] ?? '').trim()
    if (!value) continue
    if (q.type === 'choice' && !q.options.includes(value)) continue
    if (q.type === 'number' && !/^\d{1,7}([.,]\d{1,2})?$/.test(value)) continue
    if (q.type === 'text' && value.length > 200) continue
    out[q.key] = value
  }
  return out
}
