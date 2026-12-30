import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/server/app'
import type { SupportMessage } from '../src/server/support'

/**
 * Two unauthenticated clients must not be able to shut the public support
 * form to everyone else. A shared delivery pace may delay the relay, but a
 * valid message from someone who has not been flooding the form has to be
 * accepted on that attempt and handed to delivery. Retrying after older
 * attempts age out does not count: the same two clients can submit again
 * first. Counting an attempt before delivery fails must not lock the form
 * either.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const ATTACKERS = ['203.0.113.10', '203.0.113.11']
const VISITOR = '203.0.113.20'
// Stay above a per-sender ceiling of a handful of messages, and stop once
// the server refuses that client so a form that does not refuse still ends.
const MAX_ATTEMPTS = 8
const DELETION = 'Please delete the message I sent earlier and the contact address I included.'
const VISITOR_CONTACT = 'player@example.com'

function accepted(status: number) {
  return status === 303 || (status >= 200 && status < 300)
}

function expectAccepted(status: number) {
  expect({ status, accepted: accepted(status) }).toEqual({ status, accepted: true })
}

async function listen(deliver: (m: SupportMessage) => Promise<boolean>) {
  const app = createApp('/nonexistent', deliver)
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  return { base, close: () => app.close() }
}

/** Last X-Forwarded-For entry is the client the reverse proxy observed. */
async function submit(base: string, client: string, fields: Record<string, string>) {
  const res = await fetch(`${base}/support`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'x-forwarded-for': `198.51.100.9, ${client}` },
    body: new URLSearchParams({ website: '', ...fields }),
  })
  await res.arrayBuffer()
  return res
}

async function occupy(base: string, client: string) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const res = await submit(base, client, { message: `unsolicited note ${client} ${attempt}` })
    if (res.status === 429) return
  }
}

describe('support form shared allowance', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('serves the contact form the privacy policy and the store listing point at', async () => {
    const metadata = JSON.parse(readFileSync(join(root, 'app-store/metadata.json'), 'utf8')) as {
      versionLocalization: { supportUrl: string }
    }
    const caddy = readFileSync(join(root, 'deploy/craterfall.caddy'), 'utf8')
    expect(metadata.versionLocalization.supportUrl).toContain('https://craterfall.tido.site/support')
    expect(caddy).toContain('craterfall.tido.site')
    expect(caddy).toContain('reverse_proxy')

    const { base, close } = await listen(async () => true)
    try {
      const privacy = await (await fetch(`${base}/privacy`)).text()
      expect(privacy).toContain('To have a message deleted, ask through the same form.')
      expect(privacy).toContain('For any question about privacy, use the contact form')
      expect(privacy).toContain('href="/support"')
      const support = await (await fetch(`${base}/support`)).text()
      expect(support).toContain('<form method="post" action="/support#contact">')
    } finally {
      await close()
    }
  })

  it('keeps accepting a new visitor after two other clients have sent until refused', async () => {
    const inbox: SupportMessage[] = []
    const { base, close } = await listen(async (m) => (inbox.push(m), true))
    try {
      for (const client of ATTACKERS) await occupy(base, client)
      const res = await submit(base, VISITOR, { message: DELETION, contact: VISITOR_CONTACT })
      expectAccepted(res.status)
      expect(inbox).toContainEqual({ message: DELETION, contact: VISITOR_CONTACT })
    } finally {
      await close()
    }
  })

  it('keeps accepting a new visitor when earlier attempts could not be delivered', async () => {
    const inbox: SupportMessage[] = []
    let deliverNext = false
    const { base, close } = await listen(async (m) => {
      if (!deliverNext) return false
      inbox.push(m)
      return true
    })
    try {
      for (const client of ATTACKERS) await occupy(base, client)
      deliverNext = true
      const res = await submit(base, VISITOR, { message: DELETION, contact: VISITOR_CONTACT })
      expectAccepted(res.status)
      expect(inbox).toContainEqual({ message: DELETION, contact: VISITOR_CONTACT })
    } finally {
      await close()
    }
  })

  it('keeps accepting a new visitor when the same two clients resubmit as soon as attempts age out', async () => {
    const start = Date.parse('2026-06-01T00:00:00.000Z')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(start)
    const inbox: SupportMessage[] = []
    const { base, close } = await listen(async (m) => (inbox.push(m), true))
    try {
      for (const client of ATTACKERS) await occupy(base, client)
      vi.setSystemTime(start + 24 * 60 * 60 * 1000)
      for (const client of ATTACKERS) await occupy(base, client)
      const res = await submit(base, VISITOR, { message: DELETION, contact: VISITOR_CONTACT })
      expectAccepted(res.status)
      expect(inbox).toContainEqual({ message: DELETION, contact: VISITOR_CONTACT })
    } finally {
      await close()
    }
  })
})
