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
    { key: 'location', type: 'text' },
    { key: 'area', type: 'number' },
  ],
  trees: [
    { key: 'location', type: 'text' },
    { key: 'count', type: 'number' },
    { key: 'height', type: 'choice', options: ['low', 'medium', 'high'] },
    { key: 'work', type: 'choice', options: ['fell', 'trim', 'stump'] },
  ],
  snow: [
    { key: 'location', type: 'text' },
    { key: 'area', type: 'number' },
    { key: 'place', type: 'choice', options: ['driveway', 'lot', 'other'] },
    { key: 'frequency', type: 'choice', options: ['once', 'season'] },
  ],
  crane: [
    { key: 'load', type: 'text' },
    { key: 'weight', type: 'number' },
    { key: 'address', type: 'text' },
    { key: 'date', type: 'text' },
  ],
  general: [{ key: 'location', type: 'text' }],
}

export function questionsFor(set: string | undefined): readonly Question[] {
  return (set && set in QUESTIONS ? QUESTIONS[set as QuestionSet] : undefined) ?? QUESTIONS.general
}

/**
 * The answers a question set accepts: keys from the set only, by their key (a choice by its
 * option key, never its label). A number is free text too ("1.500 kg", "ca. 40" are fine; its
 * type only picks a numeric keypad), so a visitor's answer is never silently lost. Only an empty
 * answer, an unknown key or a choice that isn't an option is dropped; the form's inputs and the
 * shared schema already cap the length.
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
    out[q.key] = value
  }
  return out
}

/** The longest answer the form lets a visitor type (the shared schema allows 500). */
export const ANSWER_MAX = 500
