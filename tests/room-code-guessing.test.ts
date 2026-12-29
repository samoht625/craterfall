import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { createApp } from '../src/server/app'
import { DEFAULT_OPTIONS } from '../src/shared/game'
import { CODE_ALPHABET, cleanCode, type ClientMsg, type RoomInfo, type ServerMsg } from '../src/shared/protocol'

// How long an abandoned room stays joinable (RoomManager sweep). A lobby with
// the host still connected is not removed at all, so this is the shorter window.
const ROOM_RETENTION_SEC = 6 * 60 * 60

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

class Client {
  ws: WebSocket
  private queue: ServerMsg[] = []
  private waiters: (() => void)[] = []

  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.on('error', () => {})
    this.ws.on('message', (raw) => {
      this.queue.push(JSON.parse(String(raw)) as ServerMsg)
      const waiters = this.waiters.splice(0)
      for (const wake of waiters) wake()
    })
  }

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws.once('open', () => resolve())
      this.ws.once('error', reject)
    })
  }

  send(m: ClientMsg) {
    this.ws.send(JSON.stringify(m))
  }

  private async shift(timeoutMs: number): Promise<ServerMsg | null> {
    if (this.queue.length > 0) return this.queue.shift() ?? null
    return new Promise((resolve) => {
      let wake: () => void = () => {}
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== wake)
        resolve(null)
      }, timeoutMs)
      wake = () => {
        clearTimeout(timer)
        resolve(this.queue.shift() ?? null)
      }
      this.waiters.push(wake)
    })
  }

  async until(pred: (m: ServerMsg) => boolean, timeoutMs: number): Promise<ServerMsg | null> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const msg = await this.shift(Math.max(1, deadline - Date.now()))
      if (!msg) return null
      if (pred(msg)) return msg
    }
    return null
  }

  close() {
    this.ws.close()
  }
}

function typedCode(code: string): string {
  const messy = `${code.slice(0, 1).toLowerCase()}-${code.slice(1)}`
  return cleanCode(messy) === code ? messy : code
}

function codeSpace(code: string): number {
  const key = cleanCode(code)
  if (key.length === 0 || [...key].some((ch) => !CODE_ALPHABET.includes(ch))) return Number.NaN
  return CODE_ALPHABET.length ** key.length
}

describe('online room codes', () => {
  const app = createApp('/nonexistent')
  let url = ''
  const sockets: WebSocket[] = []

  beforeAll(async () => {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
    url = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`
  })

  afterAll(async () => {
    for (const ws of sockets) ws.terminate()
    await app.close()
  })

  function track(ws: WebSocket) {
    sockets.push(ws)
    return ws
  }

  async function connect(): Promise<Client> {
    const client = new Client(url)
    track(client.ws)
    await client.open()
    return client
  }

  it('keeps an uninvited client from guessing an open room and taking the opponent seat', async () => {
    const host = await connect()
    host.send({ t: 'create', name: 'Ada', options: DEFAULT_OPTIONS })
    const created = await host.until((m) => m.t === 'joined' || m.t === 'error', 2000)
    expect(created?.t).toBe('joined')
    if (created?.t !== 'joined') return
    const code = created.code
    const space = codeSpace(code)
    expect(Number.isFinite(space)).toBe(true)

    const measured = await measureGuessChecks(url, new Set([cleanCode(code)]), cleanCode(code).length, track)
    const elapsedSec = Math.max(0.001, measured.elapsedMs / 1000)
    const rate = measured.answered / elapsedSec
    const scanSeconds = measured.answered === 0 || !Number.isFinite(space) ? Number.POSITIVE_INFINITY : space / rate

    host.send({ t: 'ping' })
    expect((await host.until((m) => m.t === 'pong', 2000))?.t).toBe('pong')

    const stranger = await connect()
    stranger.send({ t: 'join', code: typedCode(code), name: 'Rio' })
    const joined = await stranger.until((m) => m.t === 'joined' || m.t === 'error', 2000)
    const seated = joined?.t === 'joined' && joined.seat === 1
    const gotToken = joined?.t === 'joined' && typeof joined.token === 'string' && joined.token.length > 0
    const seatToken = joined?.t === 'joined' ? joined.token : ''

    const hostSawOpponent = await host.until(
      (m) => m.t === 'room' && m.room.seats[1] !== null,
      2000,
    )
    const sawOpponent = hostSawOpponent?.t === 'room' && hostSawOpponent.room.seats[1] !== null

    const inviteeWhileHeld = await connect()
    inviteeWhileHeld.send({ t: 'join', code, name: 'Bea' })
    const inviteeWhileHeldMsg = await inviteeWhileHeld.until((m) => m.t === 'joined' || m.t === 'error', 2000)
    const lockedWhileHeld = inviteeWhileHeldMsg?.t !== 'joined'
    inviteeWhileHeld.close()

    stranger.close()
    const hostSawDrop = await host.until((m) => m.t === 'room' && seatFreeOrDisconnected(m.room), 2000)

    const inviteeAfterDrop = await connect()
    inviteeAfterDrop.send({ t: 'join', code, name: 'Bea' })
    const inviteeAfterDropMsg = await inviteeAfterDrop.until((m) => m.t === 'joined' || m.t === 'error', 2000)
    const lockedAfterDrop = inviteeAfterDropMsg?.t !== 'joined'
    inviteeAfterDrop.close()

    let reclaimed = false
    if (gotToken) {
      const again = await connect()
      again.send({ t: 'join', code, name: 'Rio', token: seatToken })
      const rejoin = await again.until((m) => m.t === 'joined' || m.t === 'error', 2000)
      reclaimed = rejoin?.t === 'joined' && rejoin.seat === 1
      again.close()
    }

    const tookOpenSeat = seated && sawOpponent
    const scanFitsInRoomLifetime = scanSeconds < ROOM_RETENTION_SEC
    if (tookOpenSeat && scanFitsInRoomLifetime) {
      expect.fail(
        `An uninvited client took the opponent seat of a live room by presenting only its room code, ` +
          `after the server had already checked guesses quickly enough to walk the whole code space ` +
          `while that room was still joinable. ` +
          `Checked ${measured.answered} join guesses (${measured.sent} sent) across ${measured.sockets} connections ` +
          `in ${measured.elapsedMs}ms (${rate.toFixed(1)}/s); busiest connection got ${measured.busiest} answers. ` +
          `Code space ${space}. Full sweep in ${scanSeconds.toFixed(0)}s, under the ${ROOM_RETENTION_SEC}s an abandoned room stays open ` +
          `(a lobby with the host connected is kept longer). ` +
          `Host observed the stranger: ${sawOpponent}. Host observed the drop: ${hostSawDrop?.t === 'room'}. ` +
          `Invited player refused while the seat was held: ${lockedWhileHeld}. ` +
          `Invited player still refused after the stranger disconnected: ${lockedAfterDrop}. ` +
          `Reconnect token was issued: ${gotToken}. Stranger reclaimed the seat with it: ${reclaimed}.`,
      )
    }
  })
})

function seatFreeOrDisconnected(room: RoomInfo): boolean {
  const seat = room.seats[1]
  return seat === null || seat.connected === false
}

async function measureGuessChecks(
  url: string,
  avoid: Set<string>,
  length: number,
  track: (ws: WebSocket) => WebSocket,
): Promise<{ answered: number; sent: number; sockets: number; busiest: number; elapsedMs: number }> {
  let seq = 0
  const nextCode = () => {
    for (;;) {
      const current = seq++
      let value = current
      let code = ''
      for (let i = 0; i < length; i++) {
        code = CODE_ALPHABET[value % CODE_ALPHABET.length] + code
        value = Math.floor(value / CODE_ALPHABET.length)
      }
      if (!avoid.has(code)) return code
    }
  }

  let answered = 0
  let sent = 0
  let sockets = 0
  let busiest = 0
  const deadline = Date.now() + 4000

  const openSocket = async (): Promise<{ ws: WebSocket; mine: () => number }> => {
    sockets++
    const ws = track(new WebSocket(url))
    let mine = 0
    ws.on('error', () => {})
    ws.on('message', (raw) => {
      let msg: ServerMsg
      try {
        msg = JSON.parse(String(raw)) as ServerMsg
      } catch {
        return
      }
      if (msg.t !== 'error' && msg.t !== 'joined') return
      mine++
      answered++
      if (mine > busiest) busiest = mine
    })
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve())
      ws.once('error', reject)
    })
    return { ws, mine: () => mine }
  }

  const started = Date.now()

  const steady = (async () => {
    try {
      const socket = await openSocket()
      while (Date.now() < deadline && socket.ws.readyState === WebSocket.OPEN) {
        const before = socket.mine()
        socket.ws.send(JSON.stringify({ t: 'join', code: nextCode(), name: 'Nope' } satisfies ClientMsg))
        sent++
        const waitFrom = Date.now()
        while (socket.mine() === before && Date.now() - waitFrom < 40 && socket.ws.readyState === WebSocket.OPEN) {
          await sleep(5)
        }
        // A dropped guess is not the end of the search: the per-connection
        // budget refills over time, and a fixer may also insert a delay.
        if (socket.mine() === before) await sleep(50)
      }
      socket.ws.close()
    } catch {
      // This client was no longer allowed to open a socket.
    }
  })()

  const rotators = Array.from({ length: 8 }, async () => {
    try {
      while (Date.now() < deadline && sockets < 64) {
        const socket = await openSocket()
        let burst = 0
        while (burst < 40 && Date.now() < deadline && socket.ws.readyState === WebSocket.OPEN) {
          socket.ws.send(JSON.stringify({ t: 'join', code: nextCode(), name: 'Nope' } satisfies ClientMsg))
          sent++
          burst++
          await new Promise((r) => setImmediate(r))
        }
        await sleep(40)
        socket.ws.close()
      }
    } catch {
      // This client was no longer allowed to open a socket.
    }
  })

  await Promise.all([steady, ...rotators])
  await sleep(50)
  return { answered, sent, sockets, busiest, elapsedMs: Date.now() - started }
}
