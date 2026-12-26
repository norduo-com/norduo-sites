import { SEED_STATES } from '@norduo/billing/seed'
import { describe, expect, it, vi } from 'vitest'

import { createDevSeed, DEV_SEED_HEADER, DEV_STATES } from './billing-dev'

const post = (state: string, headers: Record<string, string> = { [DEV_SEED_HEADER]: '1' }) => ({
  method: 'POST',
  url: `/?state=${state}`,
  headers,
})

describe('the dev route that reseeds billing', () => {
  it('offers the states billing can seed', () => {
    expect([...DEV_STATES]).toEqual([...SEED_STATES])
  })

  it('lists the states, and which was seeded last', async () => {
    const handle = createDevSeed(() => Promise.resolve())
    expect(await handle({ method: 'GET', headers: {} })).toEqual({
      status: 200,
      body: { states: SEED_STATES, current: null },
    })
    await handle(post('locked'))
    expect(await handle({ method: 'GET', headers: {} })).toMatchObject({
      body: { current: 'locked' },
    })
  })

  it('reseeds with the state asked for', async () => {
    const seed = vi.fn(() => Promise.resolve())
    const res = await createDevSeed(seed)(post('failed3'))
    expect(res).toMatchObject({ status: 200, body: { current: 'failed3' } })
    expect(seed).toHaveBeenCalledWith('failed3')
  })

  it('refuses a request without the picker’s header, an unknown state or another method', async () => {
    const seed = vi.fn(() => Promise.resolve())
    const handle = createDevSeed(seed)
    expect((await handle(post('active', {}))).status).toBe(403)
    expect((await handle(post('nothing'))).status).toBe(400)
    expect((await handle({ method: 'DELETE', headers: {} })).status).toBe(405)
    expect(seed).not.toHaveBeenCalled()
  })

  it('does one reseed at a time, and says so when one fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    let finish: () => void = () => undefined
    const slow = createDevSeed(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    const first = slow(post('active'))
    expect((await slow(post('ended'))).status).toBe(409)
    finish()
    expect((await first).status).toBe(200)

    const broken = createDevSeed(() => Promise.reject(new Error('wrangler failed')))
    expect(await broken(post('active'))).toMatchObject({ status: 500 })
    expect(await broken({ method: 'GET', headers: {} })).toMatchObject({ body: { current: null } })
  })
})
