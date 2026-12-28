import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { createApp } from '../src/server/app'
import { DEFAULT_OPTIONS } from '../src/shared/game'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'

/**
 * Security properties for online room creation:
 * one unauthenticated client must not be able to reserve the global room
 * table, and rooms that client has walked away from must not keep new
 * matches from being created.
 *
 * These assertions fail while that limit is missing.
 */

const CREATE_ATTEMPTS_PER_SOCKET = 60
const SOCKETS_IN_ONE_CLIENT = 9

class Client {
  ws: WebSocket
  queue: ServerMsg[] = []
  private waiters: (() => void)[] = []

  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.on('message', (data) => {
      this.queue.push(JSON.parse(String(data)) as ServerMsg)
      this.waiters.splice(0).forEach((wake) => wake())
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

  /** Resolve once `count` server messages have arrived, or the time limit passes. */
  async received(count: number, timeLimitMs: number) {
    const deadline = performance.now() + timeLimitMs
    while (this.queue.length < count) {
      const left = deadline - performance.now()
      if (left <= 0) return
      await Promise.race([
        new Promise<void>((resolve) => this.waiters.push(resolve)),
        new Promise<void>((resolve) => setTimeout(resolve, left)),
      ])
    }
  }

  async next(timeLimitMs: number): Promise<ServerMsg> {
    const deadline = performance.now() + timeLimitMs
    for (;;) {
      const message = this.queue.shift()
      if (message) return message
      const left = deadline - performance.now()
      if (left <= 0) throw new Error('timed out waiting for a server message')
      await Promise.race([
        new Promise<void>((resolve) => this.waiters.push(resolve)),
        new Promise<void>((resolve) => setTimeout(resolve, left)),
      ])
    }
  }

  close() {
    return new Promise<void>((resolve) => {
      if (this.ws.readyState === WebSocket.CLOSED) {
        resolve()
        return
      }
      this.ws.once('close', () => resolve())
      this.ws.close()
    })
  }
}

function createRoom(name: string): ClientMsg {
  return { t: 'create', name, options: DEFAULT_OPTIONS }
}

async function listen(app: ReturnType<typeof createApp>) {
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = app.server.address() as AddressInfo
  return `ws://127.0.0.1:${port}/ws`
}

/** Run the room table's own cleanup pass, if the server still exposes it. */
function runCleanup(app: ReturnType<typeof createApp>) {
  const sweep = (Object.getPrototypeOf(app.rooms) as { sweep?: () => void }).sweep
  sweep?.call(app.rooms)
}

async function openAttackers(url: string, sockets: number) {
  const attackers = Array.from({ length: sockets }, () => new Client(url))
  await Promise.all(attackers.map((client) => client.open()))
  return attackers
}

/** Each socket spends a full per-connection accept burst on create messages. */
async function burstCreates(attackers: Client[]) {
  for (const client of attackers) {
    for (let n = 0; n < CREATE_ATTEMPTS_PER_SOCKET; n++) client.send(createRoom('Attacker'))
  }
  await Promise.all(attackers.map((client) => client.received(CREATE_ATTEMPTS_PER_SOCKET, 5_000)))
}

function roomTable(app: ReturnType<typeof createApp>) {
  return app.rooms.rooms
}

function refusalDetail(app: ReturnType<typeof createApp>, message: ServerMsg) {
  const table = roomTable(app)
  const empty = [...table.values()].filter((room) => room.seats.every((seat) => !seat?.ws)).length
  return `table=${table.size} empty=${empty} reply=${JSON.stringify(message)}`
}

function expectGuestCanCreate(message: ServerMsg, detail: string) {
  expect(message.t, `a different player could not create an online room (${detail})`).toBe('joined')
  if (message.t !== 'joined') return
  expect(message.seat).toBe(0)
  expect(message.room.phase).toBe('lobby')
  expect(message.room.seats[0]?.connected).toBe(true)
}

describe('online room capacity', () => {
  const apps: ReturnType<typeof createApp>[] = []

  afterEach(async () => {
    vi.restoreAllMocks()
    const closing = apps.splice(0).map((app) => app.close())
    await Promise.all(closing)
  })

  it('does not let one unauthenticated client reserve every online room', async () => {
    const app = createApp('/nonexistent')
    apps.push(app)
    const url = await listen(app)
    const attackers = await openAttackers(url, SOCKETS_IN_ONE_CLIENT)
    await burstCreates(attackers)

    const guest = new Client(url)
    await guest.open()
    guest.send(createRoom('Guest'))
    const reply = await guest.next(3_000)
    expectGuestCanCreate(reply, refusalDetail(app, reply))
  })

  it('does not keep those rooms reserved after the client disconnects', async () => {
    const app = createApp('/nonexistent')
    apps.push(app)
    const url = await listen(app)
    const attackers = await openAttackers(url, SOCKETS_IN_ONE_CLIENT)
    await burstCreates(attackers)
    await Promise.all(attackers.map((client) => client.close()))
    // The cleanup pass must not be required to wait out a multi-hour idle timer
    // before someone else can create a match.
    runCleanup(app)

    const guest = new Client(url)
    await guest.open()
    guest.send(createRoom('Guest'))
    const reply = await guest.next(3_000)
    expectGuestCanCreate(reply, refusalDetail(app, reply))
  })

  it('does not let a single connection turn its message budget into a full room table', async () => {
    let clock = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => clock)
    const app = createApp('/nonexistent')
    apps.push(app)
    const url = await listen(app)
    const attacker = new Client(url)
    await attacker.open()

    const sendWave = (count: number) => {
      for (let n = 0; n < count; n++) attacker.send(createRoom('Attacker'))
    }

    // Initial accept burst, then one-second refills. The virtual clock only
    // moves far enough for one connection to send those creates back to back.
    sendWave(CREATE_ATTEMPTS_PER_SOCKET)
    await attacker.received(CREATE_ATTEMPTS_PER_SOCKET, 3_000)
    const refills = 16
    for (let wave = 0; wave < refills; wave++) {
      const before = attacker.queue.length
      clock += 1_000
      sendWave(30)
      await attacker.received(before + 30, 3_000)
    }

    const guest = new Client(url)
    await guest.open()
    guest.send(createRoom('Guest'))
    const reply = await guest.next(3_000)
    expectGuestCanCreate(reply, refusalDetail(app, reply))
  }, 20_000)
})
