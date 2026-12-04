import { zodResolver } from '@hookform/resolvers/zod'
import { enquirySchema, pagePath, TURNSTILE_ACTION } from '@norduo/cms'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useNavigate, useRouteLoaderData } from 'react-router'
import type { z } from 'zod'

import cms from '../../../cms.config'
import { questionsFor } from '../../quote-questions'
import type { loader } from '../../routes/layout'
import { QUOTE_ANCHOR, useShell } from '../../shell'

export interface QuoteFormBlock {
  type: 'quoteForm'
  eyebrow?: string | undefined
  heading?: string | undefined
  lead?: string | undefined
}

const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

interface TurnstileApi {
  render(
    el: HTMLElement,
    options: {
      sitekey: string
      action: string
      callback: (token: string) => void
      'expired-callback': () => void
      'error-callback': () => void
    },
  ): string
  reset(id: string): void
  remove(id: string): void
}
declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

/** Loads Turnstile's script once and resolves when `window.turnstile` is there. */
function loadTurnstile(): Promise<TurnstileApi> {
  return new Promise((resolve, reject) => {
    if (window.turnstile) {
      resolve(window.turnstile)
      return
    }
    let script = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SRC}"]`)
    if (!script) {
      script = document.createElement('script')
      script.src = TURNSTILE_SRC
      script.async = true
      document.head.appendChild(script)
    }
    script.addEventListener('load', () => {
      if (window.turnstile) resolve(window.turnstile)
      else reject(new Error('Turnstile missing'))
    })
    script.addEventListener('error', () => {
      reject(new Error('Turnstile failed to load'))
    })
  })
}

const input =
  'mt-2 h-12 w-full rounded-full border border-neutral-400 bg-white px-5 aria-invalid:border-red-600'

/**
 * The quote form (Tilboðsform): contact details, the service, that service's own questions
 * (`quote-questions.ts`) and a Turnstile check. It posts to `/api/cms/enquiries` and, once the
 * enquiry is saved, goes to the thank-you page. Without JavaScript there is no form to send.
 */
export function QuoteForm({ block }: { block: QuoteFormBlock }) {
  const { t } = useTranslation('site')
  const { locale } = useShell()
  const data = useRouteLoaderData<typeof loader>('routes/layout')?.quote
  const navigate = useNavigate()
  const ids = useId()

  const schema = useMemo(() => enquirySchema(cms.site.locales), [])
  type Values = z.input<typeof schema>
  const {
    register,
    handleSubmit,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      service: '',
      message: '',
      locale,
      answers: {},
      token: '',
    },
  })
  const [failure, setFailure] = useState<'failed' | 'verify' | null>(null)

  // ?job=<service> (the "Fáðu tilboð" links) picks the service. Query params never reach the
  // cached page, so it is read here in the browser.
  useEffect(() => {
    const job = new URLSearchParams(window.location.search).get('job')
    if (job && data?.services.some((s) => s.slug === job)) setValue('service', job)
  }, [data, setValue])

  const service = useWatch({ control, name: 'service' })
  const questionSet = data?.services.find((s) => s.slug === service)?.questions
  const questions = questionsFor(questionSet)

  const widget = useRef<HTMLDivElement>(null)
  const widgetId = useRef<string | null>(null)
  const siteKey = data?.siteKey
  useEffect(() => {
    // Local dev and e2e have no site key: the Worker skips the check there (and only there).
    if (!siteKey) {
      setValue('token', 'development')
      return
    }
    if (!widget.current) return
    const el = widget.current
    let cancelled = false
    void loadTurnstile()
      .then((turnstile) => {
        if (cancelled) return
        widgetId.current = turnstile.render(el, {
          sitekey: siteKey,
          action: TURNSTILE_ACTION,
          callback: (token) => {
            setValue('token', token)
          },
          'expired-callback': () => {
            setValue('token', '')
          },
          'error-callback': () => {
            setValue('token', '')
          },
        })
      })
      .catch(() => {
        setFailure('verify')
      })
    return () => {
      cancelled = true
      if (widgetId.current) window.turnstile?.remove(widgetId.current)
      widgetId.current = null
    }
  }, [siteKey, setValue])

  async function send(values: Values) {
    setFailure(null)
    // Only the chosen service's questions: answers to a service picked before are dropped.
    const answers = Object.fromEntries(
      questions.flatMap((q) => {
        const value = values.answers[q.key]
        return value ? [[q.key, value]] : []
      }),
    )
    try {
      const res = await fetch('/api/cms/enquiries', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...values, answers }),
      })
      if (res.ok) {
        await navigate(pagePath(cms, 'thankYou', locale) ?? '/')
        return
      }
      setFailure(res.status === 403 ? 'verify' : 'failed')
    } catch {
      setFailure('failed')
    }
    // A Turnstile token works once. Without a widget (local dev) the placeholder stays.
    if (widgetId.current) {
      setValue('token', '')
      window.turnstile?.reset(widgetId.current)
    }
  }

  const field = (
    name: 'name' | 'email' | 'phone',
    label: string,
    props: { type?: string; auto?: string },
  ) => {
    const id = `${ids}-${name}`
    const invalid = name in errors
    return (
      <div>
        <label htmlFor={id} className="text-sm">
          {label}
        </label>
        <input
          id={id}
          type={props.type ?? 'text'}
          autoComplete={props.auto}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-error` : undefined}
          className={input}
          {...register(name)}
        />
        {invalid && (
          <p id={`${id}-error`} className="mt-1 text-sm text-red-700">
            {t('quote.invalid')}
          </p>
        )}
      </div>
    )
  }

  return (
    <section
      id={QUOTE_ANCHOR}
      data-block="quoteForm"
      className="bg-white scroll-mt-24 rounded-box p-in"
    >
      {block.eyebrow && <p className="text-sm tracking-widest uppercase">{block.eyebrow}</p>}
      {block.heading && <h2 className="mt-4 text-3xl">{block.heading}</h2>}
      {block.lead && <p className="mt-4 max-w-prose">{block.lead}</p>}

      <form
        noValidate
        onSubmit={(e) => void handleSubmit(send)(e)}
        className="mt-6 max-w-2xl gap-4 flex flex-col"
      >
        <div className="gap-4 sm:grid-cols-2 grid">
          {field('name', t('quote.name'), { auto: 'name' })}
          {field('email', t('quote.email'), { type: 'email', auto: 'email' })}
          {field('phone', t('quote.phone'), { type: 'tel', auto: 'tel' })}
          <div>
            <label htmlFor={`${ids}-service`} className="text-sm">
              {t('quote.service')}
            </label>
            <select id={`${ids}-service`} className={input} {...register('service')}>
              <option value="">{t('quote.serviceNone')}</option>
              {data?.services.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {questions.length > 0 && (
          <fieldset className="gap-4 sm:grid-cols-2 grid" data-testid="questions">
            <legend className="sr-only">{t('quote.details')}</legend>
            {questions.map((q) => {
              const id = `${ids}-q-${q.key}`
              const label = t(`quote.questions.${q.key}.label`)
              return (
                <div key={`${questionSet ?? 'general'}-${q.key}`}>
                  <label htmlFor={id} className="text-sm">
                    {label}
                  </label>
                  {q.type === 'choice' ? (
                    <select id={id} className={input} {...register(`answers.${q.key}`)}>
                      <option value="">–</option>
                      {q.options.map((o) => (
                        <option key={o} value={o}>
                          {t(`quote.questions.${q.key}.options.${o}`)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={id}
                      type="text"
                      inputMode={q.type === 'number' ? 'decimal' : 'text'}
                      className={input}
                      {...register(`answers.${q.key}`)}
                    />
                  )}
                </div>
              )
            })}
          </fieldset>
        )}

        <div>
          <label htmlFor={`${ids}-message`} className="text-sm">
            {t('quote.message')}
          </label>
          <textarea
            id={`${ids}-message`}
            rows={5}
            aria-invalid={'message' in errors}
            className="mt-2 border-neutral-400 bg-white p-5 aria-invalid:border-red-600 w-full rounded-card border"
            {...register('message')}
          />
          {'message' in errors && <p className="mt-1 text-sm text-red-700">{t('quote.invalid')}</p>}
        </div>

        <div ref={widget} data-testid="turnstile" />
        {'token' in errors && <p className="text-sm text-red-700">{t('quote.verify')}</p>}
        {failure && (
          <p role="alert" className="text-sm text-red-700">
            {t(`quote.${failure}`)}
          </p>
        )}
        <p className="text-sm text-muted">{t('quote.privacy')}</p>
        <div>
          <button type="submit" disabled={isSubmitting} className="btn bg-ink text-white">
            {isSubmitting ? t('quote.sending') : t('quote.submit')}
          </button>
        </div>
      </form>
    </section>
  )
}
