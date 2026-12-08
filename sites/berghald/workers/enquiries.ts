import type { EnquiryForm, EnquiryHooks, EnquiryMail } from '@norduo/cms/server'
import { escapeHtml } from '@norduo/cms/server'
import { getSingleton, listPublished } from '@norduo/cms/server'

import { i18nFor } from '../app/i18n'
import { cleanAnswers, questionsFor } from '../app/quote-questions'
import cms from '../cms.config'

/*
 * Berghald's side of the quote form: which answers are valid, who is emailed and what the
 * email says. The record, Turnstile and sending are in @norduo/cms.
 */

type Env = Pick<globalThis.Env, 'DB'>

/** Published services, with the question set each one asks for. */
async function services(env: Env) {
  return listPublished(env.DB, cms, 'services', {
    fields: ['name', 'questions'],
    locale: cms.site.defaultLocale,
  })
}

/**
 * The service must be a published one (or none), and its question set decides which answers
 * are kept. The set is looked up here, never taken from the browser.
 */
async function check(form: EnquiryForm, env: Env) {
  if (!form.service) return { service: undefined, answers: cleanAnswers('general', form.answers) }
  const service = (await services(env)).find((s) => s.slug === form.service)
  if (!service) return null
  return { service: service.slug, answers: cleanAnswers(service.data.questions, form.answers) }
}

/** The addresses in Stillingar → "Senda fyrirspurnir á", each verified in Cloudflare. */
async function recipients(env: Env): Promise<string[]> {
  const settings = await getSingleton(env.DB, cms, 'settings', { fields: ['enquiriesTo'] })
  return (settings?.enquiriesTo ?? []).flatMap((r) => (r.email ? [r.email] : []))
}

/**
 * Icelandic whatever language the form was sent in (it says which). The service name is
 * looked up in Icelandic, and every answer is shown by its label, not its stored key.
 */
async function mail(row: Parameters<EnquiryHooks['mail']>[0], env: Env): Promise<EnquiryMail> {
  const t = i18nFor('is').getFixedT('is', 'cms')
  const site = i18nFor('is').getFixedT('is', 'site')
  const service = row.service
    ? (await services(env)).find((s) => s.slug === row.service)
    : undefined
  const job = service?.data.name ?? t('enquiryMail.noJob')
  const questions = questionsFor(service?.data.questions)

  const answers = questions.flatMap((q) => {
    const value = row.answers?.[q.key]
    if (!value) return []
    const shown = q.type === 'choice' ? site(`quote.questions.${q.key}.options.${value}`) : value
    return [[site(`quote.questions.${q.key}.label`), shown] as const]
  })
  const lines = [
    [t('enquiryMail.name'), row.name],
    [t('enquiryMail.email'), row.email],
    ...(row.phone ? [[t('enquiryMail.phone'), row.phone] as const] : []),
    [t('enquiryMail.service'), job],
  ] as const
  const language = t(`enquiryMail.locale_${row.locale === 'en' ? 'en' : 'is'}`)

  const text = [
    t('enquiryMail.heading'),
    language,
    '',
    ...lines.map(([k, v]) => `${k}: ${v}`),
    '',
    `${t('enquiryMail.message')}:`,
    row.message,
    ...(answers.length
      ? ['', `${t('enquiryMail.details')}:`, ...answers.map(([k, v]) => `${k}: ${v}`)]
      : []),
    '',
    t('enquiryMail.replyHint'),
  ].join('\n')

  const rows = (pairs: readonly (readonly [string, string])[]) =>
    pairs
      .map(
        ([k, v]) =>
          `<tr><td style="padding:2px 12px 2px 0;color:#555">${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`,
      )
      .join('')
  const html = [
    `<h2>${escapeHtml(t('enquiryMail.heading'))}</h2>`,
    `<p>${escapeHtml(language)}</p>`,
    `<table>${rows(lines)}</table>`,
    `<h3>${escapeHtml(t('enquiryMail.message'))}</h3>`,
    `<p style="white-space:pre-wrap">${escapeHtml(row.message)}</p>`,
    ...(answers.length
      ? [`<h3>${escapeHtml(t('enquiryMail.details'))}</h3>`, `<table>${rows(answers)}</table>`]
      : []),
    `<p style="color:#555">${escapeHtml(t('enquiryMail.replyHint'))}</p>`,
  ].join('')

  // A newline in a subject would let a visitor add headers.
  const subject = t('enquiryMail.subject', { job, name: row.name }).replaceAll(/[\r\n]+/g, ' ')
  return { subject, text, html }
}

export const enquiryHooks: EnquiryHooks = {
  check: (form, env) => check(form, env),
  recipients: (env) => recipients(env),
  mail: (row, env) => mail(row, env),
}
