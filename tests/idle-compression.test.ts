import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { WebSocket, WebSocketServer } from 'ws'
import { createApp } from '../src/server/app'
import { DEFAULT_OPTIONS } from '../src/shared/game'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'

// Two beats of the server's 25s heartbeat, plus a little slack, so a socket
// that answers protocol pings has been considered for idle termination twice.
const HEARTBEATS = 52_000
const BURST = 8

const socketServers: WebSocketServer[] = []
const originalEmit = WebSocketServer.prototype.emit
WebSocketServer.prototype.emit = function (this: WebSocketServer, event: string | symbol, ...args: unknown[]) {
  if (event === 'connection' && !socketServers.includes(this)) socketServers.push(this)
  return originalEmit.apply(this, [event, ...args] as [string | symbol, ...unknown[]])
} as typeof WebSocketServer.prototype.emit

class Client {
  ws: WebSocket
  queue: ServerMsg[] = []
  private waiters: (() => void)[] = []
  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.on('error', () => {})
    this.ws.on('message', (data) => {
      this.queue.push(JSON.parse(String(data)) as ServerMsg)
      this.waiters.splice(0).forEach((wake) => wake())
    })
  }
  open() {
    return new Promise<void>((resolve, reject) => {
      this.ws.once('open', () => resolve())
      this.ws.once('error', () => reject(new Error('socket closed before open')))
    })
  }
  send(message: ClientMsg) {
    this.ws.send(JSON.stringify(message))
  }
  next<T extends ServerMsg['t']>(type: T, ms = 2_000): Promise<Extract<ServerMsg, { t: T }> | null> {
    const ready = async (): Promise<Extract<ServerMsg, { t: T }>> => {
      for (;;) {
        const index = this.queue.findIndex((message) => message.t === type)
        if (index >= 0) return this.queue.splice(0, index + 1)[index] as Extract<ServerMsg, { t: T }>
        await new Promise<void>((resolve) => this.waiters.push(resolve))
      }
    }
    return Promise.race([
      ready(),
      new Promise<null>((resolve) => this.ws.once('close', () => resolve(null))),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
    ])
  }
}

interface DeflateExt {
  _deflate: object | null
  _inflate: object | null
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function server() {
  const wss = socketServers[0]
  if (!wss) throw new Error('match server did not open a WebSocket server')
  return wss
}

/** Open sockets that are not sitting in a seat and still own a zlib context. */
function unseatedCompression(app: ReturnType<typeof createApp>, wss: WebSocketServer) {
  const seated = new Set<WebSocket>()
  for (const room of app.rooms.rooms.values()) {
    for (const seat of room.seats) if (seat?.ws) seated.add(seat.ws)
  }
  let holding = 0
  for (const ws of wss.clients) {
    if (ws.readyState !== WebSocket.OPEN || seated.has(ws)) continue
    const ext = (ws as WebSocket & { _extensions?: Record<string, DeflateExt> })._extensions?.['permessage-deflate']
    if (ext && (ext._deflate !== null || ext._inflate !== null)) holding++
  }
  return holding
}

const app = createApp('/nonexistent')
let url = ''

beforeAll(async () => {
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  url = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`
})

afterAll(() => {
  WebSocketServer.prototype.emit = originalEmit
  return app.close()
})

it(
  'does not keep permessage-deflate state on sockets that have left a match or never joined',
  async () => {
    const host = new Client(url)
    const guest = new Client(url)
    const extras: Client[] = []
    try {
      await Promise.all([host.open(), guest.open()])
      host.send({ t: 'create', name: 'Ann', options: DEFAULT_OPTIONS })
      const created = await host.next('joined')
      if (!created) throw new Error('host did not receive a room')
      guest.send({ t: 'join', code: created.code, name: 'Bob' })
      const joined = await guest.next('joined')
      if (!joined) throw new Error('guest did not receive a seat')
      host.send({ t: 'start', quick: true })
      const started = await guest.next('state')
      if (!started?.state) throw new Error('match did not start')
      guest.send({ t: 'leave' })

      for (let i = 0; i < BURST; i++) {
        const client = new Client(url)
        extras.push(client)
        await client.open()
        // Application ping is a data frame, so the negotiated extension compresses it.
        client.send({ t: 'ping' })
        await client.next('pong')
        client.send({ t: 'join', code: created.code, name: 'Bob', token: joined.token })
        await client.next('joined')
        client.send({ t: 'leave' })
        await delay(20)
      }

      for (let i = 0; i < BURST; i++) {
        const client = new Client(url)
        extras.push(client)
        await client.open()
        client.send({ t: 'ping' })
        await client.next('pong')
      }

      // Clients answer WebSocket pings themselves. This wait crosses two heartbeats.
      await delay(HEARTBEATS)
      expect(unseatedCompression(app, server())).toBe(0)
    } finally {
      for (const client of [host, guest, ...extras]) client.ws.close()
    }
  },
  HEARTBEATS + 20_000,
)
