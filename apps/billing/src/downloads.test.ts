import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { SubscriptionView } from '@norduo/cms/subscription'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { app, USER_HEADER } from './app'
import { invoiceKey } from './documents/store'
import { type TestBilling, testBilling, testSeller } from './test/job'

/*
 * Two clients, A (`daemi-1`) and B (`daemi-2`), billed by the daily job for the same two months,
 * so their numbers take turns in the one series: A has 0001 and 0003, B 0002 and 0004.
 */

const A = { site: 'daemi-1', admin: 'a@example.com', editor: 'ritstjori@example.com' }
const B = { site: 'daemi-2', admin: 'b@example.com' }

let billing: TestBilling
let dir: string

/** One statement; `exec` would split it at its line breaks. */
const sql = (statement: string) => billing.d1.prepare(statement).run()

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  billing = await testBilling()
  const a = await billing.client()
  const b = await billing.client()
  for (const [client, address, role] of [
    [a, A.admin, 'admin'],
    [a, A.editor, 'editor'],
    [b, B.admin, 'admin'],
  ] as const) {
    await sql(
      `insert into client_users (client_id, email, role, status, created_at)
       values (${String(client)}, '${address}', '${role}', 'active', '2027-01-01T00:00:00.000Z')`,
    )
  }
  await billing.run('2027-03-10')
  await billing.run('2027-04-10')
  dir = await mkdtemp(join(tmpdir(), 'billing-zip-'))
})

afterAll(async () => {
  await billing.dispose()
  await rm(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

interface Ask {
  user?: string
  seller?: string
  bucket?: R2Bucket
}

const ask = (path: string, { user, seller, bucket }: Ask = {}) =>
  app.request(
    path,
    { headers: user ? { [USER_HEADER]: user } : {} },
    { DB: billing.d1, INVOICES: bucket ?? billing.bucket, SELLER: seller },
  )

const bytes = async (res: Response) => new Uint8Array(await res.arrayBuffer())

const stored = async (number: string) => {
  const object = await billing.bucket.get(invoiceKey(number))
  if (!object) throw new Error(`no PDF of ${number}`)
  return new Uint8Array(await object.arrayBuffer())
}

/** Unpacks with the system's `unzip`, which also checks every checksum. */
async function unzip(zip: Uint8Array) {
  const file = join(dir, `${crypto.randomUUID()}.zip`)
  await writeFile(file, zip)
  execFileSync('unzip', ['-tqq', file])
  const names = execFileSync('unzip', ['-Z1', file], { encoding: 'utf8' }).trim().split('\n')
  return {
    names,
    read: (name: string) => new Uint8Array(execFileSync('unzip', ['-p', file, name])),
  }
}

describe('a client’s invoices', () => {
  it('lists its own and no other’s', async () => {
    for (const [site, admin, numbers] of [
      [A.site, A.admin, ['2027-0003', '2027-0001']],
      [B.site, B.admin, ['2027-0004', '2027-0002']],
    ] as const) {
      const res = await ask(`/sites/${site}/billing`, { user: admin })
      const view = await res.json<SubscriptionView>()
      expect(view.history.map((row) => row.number)).toEqual(numbers)
    }
  })

  it('serves its own PDF as it was stored', async () => {
    const res = await ask(`/sites/${A.site}/invoices/2027-0001`, { user: A.admin })
    expect(res.status).toBe(200)
    expect(Object.fromEntries(res.headers)).toMatchObject({
      'content-type': 'application/pdf',
      'content-disposition': 'attachment; filename="reikningur-2027-0001.pdf"',
      'cache-control': 'private, no-store',
    })
    const body = await bytes(res)
    expect(res.headers.get('content-length')).toBe(String(body.length))
    expect(body).toEqual(await stored('2027-0001'))
  })

  it('never serves another client’s PDF', async () => {
    // B's number asked for on A's site, and B's site asked by A's administrator.
    expect((await ask(`/sites/${A.site}/invoices/2027-0002`, { user: A.admin })).status).toBe(404)
    expect((await ask(`/sites/${B.site}/invoices/2027-0002`, { user: A.admin })).status).toBe(403)
    expect((await ask(`/sites/${B.site}/invoices.zip`, { user: A.admin })).status).toBe(403)
    expect((await ask(`/sites/${B.site}/invoices/2027-0002`, { user: B.admin })).status).toBe(200)
  })

  it('serves administrators only', async () => {
    for (const user of [undefined, A.editor, 'stranger@example.com']) {
      for (const path of ['invoices/2027-0001', 'invoices.zip']) {
        const res = await ask(`/sites/${A.site}/${path}`, { user })
        expect(res.status, `${String(user)} ${path}`).toBe(403)
      }
    }
  })

  it('knows a number only as it is written', async () => {
    for (const number of ['1', '2027-1', '2026-0001', '2027-0001.pdf', '2027-9999', 'x']) {
      const res = await ask(`/sites/${A.site}/invoices/${number}`, { user: A.admin })
      expect(res.status, number).toBe(404)
    }
  })

  it('puts exactly its own PDFs in the ZIP', async () => {
    for (const [client, numbers] of [
      [A, ['2027-0001', '2027-0003']],
      [B, ['2027-0002', '2027-0004']],
    ] as const) {
      const res = await ask(`/sites/${client.site}/invoices.zip`, { user: client.admin })
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toBe('application/zip')
      expect(res.headers.get('content-disposition')).toBe(
        'attachment; filename="reikningar-norduo.zip"',
      )
      const zip = await unzip(await bytes(res))
      expect(zip.names).toEqual(numbers.map((n) => `reikningur-${n}.pdf`))
      for (const number of numbers) {
        expect(zip.read(`reikningur-${number}.pdf`)).toEqual(await stored(number))
      }
    }
  })

  it('reads the ZIP from R2 as it is downloaded, one PDF at a time', async () => {
    let gets = 0
    const counted = {
      head: (key: string) => billing.bucket.head(key),
      get: (key: string) => {
        gets += 1
        return billing.bucket.get(key)
      },
    } as unknown as R2Bucket
    const res = await ask(`/sites/${A.site}/invoices.zip`, { user: A.admin, bucket: counted })
    const reader = (res.body as ReadableStream<Uint8Array>).getReader()
    await reader.read()
    // The answer is under way and the second PDF has not been asked for.
    expect(gets).toBe(1)
    while (!(await reader.read()).done) {
      // to the end
    }
    expect(gets).toBe(2)
  })
})

const seller = JSON.stringify(testSeller)

// Comes before the block that forgets the receipts: here the job has sent them all.
describe('a PDF lost after it was stored', () => {
  it('is reported, never built again from today’s details', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const original = await stored('2027-0003')
    await billing.bucket.delete(invoiceKey('2027-0003'))
    const res = await ask(`/sites/${A.site}/invoices/2027-0003`, { user: A.admin, seller })
    expect(res.status).toBe(404)
    expect(error).toHaveBeenCalledWith('invoice pdf lost', '2027-0003')
    expect((await ask(`/sites/${A.site}/invoices.zip`, { user: A.admin, seller })).status).toBe(500)
    expect(await billing.bucket.head(invoiceKey('2027-0003'))).toBeNull()
    await billing.bucket.put(invoiceKey('2027-0003'), original)
  })
})

describe('a PDF that was never stored', () => {
  // As it is between the job writing an invoice and turning to its receipt.
  beforeAll(async () => {
    await sql('delete from emails_sent')
  })

  it('is built and stored when first asked for', async () => {
    await billing.bucket.delete(invoiceKey('2027-0001'))
    const res = await ask(`/sites/${A.site}/invoices/2027-0001`, { user: A.admin, seller })
    expect(res.status).toBe(200)
    const body = await bytes(res)
    expect(new TextDecoder().decode(body.slice(0, 5))).toBe('%PDF-')
    expect(body).toEqual(await stored('2027-0001'))
  })

  it('is built into the ZIP too', async () => {
    await billing.bucket.delete(invoiceKey('2027-0003'))
    const res = await ask(`/sites/${A.site}/invoices.zip`, { user: A.admin, seller })
    const zip = await unzip(await bytes(res))
    expect(zip.read('reikningur-2027-0003.pdf')).toEqual(await stored('2027-0003'))
  })

  it('answers with an error rather than a ZIP with an invoice left out', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await billing.bucket.delete(invoiceKey('2027-0003'))
    // Without a seller nothing can be built.
    expect((await ask(`/sites/${A.site}/invoices/2027-0003`, { user: A.admin })).status).toBe(404)
    expect((await ask(`/sites/${A.site}/invoices.zip`, { user: A.admin })).status).toBe(500)
    await ask(`/sites/${A.site}/invoices/2027-0003`, { user: A.admin, seller })
  })

  it('passes over a credit note, which has no document yet', async () => {
    await sql(
      `insert into invoices (number, client_id, kind, reverses_number, issued_on, period_start, period_end, amount_ore, lines, created_at)
       select 5, client_id, 'credit_note', 1, '2027-04-12', period_start, period_end, -amount_ore, '[]', created_at from invoices where number = 1`,
    )
    expect(
      (await ask(`/sites/${A.site}/invoices/2027-0005`, { user: A.admin, seller })).status,
    ).toBe(404)
    const res = await ask(`/sites/${A.site}/invoices.zip`, { user: A.admin, seller })
    expect((await unzip(await bytes(res))).names).toEqual([
      'reikningur-2027-0001.pdf',
      'reikningur-2027-0003.pdf',
    ])
  })

  it('has no ZIP for a client without invoices', async () => {
    const c = await billing.client()
    await sql(
      `insert into client_users (client_id, email, role, status, created_at)
       values (${String(c)}, 'c@example.com', 'admin', 'active', '2027-01-01T00:00:00.000Z')`,
    )
    expect((await ask('/sites/daemi-3/invoices.zip', { user: 'c@example.com' })).status).toBe(404)
  })
})
