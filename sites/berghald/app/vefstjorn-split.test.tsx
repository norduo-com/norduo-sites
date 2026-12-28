import { defineCms, text } from '@norduo/cms'
import { Vefstjorn } from '@norduo/cms/admin'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { i18n } from './i18n'

/*
 * Vefstjórn's split layout, where the list stays beside the editor. No collection here uses it,
 * so it is run on an invented one, against a fake admin API.
 */
const config = defineCms({
  site: {
    id: 'test',
    name: 'Prufa',
    url: 'https://example.com',
    locales: ['is'],
    defaultLocale: 'is',
  },
  collections: { things: { titleField: 'name', fields: { name: text({ required: true }) } } },
})

const doc = (slug: string, name: string) => ({
  slug,
  status: 'published',
  data: { name },
  updatedAt: 1,
  locale: 'is',
  translations: null,
})

/** The slugs the admin asked to delete. */
let deleted: string[]
/** Saves wait for this, so another item can be opened while one runs. */
let release: () => void

beforeEach(() => {
  deleted = []
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.replace('/api/cms/admin', '')
    const json = (body: unknown) => new Response(JSON.stringify(body))
    if (path === '/session') return json({ subscription: false })
    if (init.method === 'GET') return json([doc('a', 'Hamar'), doc('b', 'Sög')])
    if (init.method === 'DELETE') {
      deleted.push(path.split('/').at(-1) ?? '')
      return json({ ok: true })
    }
    await held
    return json(init.method === 'POST' ? { slug: 'c', updatedAt: 2 } : { ok: true, updatedAt: 2 })
  })
  // jsdom has neither.
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function open() {
  render(
    <I18nextProvider i18n={i18n}>
      <Vefstjorn config={config} path="things" />
    </I18nextProvider>,
  )
  await screen.findByRole('button', { name: 'Hamar' })
}

const click = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
}
/** The list marks the open item with `aria-current`. */
const current = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-current')
// "Heiti" is the site's label for any field called `name`.
const nameField = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Heiti' })
const type = (value: string) => {
  fireEvent.change(nameField(), { target: { value } })
}
/** Lets the held save finish, with everything that follows from it. */
const finishSave = () =>
  act(async () => {
    release()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

async function deleteShownItem() {
  click('Eyða')
  click('Já, eyða atriði')
  await waitFor(() => {
    expect(deleted).not.toHaveLength(0)
  })
}

describe('the split layout, when another item is opened while a save runs', () => {
  it('keeps the opened item on screen, and Eyða deletes it', async () => {
    await open()
    click('Hamar')
    type('Sleggja')
    click('Vista')
    click('Sög')
    await finishSave()

    // The saved item's new title is in the list, but the opened one stays current.
    expect.soft(current('Sög')).toBe('true')
    expect.soft(current('Sleggja')).toBeNull()
    expect(nameField().value).toBe('Sög')
    await deleteShownItem()
    expect(deleted).toEqual(['b'])
  })

  it('leaves a second new item new when the first one saves', async () => {
    await open()
    click('Nýtt')
    type('Skófla')
    click('Vista')
    click('Nýtt')
    await finishSave()

    expect(current('Skófla')).toBeNull()
    expect(nameField().value).toBe('')
    // Nothing on screen is stored, so there is nothing to delete.
    expect(screen.queryByRole('button', { name: 'Eyða' })).toBeNull()
  })

  it('moves to the saved item when nothing else was opened', async () => {
    await open()
    click('Nýtt')
    type('Skófla')
    click('Vista')
    await finishSave()

    expect(current('Skófla')).toBe('true')
    await deleteShownItem()
    expect(deleted).toEqual(['c'])
  })
})

it('takes a deleted item off the split list when another is opened while Eytt shows', async () => {
  // With motion, "Eytt" shows for a moment before the list moves on.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  await open()
  click('Hamar')
  await deleteShownItem()
  await screen.findByRole('button', { name: 'Eytt' })
  click('Sög')

  expect(screen.queryByRole('button', { name: 'Hamar' })).toBeNull()
  expect(nameField().value).toBe('Sög')
})
