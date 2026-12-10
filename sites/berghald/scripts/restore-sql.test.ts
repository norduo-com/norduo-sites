// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { restoreSql } from './restore-sql'

describe('restoreSql', () => {
  const sql = restoreSql({
    documents: [{ id: 'd1', data: `{"title":"O'Brien; garður"}`, published_at: null, sort: 2 }],
    media: [{ id: 'm1', key: 'media/m1.webp' }],
    media_refs: [{ media_id: 'm1', doc_type: 'page' }],
    site_meta: [{ key: 'content_version', value: 7 }],
  })
  const at = (text: string) => {
    const index = sql.indexOf(text)
    expect(index, text).toBeGreaterThanOrEqual(0)
    return index
  }

  it('quotes text, keeps numbers and NULL', () => {
    at(
      `INSERT INTO documents ("id", "data", "published_at", "sort") VALUES ('d1', '{"title":"O''Brien; garður"}', NULL, 2);`,
    )
  })

  it('deletes references before media and inserts media before references', () => {
    expect(at('DELETE FROM media_refs;')).toBeLessThan(at('DELETE FROM media;'))
    expect(at('INSERT INTO media (')).toBeLessThan(at('INSERT INTO media_refs ('))
  })

  it('moves content_version on after restoring it, and never touches enquiries', () => {
    expect(at('ON CONFLICT (key) DO UPDATE')).toBeGreaterThan(at('INSERT INTO site_meta ("key"'))
    expect(sql).not.toContain('enquiries')
  })
})
