import { afterEach, describe, expect, it, vi } from 'vitest'

import { backupToR2 } from './backup'

const NIGHT = new Date('2026-11-28T03:00:00Z')

/** A D1 and a bucket in memory; `failing` names a table whose select or put rejects. */
function fakes(failing: { select?: string; put?: string } = {}) {
  const queried: string[] = []
  const written = new Map<string, string>()
  const env = {
    DB: {
      prepare: (sql: string) => {
        queried.push(sql)
        return {
          all: () =>
            sql === `select * from ${failing.select}`
              ? Promise.reject(new Error('D1 down'))
              : Promise.resolve({ results: [{ sql }] }),
        }
      },
    },
    BACKUPS: {
      put: (key: string, body: string) => {
        if (key.endsWith(`/${failing.put}.json`)) return Promise.reject(new Error('R2 down'))
        written.set(key, body)
        return Promise.resolve()
      },
    },
  } as unknown as Pick<Env, 'DB' | 'BACKUPS'>
  return { env, queried, written }
}

describe('backupToR2', () => {
  afterEach(() => vi.restoreAllMocks())

  it('writes one object per table and leaves enquiries out', async () => {
    const { env, queried, written } = fakes()
    const reportError = vi.fn()

    await backupToR2(env, reportError, NIGHT)

    expect([...written.keys()]).toEqual([
      '2026-11-28/media_refs.json',
      '2026-11-28/media.json',
      '2026-11-28/documents.json',
      '2026-11-28/site_meta.json',
    ])
    expect(queried.some((q) => q.includes('enquiries'))).toBe(false)
    expect(JSON.parse(written.get('2026-11-28/media.json') ?? '')).toEqual([
      { sql: 'select * from media' },
    ])
    expect(reportError).not.toHaveBeenCalled()
  })

  it.each(['put', 'select'] as const)(
    'writes the other tables when one %s fails, reports it and rejects',
    async (step) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      // The first table, so every other one comes after the failure.
      const { env, written } = fakes({ [step]: 'media_refs' })
      const reportError = vi.fn()

      await expect(backupToR2(env, reportError, NIGHT)).rejects.toThrow(
        'Backup incomplete: media_refs',
      )

      expect([...written.keys()]).toEqual([
        '2026-11-28/media.json',
        '2026-11-28/documents.json',
        '2026-11-28/site_meta.json',
      ])
      expect(reportError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ message: 'Backup of media_refs failed' }),
      )
    },
  )
})
