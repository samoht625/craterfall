import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { createApp } from '../src/server/app'
import { DEFAULT_OPTIONS } from '../src/shared/game'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'

/** Idle window the directory uses before it may drop a room with nobody in it. */
const ABANDONED_ROOM_IDLE_MS = 6 * 60 * 60 * 1000
/** Matches the directory cap exercised by the overflow case. */
const ROOM_CAP = 500

class Client {
  ws: WebSocket
  queue: ServerMsg[] = []
  waiters: (() => void)[] = []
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
  async next<T extends ServerMsg['t']>(kind: T, timeoutMs = 5000): Promise<Extract<ServerMsg, { t: T }>> {
    const found = await this.nextAny([kind], timeoutMs)
    return found as Extract<ServerMsg, { t: T }>
  }
  async nextAny(kinds: ServerMsg['t'][], timeoutMs = 5000): Promise<ServerMsg> {
    // performance.now, not Date.now: tests move the server clock by hours.
    const deadline = performance.now() + timeoutMs
    for (;;) {
      const index = this.queue.findIndex((message) => kinds.includes(message.t))
      if (index >= 0) return this.queue.splice(0, index + 1)[index]
      const remaining = deadline - performance.now()
      if (remaining <= 0) throw new Error(`timed out waiting for ${kinds.join(' or ')}`)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, remaining)
        this.waiters.push(() => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  }
  close() {
    if (this.ws.readyState === WebSocket.CLOSED) return Promise.resolve()
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for the socket to close')), 5000)
      this.ws.once('close', () => {
        clearTimeout(timer)
        resolve()
      })
      this.ws.close()
    })
  }
}

interface Directory {
  app: ReturnType<typeof createApp>
  url: string
  /** Run directory cleanup. The caller moves the clock past the idle window first. */
  expireIdleRooms: () => void
  close: () => Promise<void>
}

function startDirectory(): Promise<Directory> {
  const ticks: Array<{ ms: number; run: () => void }> = []
  const orig = globalThis.setInterval
  globalThis.setInterval = ((fn: () => void, ms?: number) => {
    ticks.push({ ms: Number(ms ?? 0), run: () => fn() })
    return orig(fn, ms)
  }) as unknown as typeof setInterval
  let app: ReturnType<typeof createApp>
  try {
    app = createApp('/nonexistent')
  } finally {
    globalThis.setInterval = orig
  }
  return new Promise((resolve, reject) => {
    app.server.once('error', reject)
    app.server.listen(0, '127.0.0.1', () => {
      const port = (app.server.address() as AddressInfo).port
      resolve({
        app,
        url: `ws://127.0.0.1:${port}/ws`,
        expireIdleRooms() {
          // The 25s timer is the socket heartbeat. Cleanup is the other repeating task.
          for (const tick of ticks) if (tick.ms !== 25_000) tick.run()
        },
        close: () => app.close(),
      })
    })
  })
}

/**
 * Virtual clock so one socket can send a long burst. The per-connection budget
 * refills from elapsed time; advancing this clock is what the sweep also reads.
 */
function installClock() {
  const realNow = Date.now
  let offset = 0
  const spy = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset)
  return {
    advance(ms: number) {
      offset += ms
    },
    restore() {
      spy.mockRestore()
    },
  }
}

async function createRoom(client: Client, name: string): Promise<Extract<ServerMsg, { t: 'joined' }>> {
  client.send({ t: 'create', name, options: DEFAULT_OPTIONS })
  const joined = await client.next('joined')
  if (joined.seat !== 0) throw new Error(`host was seated in seat ${joined.seat}`)
  return joined
}

/** Take the other seat of a room this connection already created, when the server allows it. */
async function takeOtherSeat(client: Client, code: string): Promise<boolean> {
  client.send({ t: 'join', code, name: 'Rival' })
  const reply = await client.nextAny(['joined', 'error'])
  return reply.t === 'joined' && reply.code === code && reply.seat === 1
}

describe('online match directory', () => {
  const clocks: Array<{ restore: () => void }> = []
  const directories: Directory[] = []

  afterEach(async () => {
    while (clocks.length > 0) clocks.pop()!.restore()
    while (directories.length > 0) await directories.pop()!.close()
  })

  it('drops a room after the idle window when every socket that sat in it has left', async () => {
    const clock = installClock()
    clocks.push(clock)
    const directory = await startDirectory()
    directories.push(directory)

    const abandoned = new Client(directory.url)
    await abandoned.open()
    const { code: abandonedCode } = await createRoom(abandoned, 'Ada')
    await abandoned.close()

    const attacker = new Client(directory.url)
    await attacker.open()
    const { code: firstCode } = await createRoom(attacker, 'Ada')
    await takeOtherSeat(attacker, firstCode)
    const { code: secondCode } = await createRoom(attacker, 'Ada')
    await takeOtherSeat(attacker, secondCode)
    await attacker.close()

    const guest = new Client(directory.url)
    await guest.open()
    const { code: liveCode } = await createRoom(guest, 'Bea')

    clock.advance(ABANDONED_ROOM_IDLE_MS + 60_000)
    directory.expireIdleRooms()

    const rooms = directory.app.rooms.rooms
    expect.soft(rooms.has(abandonedCode), 'a lobby the host left empty is removed once it has been idle').toBe(false)
    expect.soft(rooms.has(firstCode), 'a room left behind when the connection moved on is removed once it has been idle').toBe(false)
    expect.soft(rooms.has(secondCode), 'a room whose connection has closed is removed once it has been idle').toBe(false)
    expect.soft(rooms.has(liveCode), 'a room with an open connection stays available').toBe(true)

    guest.send({ t: 'options', options: DEFAULT_OPTIONS })
    const stillThere = await guest.nextAny(['room', 'error'])
    expect.soft(stillThere.t).toBe('room')
    if (stillThere.t === 'room') expect.soft(stillThere.room.code).toBe(liveCode)
    await guest.close()
  })

  it('does not let closed connections keep every match slot reserved', async () => {
    const clock = installClock()
    clocks.push(clock)
    const directory = await startDirectory()
    directories.push(directory)
    const attacker = new Client(directory.url)
    await attacker.open()

    const planted: string[] = []
    while (planted.length < ROOM_CAP) {
      // The socket budget refills with elapsed time. One connection can keep creating.
      clock.advance(1000)
      attacker.send({ t: 'create', name: 'Ada', options: DEFAULT_OPTIONS })
      const created = await attacker.nextAny(['joined', 'error'])
      if (created.t !== 'joined') break
      planted.push(created.code)
      clock.advance(1000)
      await takeOtherSeat(attacker, created.code)
    }
    await attacker.close()

    expect(planted.length).toBeGreaterThan(0)

    clock.advance(ABANDONED_ROOM_IDLE_MS + 60_000)
    directory.expireIdleRooms()

    const left = planted.filter((code) => directory.app.rooms.rooms.has(code))
    expect.soft(left.length, 'rooms held only by sockets that have closed must leave the directory').toBe(0)

    const newcomer = new Client(directory.url)
    await newcomer.open()
    newcomer.send({ t: 'create', name: 'Bea', options: DEFAULT_OPTIONS })
    const opened = await newcomer.nextAny(['joined', 'error'])
    expect.soft(opened.t).toBe('joined')
    await newcomer.close()
  }, 60_000)
})
