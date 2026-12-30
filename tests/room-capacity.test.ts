import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { createApp } from '../src/server/app'
import { DEFAULT_OPTIONS } from '../src/shared/game'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'

const realSetTimeout = setTimeout
const realClearTimeout = clearTimeout

/** More creates than the shared room cap, so one client can reach it when nothing stops them. */
const CREATE_ATTEMPTS = 550
/** Long enough for a short lobby lifetime and a cleanup pass, and far shorter than hours. */
const ABANDONED_ROOM_GRACE_MS = 3 * 60 * 1000

const CREATE: ClientMsg = { t: 'create', name: 'Ash', options: DEFAULT_OPTIONS }

/** Documentation addresses (RFC 5737). The guest is a different client from the host. */
const HOST_SOURCE = '203.0.113.10'
const GUEST_SOURCE = '203.0.113.20'

type Incoming = ServerMsg | { t: 'timeout' }

class Client {
  ws: WebSocket
  queue: ServerMsg[] = []
  private waiters: (() => void)[] = []

  constructor(url: string, source: string) {
    this.ws = new WebSocket(url, {
      localAddress: source === GUEST_SOURCE ? '127.0.0.2' : '127.0.0.1',
      headers: { 'X-Forwarded-For': source },
    })
    this.ws.on('message', (data) => {
      this.queue.push(JSON.parse(String(data)) as ServerMsg)
      const waiters = this.waiters.splice(0)
      for (const wake of waiters) wake()
    })
  }

  open() {
    return new Promise<void>((resolve, reject) => {
      this.ws.once('open', () => resolve())
      this.ws.once('error', (err) => reject(err))
    })
  }

  send(message: ClientMsg) {
    this.ws.send(JSON.stringify(message))
  }

  nextAny(timeoutMs: number): Promise<Incoming> {
    const take = (): Incoming | undefined => this.queue.shift()
    const queued = take()
    if (queued) return Promise.resolve(queued)
    return new Promise((resolve) => {
      const timer = realSetTimeout(() => {
        this.waiters = this.waiters.filter((waiter) => waiter !== wake)
        resolve({ t: 'timeout' })
      }, timeoutMs)
      const wake = () => {
        realClearTimeout(timer)
        resolve(take() ?? { t: 'timeout' })
      }
      this.waiters.push(wake)
    })
  }

  async close() {
    if (this.ws.readyState === WebSocket.CLOSED) return
    await new Promise<void>((resolve) => {
      this.ws.once('close', () => resolve())
      this.ws.close()
    })
  }
}

function delay(ms: number) {
  return new Promise<void>((resolve) => realSetTimeout(resolve, ms))
}

async function listen(app: ReturnType<typeof createApp>) {
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = app.server.address() as AddressInfo
  return `ws://127.0.0.1:${port}/ws`
}

describe('online room capacity', () => {
  let app: ReturnType<typeof createApp> | null = null

  afterEach(async () => {
    vi.useRealTimers()
    if (app) await app.close()
    app = null
  })

  it(
    'still lets someone else create a room after one connection creates room after room',
    async () => {
      app = createApp('/nonexistent')
      const url = await listen(app)
      const host = new Client(url, HOST_SOURCE)
      await host.open()

      let accepted = 0
      let stopped = ''
      for (let i = 0; i < CREATE_ATTEMPTS; i++) {
        // The connection may send a short burst, then only a few dozen messages a second.
        if (i >= 50) await delay(50)
        const before = app.rooms.rooms.size
        host.send(CREATE)
        const msg = await host.nextAny(2000)
        if (msg.t === 'joined') {
          accepted++
          if (app.rooms.rooms.size <= before) break
          continue
        }
        stopped = msg.t === 'error' ? msg.message : msg.t
        break
      }

      const guest = new Client(url, GUEST_SOURCE)
      await guest.open()
      guest.send(CREATE)
      const reply = await guest.nextAny(2000)
      expect(
        reply.t,
        `another player could not create a room after one connection made ${accepted} rooms (${app.rooms.rooms.size} stored, flood stopped: ${stopped || 'still accepted'})`,
      ).toBe('joined')

      await host.close()
      await guest.close()
    },
    90_000,
  )

  it(
    'lets a new player create a room shortly after empty lobby rooms are abandoned',
    async () => {
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
      })
      app = createApp('/nonexistent')
      const url = await listen(app)
      const hosts: Client[] = []
      let accepted = 0
      let stopped = ''

      // One room per connection. A per-connection cap would not empty the shared map
      // if each connection still leaves its lobby room behind.
      while (accepted < CREATE_ATTEMPTS && !stopped) {
        const batchSize = Math.min(20, CREATE_ATTEMPTS - accepted)
        const batch = await Promise.all(
          Array.from({ length: batchSize }, async () => {
            const host = new Client(url, HOST_SOURCE)
            await host.open()
            host.send(CREATE)
            const msg = await host.nextAny(2000)
            return { host, msg }
          }),
        )
        for (const { host, msg } of batch) {
          hosts.push(host)
          if (msg.t === 'joined') accepted++
          else if (!stopped) stopped = msg.t === 'error' ? msg.message : msg.t
        }
        if (stopped) break
      }

      expect(accepted, 'the server accepted no rooms, so this did not exercise room cleanup').toBeGreaterThan(0)

      for (const host of hosts) await host.close()
      // Let the close handlers drop seats before the cleanup clock runs.
      await delay(50)
      await vi.advanceTimersByTimeAsync(ABANDONED_ROOM_GRACE_MS)

      const stored = app.rooms.rooms.size
      vi.useRealTimers()

      const guest = new Client(url, GUEST_SOURCE)
      await guest.open()
      guest.send(CREATE)
      const reply = await guest.nextAny(2000)
      expect(
        reply.t,
        `a new player could not create a room ${ABANDONED_ROOM_GRACE_MS / 1000}s after ${accepted} lobby rooms were abandoned (${stored} still stored, flood stopped: ${stopped || 'still accepted'})`,
      ).toBe('joined')
      await guest.close()
    },
    60_000,
  )
})
