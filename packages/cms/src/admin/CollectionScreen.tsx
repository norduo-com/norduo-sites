import { type MouseEvent, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { badgesOf, type CollectionConfig, type ListedDoc, NEW_ITEM } from '../define'
import { collectionLabelKey, noteKey } from '../labels'
import type { AdminDocument } from '../server'
import type { AdminApi } from './api'
import { formatDay } from './dates'
import type { EditorDoc, SavedDoc } from './Editor'
import { Icon } from './Icon'
import { Loading } from './Loading'
import { Badges, ListMessages, Note, StatusTag } from './Notices'
import { PageHead } from './PageHead'
import { LocalizedEditor } from './TranslationEditor'

const NEW = Symbol('new')

interface Props {
  api: AdminApi
  name: string
  collection: CollectionConfig
  /** Vefstjórn's base path, e.g. "/vefstjorn". */
  base: string
  /** The path after the collection's own, e.g. a slug on a table layout's edit page. */
  sub: string
  /** Moves to another admin address in place, without a page load (see Vefstjorn's `replace`). */
  replace: (href: string) => void
}

/** A collection's screen, in the layout its config asks for. */
export function CollectionScreen(props: Props) {
  if (props.collection.layout !== 'table') return <SplitScreen {...props} />
  return props.sub ? <ItemScreen {...props} /> : <TableScreen {...props} />
}

/** The collection's items, with what its hooks make of them. */
function useCollection(api: AdminApi, name: string, collection: CollectionConfig) {
  const { t } = useTranslation(['vefstjorn', 'cms'])
  const [items, setItems] = useState<AdminDocument[] | null>(null)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    let live = true
    api.list(name).then(
      (list) => {
        if (live) setItems(list)
      },
      () => {
        if (live) setLoadError(true)
      },
    )
    return () => {
      live = false
    }
  }, [api, name])

  const warnings = useMemo(
    () => (items && collection.warnings ? collection.warnings(items.map(listed)) : []),
    [items, collection],
  )
  // The notice is read once per visit; a season doesn't turn while a list is open.
  const [notice] = useState(() => collection.list?.notice?.(new Date()) ?? null)

  const titleOf = (doc: { data: Record<string, unknown> }) => {
    const value = collection.titleField ? doc.data[collection.titleField] : undefined
    return typeof value === 'string' && value ? value : t('list.untitled')
  }

  /** Puts a saved item in the list, so warnings and titles follow it. */
  const saved = (doc: SavedDoc, previous: string | null) => {
    setItems((list) => {
      const row = { ...doc, locale: '', translations: null }
      const all = list ?? []
      return all.some((i) => i.slug === previous)
        ? all.map((i) => (i.slug === previous ? row : i))
        : [...all, row]
    })
  }

  return {
    items,
    setItems,
    loadError,
    warnings,
    notice,
    titleOf,
    saved,
    heading: t(collectionLabelKey(name), { ns: 'cms' }),
    note: collection.note ? t(noteKey(`collections.${name}`), { ns: 'cms' }) : null,
  }
}

const listed = (doc: AdminDocument): ListedDoc => ({
  slug: doc.slug,
  status: doc.status,
  data: doc.data,
})

/**
 * Split layout: the collection's items on the left, the selected one's editor beside it.
 * Each item saves on its own with its own Drög/Birt.
 */
function SplitScreen({ api, name, collection, sub }: Props) {
  const { t } = useTranslation(['vefstjorn', 'cms'])
  const list = useCollection(api, name, collection)
  const { items, loadError, heading } = list
  // The open item, and the number of its editor: bumped when the editor should start fresh,
  // and kept when saving a new item. A slug in the address (e.g. a link from Yfirlit) opens that
  // item; "_new" a new one.
  const [{ selected, session }, setOpened] = useState<{
    selected: string | typeof NEW | null
    session: number
  }>({ selected: sub === NEW_ITEM ? NEW : sub || null, session: 0 })
  const open = (target: string | typeof NEW) => {
    setOpened((now) => ({ selected: target, session: now.session + 1 }))
  }
  const drafts = collection.drafts === true

  const current: EditorDoc | null =
    selected === NEW
      ? { slug: null, status: 'draft', data: {}, updatedAt: null }
      : (items?.find((i) => i.slug === selected) ?? null)

  return (
    <div className="flex flex-col gap-grid">
      <PageHead
        id={`${name}-heading`}
        heading={heading}
        actions={
          <button
            type="button"
            onClick={() => {
              open(NEW)
            }}
            className="vs-btn"
          >
            <Icon name="plus" size={18} />
            {t('actions.new')}
          </button>
        }
      />
      <ListMessages notice={list.notice} warnings={list.warnings} />

      <div className="lg:grid-cols-[minmax(15rem,20rem)_minmax(0,1fr)] grid items-start gap-grid">
        <div className="min-w-0 flex flex-col gap-grid">
          <section aria-labelledby={`${name}-heading`} className="vs-menu">
            {loadError && (
              <p role="alert" className="p-cp">
                {t('errors.loadFailed')}
              </p>
            )}
            {!items && !loadError && <Loading size="fill" />}
            {items?.length === 0 && <p className="vs-sub p-cp">{t('list.empty')}</p>}
            {items && items.length > 0 && (
              <ul className="gap-0.5 flex flex-col">
                {items.map((doc) => (
                  <li key={doc.slug}>
                    <button
                      type="button"
                      aria-current={selected === doc.slug ? 'true' : undefined}
                      onClick={() => {
                        open(doc.slug)
                      }}
                      className="vs-item"
                    >
                      <span>{list.titleOf(doc)}</span>
                      <span className="gap-2 flex flex-wrap items-center">
                        <Badges badges={badgesOf(collection, listed(doc))} />
                        {drafts && <StatusTag status={doc.status} />}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {list.note && <Note text={list.note} />}
        </div>

        <section
          aria-label={current?.slug === null ? t('editor.new') : heading}
          className="gap-4 min-w-0 flex flex-col"
        >
          {current ? (
            <>
              {current.slug === null && <h2>{t('editor.new')}</h2>}
              <LocalizedEditor
                // A fresh editor per opened item, so unsaved edits never leak between items.
                key={session}
                api={api}
                type={name}
                owner={`collections.${name}`}
                fields={collection.fields}
                drafts={drafts}
                preview={collection.preview}
                title={current.slug ? list.titleOf(current) : undefined}
                doc={current}
                onSaved={(saved) => {
                  list.saved(saved, current.slug)
                  // A save can outlast its editor. Moving the selection then would give the
                  // editor now on screen the saved item's address, so its Eyða would delete
                  // that item.
                  setOpened((now) =>
                    now.session === session ? { ...now, selected: saved.slug } : now,
                  )
                }}
                onDeleted={() => {
                  list.setItems((all) => all?.filter((i) => i.slug !== current.slug) ?? null)
                  // Not if another item was opened meanwhile: this runs when the editor goes.
                  setOpened((now) =>
                    now.selected === current.slug ? { ...now, selected: null } : now,
                  )
                }}
              />
            </>
          ) : (
            <p className="vs-card text-vs-muted">{t('editor.pick')}</p>
          )}
        </section>
      </div>
    </div>
  )
}

/**
 * A click anywhere in a table row follows its link, unless it was selecting text. With Cmd or
 * Ctrl it opens a new tab, as on the link itself.
 */
function openRow(e: MouseEvent<HTMLTableRowElement>) {
  if ((e.target as Element).closest('a') || window.getSelection()?.toString()) return
  const link = e.currentTarget.querySelector('a')
  if (link && (e.metaKey || e.ctrlKey)) window.open(link.href, '_blank')
  else link?.click()
}

/** Table layout: every item in a table; each opens on its own edit page. */
function TableScreen({ api, name, collection, base }: Props) {
  const { t } = useTranslation(['vefstjorn', 'cms'])
  const list = useCollection(api, name, collection)
  const { items, loadError, heading } = list
  const drafts = collection.drafts === true

  return (
    <section aria-labelledby={`${name}-heading`} className="flex flex-col gap-grid">
      <PageHead
        id={`${name}-heading`}
        heading={heading}
        actions={
          <a href={`${base}/${name}/${NEW_ITEM}`} className="vs-btn">
            <Icon name="plus" size={18} />
            {t('actions.new')}
          </a>
        }
      />
      <ListMessages notice={list.notice} warnings={list.warnings} />
      {list.note && <Note text={list.note} />}
      {loadError && <p role="alert">{t('errors.loadFailed')}</p>}
      {!items && !loadError && <Loading />}
      {items?.length === 0 && <p className="vs-sub">{t('list.empty')}</p>}
      {items && items.length > 0 && (
        <div className="vs-panel">
          <table className="vs-table">
            <thead>
              <tr>
                <th scope="col">{t('table.title')}</th>
                <th scope="col">{t('table.tags')}</th>
                {drafts && <th scope="col">{t('status.label')}</th>}
                <th scope="col">{t('table.updated')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((doc) => (
                // The row is a larger target for the pointer; the link is what keyboards use.

                <tr key={doc.slug} onClick={openRow} className="cursor-pointer">
                  <th scope="row">
                    <a
                      href={`${base}/${name}/${encodeURIComponent(doc.slug)}`}
                      className="hover:underline"
                    >
                      {list.titleOf(doc)}
                    </a>
                  </th>
                  <td>
                    <Badges badges={badgesOf(collection, listed(doc))} />
                  </td>
                  {drafts && (
                    <td>
                      <StatusTag status={doc.status} />
                    </td>
                  )}
                  <td className="text-vs-muted">{formatDay(t, doc.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/**
 * A table layout's edit page for one item, or a new one at `<collection>/_new`, which moves to
 * the item's own address on its first save.
 */
function ItemScreen({ api, name, collection, base, sub, replace }: Props) {
  const { t } = useTranslation(['vefstjorn', 'cms'])
  const list = useCollection(api, name, collection)
  const { items, loadError, heading } = list
  const [slug, setSlug] = useState<string | null>(sub === NEW_ITEM ? null : sub)
  // Saving a new item keeps the same editor, so nothing typed since is lost.
  const [created, setCreated] = useState<EditorDoc | null>(null)
  const listHref = `${base}/${name}`

  const found = slug === null ? undefined : items?.find((i) => i.slug === slug)
  // Waits for the list (its warnings), so the form never renders on the server, where typing
  // before hydration would be lost.
  const current: EditorDoc | null = !items
    ? null
    : slug === null
      ? { slug: null, status: 'draft', data: {}, updatedAt: null }
      : (created ?? found ?? null)
  // Beside the form, or on their own while there is none.
  const aside = (
    <>
      <ListMessages warnings={list.warnings} />
      {list.note && <Note text={list.note} />}
    </>
  )

  return (
    <section aria-labelledby={`${name}-item-heading`} className="max-w-6xl flex flex-col gap-grid">
      <PageHead
        id={`${name}-item-heading`}
        heading={current?.slug ? list.titleOf(current) : t('editor.new')}
        back={{ href: listHref, label: heading }}
      />
      {loadError && <p role="alert">{t('errors.loadFailed')}</p>}
      {!items && !loadError && <Loading />}
      {slug !== null && items && !found && !created && <p role="alert">{t('editor.notFound')}</p>}
      {current ? (
        <LocalizedEditor
          api={api}
          type={name}
          owner={`collections.${name}`}
          fields={collection.fields}
          drafts={collection.drafts === true}
          preview={collection.preview}
          title={current.slug ? list.titleOf(current) : undefined}
          doc={current}
          onSaved={(saved) => {
            list.saved(saved, current.slug)
            setCreated(saved)
            if (saved.slug !== slug) replace(`${listHref}/${encodeURIComponent(saved.slug)}`)
            setSlug(saved.slug)
          }}
          onDeleted={() => {
            // Not if the editor was left meanwhile (a link clicked while "Eytt" showed): this
            // runs when it goes, and the list is loaded afresh wherever it is opened.
            const here = decodeURIComponent(window.location.pathname)
            if (
              here === decodeURIComponent(`${listHref}/${encodeURIComponent(current.slug ?? '')}`)
            )
              window.location.assign(listHref)
          }}
          aside={aside}
        />
      ) : (
        aside
      )}
    </section>
  )
}
