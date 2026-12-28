import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { createApp } from '../src/server/app'
import { DEFAULT_OPTIONS } from '../src/shared/game'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'

// Abandoned rooms become eligible for deletion only after the server's idle window.
const IDLE_LIMIT_MS = 6 * 60 * 60 * 1000

class Client {
  ws: WebSocket
  queue: ServerMsg[] = []
  waiters: (() => void)[] = []

  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.on('message', (data) => {
      this.queue.push(JSON.parse(String(data)) as ServerMsg)
      const waiters = this.waiters.splice(0)
      for (const wake of waiters) wake()
    })
  }

  open() {
    return new Promise<void>((resolve, reject) => {
      this.ws.once('open', () => resolve())
      this.ws.once('error', reject)
    })
  }

  send(message: ClientMsg) {
    this.ws.send(JSON.stringify(message))
  }

  /** Replies that arrived before the pong for this exchange, in order. */
  async roundTrip(message: ClientMsg, pace: () => void): Promise<ServerMsg[]> {
    pace()
    this.send(message)
    pace()
    this.send({ t: 'ping' })
    const prior: ServerMsg[] = []
    for (;;) {
      const next = await this.nextAny()
      if (next.t === 'pong') return prior
      prior.push(next)
    }
  }

  private async nextAny(): Promise<ServerMsg> {
    for (;;) {
      const message = this.queue.shift()
      if (message) return message
      await new Promise<void>((resolve) => this.waiters.push(resolve))
    }
  }
}

function seatSockets(room: unknown): { readyState: number }[] {
  const seats = (room as { seats?: ({ ws?: { readyState: number } | null } | null)[] } | undefined)?.seats
  if (!seats) return []
  return seats.flatMap((seat) => (seat?.ws ? [seat.ws] : []))
}

function disconnectSettled(room: unknown): boolean {
  if (!room) return true
  return seatSockets(room).every((socket) => socket.readyState === WebSocket.CLOSED)
}

async function closeSocket(ws: WebSocket) {
  if (ws.readyState === WebSocket.CLOSED) return
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('socket did not close')), 5_000)
    ws.once('close', () => {
      clearTimeout(timer)
      resolve()
    })
    ws.close()
  })
}

async function delay(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitUntil(predicate: () => boolean, label: string) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return
    await delay(10)
  }
  throw new Error(label)
}

/**
 * Date and the sweep interval are fake so the idle window can elapse here.
 * WebSocket IO stays on real timers. Small clock jumps refill one connection's
 * message budget without running the sweeper mid-burst.
 */
function installClock() {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], loopLimit: 100_000 })
}

function refillMessageBudget() {
  vi.setSystemTime(Date.now() + 3_000)
}

async function passIdleLimit() {
  await vi.advanceTimersByTimeAsync(IDLE_LIMIT_MS + 120_000)
}

function startServer() {
  const app = createApp('/nonexistent')
  let sentSinceRefill = 0
  const pace = () => {
    sentSinceRefill += 1
    if (sentSinceRefill < 40) return
    sentSinceRefill = 0
    refillMessageBudget()
  }
  return { app, pace }
}

async function listen(app: ReturnType<typeof createApp>) {
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const address = app.server.address() as AddressInfo
  return `ws://127.0.0.1:${address.port}/ws`
}

describe('online room expiry', () => {
  beforeAll(() => installClock())
  afterAll(() => vi.useRealTimers())

  describe('a room with one player', () => {
    let app: ReturnType<typeof createApp>
    let url = ''
    let pace: () => void

    beforeAll(async () => {
      const started = startServer()
      app = started.app
      pace = started.pace
      url = await listen(app)
    })

    afterAll(() => app.close())

    it('reclaims the room after that player disconnects and the idle limit passes', async () => {
      const host = new Client(url)
      await host.open()
      const created = await host.roundTrip({ t: 'create', name: 'Ada', options: DEFAULT_OPTIONS }, pace)
      const joined = created.find((message) => message.t === 'joined')
      expect(joined?.t).toBe('joined')
      if (joined?.t !== 'joined') return

      await closeSocket(host.ws)
      await waitUntil(() => disconnectSettled(app.rooms.rooms.get(joined.code)), 'host disconnect did not finish')
      await passIdleLimit()

      expect(app.rooms.rooms.has(joined.code)).toBe(false)

      const next = new Client(url)
      await next.open()
      const again = await next.roundTrip({ t: 'create', name: 'Bea', options: DEFAULT_OPTIONS }, pace)
      const spare = again.find((message) => message.t === 'joined')
      expect(spare?.t).toBe('joined')
      await closeSocket(next.ws)
      if (spare?.t === 'joined') {
        await waitUntil(() => disconnectSettled(app.rooms.rooms.get(spare.code)), 'second disconnect did not finish')
        await passIdleLimit()
        expect(app.rooms.rooms.has(spare.code)).toBe(false)
      }
    })
  })

  describe('one connection seated twice', () => {
    let app: ReturnType<typeof createApp>
    let url = ''
    let pace: () => void

    beforeAll(async () => {
      const started = startServer()
      app = started.app
      pace = started.pace
      url = await listen(app)
    })

    afterAll(() => app.close())

    it('lets someone else create a room after that connection filled every slot and disconnected', async () => {
      const attacker = new Client(url)
      await attacker.open()
      const pinned: string[] = []
      let hitCap = false

      for (let attempt = 0; attempt < 1_000 && !hitCap; attempt += 1) {
        const sizeBefore = app.rooms.rooms.size
        const created = await attacker.roundTrip({ t: 'create', name: 'Ada', options: DEFAULT_OPTIONS }, pace)
        const joined = created.find((message) => message.t === 'joined')
        if (joined?.t !== 'joined') {
          expect(created.some((message) => message.t === 'error')).toBe(true)
          expect(app.rooms.rooms.size).toBe(sizeBefore)
          hitCap = true
          break
        }
        expect(app.rooms.rooms.size).toBe(sizeBefore + 1)
        pinned.push(joined.code)
        await attacker.roundTrip({ t: 'join', code: joined.code, name: 'Bea' }, pace)
      }

      expect(hitCap).toBe(true)
      expect(pinned.length).toBeGreaterThan(1)
      expect(app.rooms.rooms.size).toBe(pinned.length)

      const outsider = new Client(url)
      await outsider.open()
      const blocked = await outsider.roundTrip({ t: 'create', name: 'Cleo', options: DEFAULT_OPTIONS }, pace)
      expect(blocked.some((message) => message.t === 'joined')).toBe(false)
      expect(blocked.some((message) => message.t === 'error')).toBe(true)
      expect(app.rooms.rooms.size).toBe(pinned.length)
      await closeSocket(outsider.ws)

      await closeSocket(attacker.ws)
      await waitUntil(
        () => pinned.every((code) => disconnectSettled(app.rooms.rooms.get(code))),
        'attacker disconnect did not finish',
      )

      await passIdleLimit()

      const surviving = pinned.filter((code) => app.rooms.rooms.has(code)).length
      const later = new Client(url)
      await later.open()
      const created = await later.roundTrip({ t: 'create', name: 'Dora', options: DEFAULT_OPTIONS }, pace)
      const joined = created.some((message) => message.t === 'joined')
      await closeSocket(later.ws)

      expect({ surviving, joined }).toEqual({ surviving: 0, joined: true })
    }, 120_000)
  })
})
