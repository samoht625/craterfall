import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/server/app'
import { deliveryFromEnv, type Deliver } from '../src/server/support'

/**
 * Security property for the public support form:
 * two unauthenticated senders must not be able to consume a shared
 * submission budget and cause a different visitor's valid message to be
 * refused. Messages the desk does not deliver must not occupy that budget
 * either, and the same property holds for direct email delivery and for
 * the feedback relay. Acceptance is any successful result (2xx or 303),
 * which is what an idle visitor already receives.
 *
 * These tests fail while a small process-wide quota refuses later visitors.
 */

/** Enough submissions from each of two senders to exhaust the shared budget. */
const BURST = 5

const VISITOR_MESSAGE = 'Please delete the message I sent about my account last week'

const RELAY_URL = 'https://setdaily.app/api/feedback'
const DIRECT_URL = 'https://api.resend.com/emails'

interface Desk {
  base: string
  close: () => Promise<void>
}

function start(deliver: Deliver): Promise<Desk> {
  const app = createApp('/nonexistent', deliver)
  return new Promise((resolve) => {
    app.server.listen(0, '127.0.0.1', () => {
      const { port } = app.server.address() as AddressInfo
      resolve({ base: `http://127.0.0.1:${port}`, close: () => app.close() })
    })
  })
}

function post(base: string, sender: string, message: string) {
  return fetch(`${base}/support`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'X-Forwarded-For': sender },
    body: new URLSearchParams({ message }),
  })
}

/** True when the form took the message instead of refusing it. */
function visitorAccepted(status: number) {
  return (status >= 200 && status < 300) || status === 303
}

function expectVisitorAccepted(status: number) {
  expect({ httpStatus: status, visitorAccepted: visitorAccepted(status) }).toMatchObject({ visitorAccepted: true })
}

async function crowd(base: string, senders: readonly string[], label: string) {
  for (const sender of senders) {
    for (let n = 0; n < BURST; n++) {
      await post(base, sender, `${label} from ${sender} number ${n}`)
    }
  }
}

/**
 * Records outbound provider calls and answers HTTP 200 for them.
 * Loopback requests still use the real client so the form under test is the one that runs.
 */
function stubProvider(urls: string[]) {
  const realFetch = globalThis.fetch.bind(globalThis)
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) return realFetch(input, init)
    urls.push(url)
    return new Response('{}', { status: 200 })
  })
}

describe('support form shared submission quota', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each([
    {
      name: 'two IPv4 addresses',
      senders: ['203.0.113.10', '203.0.113.20'],
      visitor: '203.0.113.30',
    },
    {
      name: 'two IPv6 addresses',
      senders: ['2001:db8:a::10', '2001:db8:b::20'],
      visitor: '2001:db8:c::30',
    },
  ])('$name cannot lock the form for another visitor', async ({ senders, visitor }) => {
    const idle = await start(async () => true)
    const desk = await start(async () => true)
    try {
      const privacy = await (await fetch(`${desk.base}/privacy`)).text()
      const support = await (await fetch(`${desk.base}/support`)).text()
      expect(privacy).toContain('href="/support"')
      expect(support).toContain('action="/support#contact"')
      expectVisitorAccepted((await post(idle.base, '192.0.2.10', 'One note from a single visitor')).status)

      await crowd(desk.base, senders, 'unsolicited note')
      const victim = await post(desk.base, visitor, VISITOR_MESSAGE)
      expectVisitorAccepted(victim.status)
    } finally {
      await idle.close()
      await desk.close()
    }
  })

  it('does not let undelivered messages from two addresses block another visitor', async () => {
    let deliverable = false
    const desk = await start(async () => deliverable)
    try {
      await crowd(desk.base, ['203.0.113.50', '203.0.113.51'], 'undelivered note')
      deliverable = true
      const victim = await post(desk.base, '203.0.113.52', VISITOR_MESSAGE)
      expectVisitorAccepted(victim.status)
    } finally {
      await desk.close()
    }
  })

  it('keeps accepting a visitor while two addresses refresh the shared window', async () => {
    let now = 1_800_000_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const desk = await start(async () => true)
    try {
      const senders = ['203.0.113.60', '203.0.113.61']
      const visitor = '203.0.113.62'
      await crowd(desk.base, senders, 'first window')
      const first = await post(desk.base, visitor, VISITOR_MESSAGE)

      now += 24 * 60 * 60 * 1000
      const refreshed = await post(desk.base, senders[0], 'next day from the first address')
      await crowd(desk.base, senders, 'next day')
      const later = await post(desk.base, visitor, `${VISITOR_MESSAGE} once more`)
      const lockedOut = !visitorAccepted(first.status) || !visitorAccepted(later.status)
      expect(lockedOut ? `visitor ${first.status}, attacker after the window ${refreshed.status}, visitor ${later.status}` : 'accepted').toBe(
        'accepted',
      )
    } finally {
      await desk.close()
    }
  })

  it('applies no shared refusal when mail goes directly to the email provider', async () => {
    const urls: string[] = []
    stubProvider(urls)
    const deliver = deliveryFromEnv({
      RESEND_API_KEY: 'placeholder-not-a-real-key',
      SUPPORT_EMAIL: 'developer@example.com',
      SUPPORT_FROM: 'Craterfall <noreply@example.com>',
    })
    const desk = await start(deliver)
    try {
      await crowd(desk.base, ['203.0.113.70', '203.0.113.71'], 'direct note')
      const victim = await post(desk.base, '203.0.113.72', VISITOR_MESSAGE)
      expect(urls).toContain(DIRECT_URL)
      expectVisitorAccepted(victim.status)
    } finally {
      await desk.close()
    }
  })

  it('applies no shared refusal when mail goes through the feedback relay', async () => {
    const urls: string[] = []
    stubProvider(urls)
    const deliver = deliveryFromEnv({ SUPPORT_RELAY_URL: RELAY_URL })
    const desk = await start(deliver)
    try {
      await crowd(desk.base, ['203.0.113.80', '203.0.113.81'], 'relay note')
      const victim = await post(desk.base, '203.0.113.82', VISITOR_MESSAGE)
      expect(urls).toContain(RELAY_URL)
      expectVisitorAccepted(victim.status)
    } finally {
      await desk.close()
    }
  })
})
