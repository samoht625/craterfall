import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../src/server/app'
import type { SupportMessage } from '../src/server/support'

describe('privacy and support pages', () => {
  const inbox: SupportMessage[] = []
  let working = true
  const app = createApp('/nonexistent', async (m) => (inbox.push(m), working))
  let base = ''
  beforeAll(async () => {
    await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  })
  afterAll(() => app.close())

  const send = (fields: Record<string, string>, ip = '203.0.113.1') =>
    fetch(`${base}/support`, { method: 'POST', body: new URLSearchParams(fields), redirect: 'manual', headers: { 'X-Forwarded-For': ip } })

  it('serves both pages', async () => {
    expect(await (await fetch(`${base}/privacy`)).text()).toContain('collects no data')
    expect(await (await fetch(`${base}/support/`)).text()).toContain('<form method="post"')
  })

  it('delivers a message and confirms it', async () => {
    const res = await send({ message: ' Great game ', contact: 'a@example.com' })
    expect(res.status).toBe(303)
    expect(inbox).toEqual([{ message: 'Great game', contact: 'a@example.com' }])
    expect(await (await fetch(base + res.headers.get('location'))).text()).toContain('your message was sent')
  })

  it('refuses empty messages and ignores bots', async () => {
    expect((await send({ message: ' ' })).status).toBe(400)
    expect((await send({ message: 'spam spam', website: 'x' })).status).toBe(303)
    expect(inbox).toHaveLength(1)
  })

  it('keeps the text when delivery fails and limits repeats', async () => {
    working = false
    const res = await send({ message: '<b>help</b>' }, '203.0.113.2')
    expect(res.status).toBe(502)
    expect(await res.text()).toContain('&#60;b&#62;help')
    for (let i = 0; i < 4; i++) await send({ message: 'again' }, '203.0.113.2')
    expect((await send({ message: 'again' }, '203.0.113.2')).status).toBe(429)
  })
})
