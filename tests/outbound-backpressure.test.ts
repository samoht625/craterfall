import type { AddressInfo, Socket } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { createApp } from '../src/server/app'
import type { MatchOptions } from '../src/shared/game'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'

/**
 * Security properties for the online game socket server:
 * - A client that stops reading must not be able to pin a growing outbound
 *   buffer on the server by eliciting replies (join snapshots via send, or
 *   shot/state snapshots via broadcast).
 * - An unsolicited pong must not keep a client that never reads past the
 *   server's liveness window.
 *
 * The retained-byte ceiling is intentionally loose. It sits above one game
 * snapshot and above a modest per-socket cap, and below the backlog a
 * non-reading client accumulates. Any fix that stops queueing or drops the
 * socket before that backlog builds will pass, whatever cap it picks.
 */
const MAX_RETAINED_OUTBOUND = 512 * 1024

const OPTIONS: MatchOptions = {
  terrain: 'random',
  wind: false,
  windSpeed: 5,
  windVariability: 4,
  windEvery: 1,
  kick: 100,
}

const peers = new Map<number, Socket>()

const app = createApp('/nonexistent')
let base = ''

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

function connect() {
  const ws = new WebSocket(`ws://${base}/ws`, { perMessageDeflate: false })
  ws.on('error', () => {})
  return new Promise<WebSocket>((resolve, reject) => {
    ws.once('open', () => resolve(ws))
    ws.once('error', reject)
  })
}

function netSocket(ws: WebSocket): Socket {
  return (ws as WebSocket & { _socket: Socket })._socket
}

function serverPeer(ws: WebSocket): Socket {
  const port = netSocket(ws).localPort
  const peer = port ? peers.get(port) : undefined
  if (!peer) throw new Error('server socket for this client was not observed')
  return peer
}

function seatSocket(code: string, seat: 0 | 1): WebSocket {
  const room = app.rooms.rooms.get(code) as { seats: ({ ws: WebSocket | null } | null)[] } | undefined
  const ws = room?.seats[seat]?.ws
  if (!ws) throw new Error(`no server socket for room ${code} seat ${seat}`)
  return ws
}

function send(ws: WebSocket, msg: ClientMsg) {
  if (ws.readyState !== WebSocket.OPEN) return
  ws.send(JSON.stringify(msg))
}

function keepAliveWithUnsolicitedPongs(ws: WebSocket) {
  const timer = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) ws.pong(Buffer.from('unsolicited'))
  }, 5_000)
  timer.unref()
  return timer
}

class Inbox {
  private queue: ServerMsg[] = []
  private waiters: (() => void)[] = []

  constructor(ws: WebSocket) {
    ws.on('message', (data) => {
      this.queue.push(JSON.parse(String(data)) as ServerMsg)
      const waiters = this.waiters.splice(0)
      for (const waiter of waiters) waiter()
    })
  }

  async next(timeoutMs: number): Promise<ServerMsg | null> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const msg = this.queue.shift()
      if (msg) return msg
      const left = deadline - Date.now()
      if (left <= 0) return null
      await new Promise<void>((resolve) => {
        const waiter = () => resolve()
        this.waiters.push(waiter)
        setTimeout(waiter, left)
      })
    }
  }
}

/**
 * Elicit replies until the server drops the socket, stops writing to it, or
 * the retained outbound buffer crosses the ceiling. Fails while the socket
 * stays open and keeps every reply.
 */
async function assertOutboundStaysBounded(serverWs: WebSocket, step: () => Promise<void> | void) {
  let max = 0
  let quiet = 0
  let attempts = 0
  const sock = netSocket(serverWs)
  let lastWritten = sock.bytesWritten
  let lastBuffered = 0
  let nextSample = Date.now() + 1_000
  const started = Date.now()

  while (Date.now() - started < 100_000) {
    if (serverWs.readyState !== WebSocket.OPEN) break
    await step()
    attempts++
    await sleep(40)
    if (serverWs.readyState !== WebSocket.OPEN) break
    const buffered = serverWs.bufferedAmount
    if (buffered > max) max = buffered
    if (max > MAX_RETAINED_OUTBOUND) break
    if (Date.now() < nextSample) continue
    nextSample = Date.now() + 1_000
    const wrote = sock.bytesWritten - lastWritten
    const grew = buffered - lastBuffered
    lastWritten = sock.bytesWritten
    lastBuffered = buffered
    if (wrote < 8 * 1024 && grew < 8 * 1024) quiet++
    else quiet = 0
    if (quiet >= 4) break
  }

  expect(max, `server retained ${max} bytes for a client that was not reading`).toBeLessThanOrEqual(MAX_RETAINED_OUTBOUND)
  if (serverWs.readyState === WebSocket.OPEN) {
    expect(attempts).toBeGreaterThan(30)
    expect(quiet, 'server kept accepting outbound data for a stalled client').toBeGreaterThanOrEqual(4)
  }
}

describe('outbound backpressure', () => {
  beforeAll(async () => {
    app.server.on('upgrade', (_req, socket) => {
      const peer = socket as Socket
      if (peer.remotePort) peers.set(peer.remotePort, peer)
    })
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
    base = `127.0.0.1:${(app.server.address() as AddressInfo).port}`
  })
  afterAll(() => app.close())

  it('does not retain a growing join snapshot buffer when the player stops reading', async () => {
    const host = await connect()
    const guest = await connect()
    const hostInbox = new Inbox(host)
    const pongs = keepAliveWithUnsolicitedPongs(host)
    try {
      send(host, { t: 'create', name: 'Ann', options: OPTIONS })
      const created = await hostInbox.next(2_000)
      expect(created?.t).toBe('joined')
      if (created?.t !== 'joined') return
      send(guest, { t: 'join', code: created.code, name: 'Bob' })
      send(host, { t: 'start', quick: true })
      let state: Extract<ServerMsg, { t: 'state' }> | null = null
      const arm = Date.now() + 3_000
      while (Date.now() < arm && !state) {
        const msg = await hostInbox.next(arm - Date.now())
        if (msg?.t === 'state') state = msg
      }
      expect(state?.t).toBe('state')
      // Stop reading. Further join replies have to sit on the server.
      host.pause()
      const serverWs = seatSocket(created.code, 0)
      const rejoin: ClientMsg = { t: 'join', code: created.code, token: created.token, name: 'Ann' }
      await assertOutboundStaysBounded(serverWs, () => send(host, rejoin))
    } finally {
      clearInterval(pongs)
      host.close()
      guest.close()
    }
  }, 120_000)

  it('does not retain a growing broadcast buffer when the opponent stops reading', async () => {
    const host = await connect()
    const guest = await connect()
    const hostInbox = new Inbox(host)
    const pongs = keepAliveWithUnsolicitedPongs(guest)
    try {
      send(host, { t: 'create', name: 'Ann', options: OPTIONS })
      const created = await hostInbox.next(2_000)
      expect(created?.t).toBe('joined')
      if (created?.t !== 'joined') return
      send(guest, { t: 'join', code: created.code, name: 'Bob' })
      send(host, { t: 'start', quick: true })
      let weapons: [string[], string[]] | null = null
      const arm = Date.now() + 3_000
      while (Date.now() < arm && !weapons) {
        const msg = await hostInbox.next(arm - Date.now())
        if (msg?.t === 'state') weapons = [msg.state.tanks[0].weapons.slice(), msg.state.tanks[1].weapons.slice()]
      }
      expect(weapons).not.toBeNull()
      if (!weapons) return
      guest.pause()
      const serverWs = seatSocket(created.code, 1)
      let loadout = weapons
      let shots = 0
      let over = false

      await assertOutboundStaysBounded(serverWs, async () => {
        if (over || shots >= 20) {
          send(host, { t: 'rematch' })
          send(guest, { t: 'rematch' })
          const deadline = Date.now() + 2_000
          while (Date.now() < deadline) {
            const msg = await hostInbox.next(deadline - Date.now())
            if (msg?.t === 'state') {
              loadout = [msg.state.tanks[0].weapons.slice(), msg.state.tanks[1].weapons.slice()]
              shots = 0
              over = false
              return
            }
          }
          return
        }
        const seat: 0 | 1 = shots % 2 === 0 ? 0 : 1
        const weapon = loadout[seat][Math.floor(shots / 2)]
        if (!weapon) {
          over = true
          return
        }
        send(seat === 0 ? host : guest, { t: 'fire', shot: { weapon, angle: 90, power: 5 }, shots })
        const deadline = Date.now() + 2_000
        while (Date.now() < deadline) {
          const msg = await hostInbox.next(deadline - Date.now())
          if (!msg) break
          if (msg.t === 'shot') {
            shots = msg.state.shots
            over = msg.state.over || msg.room.phase === 'over'
            return
          }
          if (msg.t === 'error') {
            over = true
            return
          }
        }
      })
    } finally {
      clearInterval(pongs)
      host.close()
      guest.close()
    }
  }, 150_000)

  it('drops a client that never reads even when it sends unsolicited pongs', async () => {
    const silent = await connect()
    const chatty = await connect()
    silent.pause()
    chatty.pause()
    const pongs = keepAliveWithUnsolicitedPongs(chatty)
    try {
      // Two liveness intervals are 25s apart, and the first one only arms the
      // check, so a client that never consumes data is gone within 60s.
      await sleep(60_000)
      const silentPeer = serverPeer(silent)
      const chattyPeer = serverPeer(chatty)
      expect(silentPeer.destroyed, 'a silent client should already be dropped, so the liveness timer is running').toBe(true)
      expect(chattyPeer.destroyed, 'unsolicited pongs kept a non-reading client connected').toBe(true)
    } finally {
      clearInterval(pongs)
      silent.close()
      chatty.close()
    }
  }, 90_000)
})
