import { zodResolver } from '@hookform/resolvers/zod'
import {
  ENQUIRY_API,
  enquirySchema,
  MAX_PHOTOS,
  pagePath,
  PHOTO_ACCEPT,
  PhotoError,
  type PreparedPhoto,
  preparePhoto,
  sendPhotos,
  TURNSTILE_ACTION,
} from '@norduo/cms'
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Trans, useTranslation } from 'react-i18next'
import { Link, useNavigate, useRouteLoaderData } from 'react-router'
import type { z } from 'zod'

import cms from '../../../cms.config'
import { ANSWER_MAX, questionsFor } from '../../quote-questions'
import type { loader } from '../../routes/layout'
import { QUOTE_ANCHOR, telHref, useShell } from '../../shell'
import { Icon } from '../Icon'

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
      /** `interaction-only` keeps the widget hidden unless the visitor has to do something. */
      appearance: 'interaction-only'
      /** `normal` is 300px wide; `compact` is 150px, for forms narrower than that. */
      size: 'normal' | 'compact'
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

/**
 * The quote form (Tilboðsform), as in the prototype: a green panel with the text and the
 * phone number on the left and the form in a light card on the right. The visitor picks the
 * kind of job (a chip per service), then answers that service's own questions
 * (`quote-questions.ts`). It posts to `/api/cms/enquiries` and, once the enquiry is saved,
 * goes to the thank-you page. Without JavaScript there is no form to send.
 */
export function QuoteForm({ block }: { block: QuoteFormBlock }) {
  const { t } = useTranslation('site')
  const { locale, settings } = useShell()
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
  const [failure, setFailure] = useState<'failed' | 'verify' | 'verifyLoad' | null>(null)
  const [photos, setPhotos] = useState<PreparedPhoto[]>([])
  const [photoProblem, setPhotoProblem] = useState<string | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [uploaded, setUploaded] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  // Small previews of the photos about to be sent (a HEIC the browser can't decode has none).
  const previews = useMemo(
    () =>
      photos.map((photo) => ({
        photo,
        url: photo.thumb ? URL.createObjectURL(photo.thumb) : null,
      })),
    [photos],
  )
  useEffect(
    () => () => {
      for (const { url } of previews) if (url) URL.revokeObjectURL(url)
    },
    [previews],
  )

  async function pick(files: FileList | null) {
    setPhotoProblem(null)
    // A drop while the last batch is still being prepared is ignored, like the disabled input.
    if (!files?.length || preparing) return
    setPreparing(true)
    const added: PreparedPhoto[] = []
    let problem: string | null = null
    for (const file of Array.from(files)) {
      if (photos.length + added.length >= MAX_PHOTOS) {
        problem = t('quote.photos.tooMany', { max: MAX_PHOTOS })
        break
      }
      try {
        added.push(await preparePhoto(file))
      } catch (error) {
        const code = error instanceof PhotoError ? error.code : 'failed'
        problem = t(`quote.photos.${code}`, { name: file.name })
      }
    }
    // The cap holds whatever `photos` was when this started.
    const room = MAX_PHOTOS - photos.length
    if (added.length > room) problem = t('quote.photos.tooMany', { max: MAX_PHOTOS })
    setPhotos((current) => [...current, ...added].slice(0, MAX_PHOTOS))
    setPhotoProblem(problem)
    setPreparing(false)
  }

  // Until React has hydrated, a submit would be a native one. The button stays disabled until
  // then, and the form has method="post", so the details never end up in the URL.
  const mounted = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  )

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
          appearance: 'interaction-only',
          // On a small phone the 300px widget would be cut off at the form's edge.
          size: el.clientWidth < 300 ? 'compact' : 'normal',
          callback: (token) => {
            // Validating clears a "verification failed" error shown before the token arrived.
            setValue('token', token, { shouldValidate: true })
          },
          'expired-callback': () => {
            setValue('token', '')
          },
          'error-callback': () => {
            setValue('token', '')
            setFailure('verifyLoad')
          },
        })
      })
      .catch(() => {
        setFailure('verifyLoad')
      })
    return () => {
      cancelled = true
      if (widgetId.current) window.turnstile?.remove(widgetId.current)
      widgetId.current = null
    }
  }, [siteKey, setValue])

  async function send(values: Values) {
    // Photos still being prepared would be left out of the enquiry.
    if (preparing) return
    setFailure(null)
    // Only the chosen service's questions: answers to a service picked before are dropped.
    const answers = Object.fromEntries(
      questions.flatMap((q) => {
        const value = values.answers[q.key]
        return value ? [[q.key, value]] : []
      }),
    )
    try {
      const res = await fetch(ENQUIRY_API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...values, answers, photos: photos.length }),
      })
      if (res.ok) {
        // The enquiry is saved. A photo that fails to go up never undoes that: the visitor
        // still lands on the thank-you page, and the email goes out with what arrived.
        const receipt = (await res.json().catch(() => null)) as {
          uploads?: string[]
          finish?: string
          id?: string
        } | null
        if (photos.length > 0 && receipt?.id && receipt.uploads?.length) {
          setUploaded(0)
          await sendPhotos(
            { id: receipt.id, uploads: receipt.uploads, finish: receipt.finish },
            photos,
            setUploaded,
          )
        }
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

  const star = (
    <span className="req" aria-hidden="true">
      {' *'}
    </span>
  )

  const field = (name: 'name' | 'email' | 'phone', props: { type?: string; auto: string }) => {
    const id = `${ids}-${name}`
    const invalid = name in errors
    return (
      <div className="fld">
        <label htmlFor={id}>
          {t(`quote.${name}`)}
          {star}
        </label>
        <input
          id={id}
          type={props.type ?? 'text'}
          autoComplete={props.auto}
          aria-required="true"
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-error` : undefined}
          className="inp"
          {...register(name)}
        />
        {invalid && (
          <span id={`${id}-error`} className="err">
            {t('quote.invalid')}
          </span>
        )}
      </div>
    )
  }

  const privacy = pagePath(cms, 'privacy', locale) ?? '/'
  const phone = settings?.phone
  const email = settings?.email
  const contactName = settings?.contactName

  return (
    <section id={QUOTE_ANCHOR} data-block="quoteForm" className="scroll-mt-24 contact">
      <div className="gap-4 flex flex-col">
        {block.eyebrow && <p className="eyebrow">{block.eyebrow}</p>}
        {block.heading && <h2 className="h2">{block.heading}</h2>}
        {block.lead && <p className="lead">{block.lead}</p>}
        {(phone ?? email) && (
          <div className="mt-3 gap-1.5 flex flex-col">
            <span className="text-sm text-white/70">
              {contactName ? t('quote.callName', { name: contactName }) : t('quote.call')}
            </span>
            {phone && (
              <a className="big" href={telHref(phone)}>
                {phone}
              </a>
            )}
            {email && (
              <a className="text-lg" href={`mailto:${email}`}>
                {email}
              </a>
            )}
          </div>
        )}
      </div>

      <form
        method="post"
        noValidate
        onSubmit={(e) => void handleSubmit(send)(e)}
        className="form-card"
      >
        <p className="note">
          <Trans t={t} i18nKey="quote.required" components={{ star: <span className="req" /> }} />
        </p>
        <div className="form-row">
          {field('name', { auto: 'name' })}
          {field('phone', { type: 'tel', auto: 'tel' })}
        </div>
        {field('email', { type: 'email', auto: 'email' })}

        <fieldset className="fld">
          <legend className="mb-2">{t('quote.service')}</legend>
          <div className="opts">
            {[
              ...(data?.services ?? []).map((s) => ({ value: s.slug, label: s.name })),
              { value: '', label: t('quote.serviceOther') },
            ].map((o) => (
              <label key={o.value} className="opt">
                <input type="radio" value={o.value} {...register('service')} />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>

        {questions.length > 0 && (
          <div className="form-row" data-testid="questions">
            {questions.map((q) => {
              const id = `${ids}-q-${q.key}`
              return (
                <div key={`${questionSet ?? 'general'}-${q.key}`} className="fld">
                  <label htmlFor={id}>{t(`quote.questions.${q.key}.label`)}</label>
                  {q.type === 'choice' ? (
                    <select id={id} className="inp" {...register(`answers.${q.key}`)}>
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
                      maxLength={ANSWER_MAX}
                      placeholder={t(`quote.questions.${q.key}.placeholder`, { defaultValue: '' })}
                      className="inp"
                      {...register(`answers.${q.key}`)}
                    />
                  )}
                </div>
              )
            })}
          </div>
        )}

        <div className="fld">
          <label htmlFor={`${ids}-message`}>
            {t('quote.message')}
            {star}
          </label>
          <textarea
            id={`${ids}-message`}
            aria-required="true"
            aria-invalid={'message' in errors}
            placeholder={t('quote.messagePlaceholder')}
            className="inp"
            {...register('message')}
          />
          {'message' in errors && <span className="err">{t('quote.invalid')}</span>}
        </div>

        <div className="fld">
          <label htmlFor={`${ids}-photos`}>{t('quote.photos.label')}</label>
          <div
            className={dragging ? 'drop over' : 'drop'}
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => {
              setDragging(false)
            }}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              void pick(e.dataTransfer.files)
            }}
          >
            <span>
              <Icon name="photo" size={26} />
              {t('quote.photos.drop')}
            </span>
            <input
              id={`${ids}-photos`}
              type="file"
              multiple
              accept={PHOTO_ACCEPT}
              disabled={preparing || photos.length >= MAX_PHOTOS}
              onChange={(e) => {
                void pick(e.target.files)
                e.target.value = ''
              }}
              className="sr-only"
            />
            <label
              htmlFor={`${ids}-photos`}
              className="btn btn-line btn-sm cursor-pointer"
              aria-hidden="true"
            >
              <Icon name="upload" />
              {t('quote.photos.choose')}
            </label>
            {photos.length > 0 && (
              <ul className="files" data-testid="photos">
                {previews.map(({ photo, url }, i) => (
                  <li key={`${photo.name}-${String(i)}`} title={photo.name}>
                    {url ? <img src={url} alt="" /> : <span>HEIC</span>}
                    <button
                      type="button"
                      aria-label={t('quote.photos.remove', { name: photo.name })}
                      onClick={() => {
                        setPhotos((current) => current.filter((_, j) => j !== i))
                      }}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {preparing && (
            <span className="note" role="status">
              {t('quote.photos.preparing')}
            </span>
          )}
          {photoProblem && (
            <span role="alert" className="err">
              {photoProblem}
            </span>
          )}
          <span className="note">{t('quote.photos.hint', { max: MAX_PHOTOS })}</span>
        </div>

        {siteKey && <div ref={widget} data-testid="turnstile" />}
        {'token' in errors && <p className="err">{t('quote.verifyLoad')}</p>}
        {failure && (
          <p role="alert" className="err">
            {t(`quote.${failure}`)}
          </p>
        )}
        <div>
          <button
            type="submit"
            disabled={!mounted || isSubmitting || preparing}
            className="btn btn-dark"
          >
            {uploaded !== null
              ? t('quote.photos.sending', { done: uploaded, total: photos.length })
              : isSubmitting
                ? t('quote.sending')
                : t('quote.submit')}
            {!isSubmitting && <Icon name="arrow" />}
          </button>
        </div>
        <p className="note">
          <Trans t={t} i18nKey="quote.privacy" components={{ a: <Link to={privacy} /> }} />
        </p>
      </form>
    </section>
  )
}
