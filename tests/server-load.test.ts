import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type AddressInfo } from 'node:net'
import { performance } from 'node:perf_hooks'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { DEFAULT_OPTIONS } from '../src/shared/game'
import type { ClientMsg, ServerMsg, Snapshot } from '../src/shared/protocol'

/** A ping this slow means another match is stuck behind a batch of shot simulations. */
const MAX_PEER_PING_MS = 300

class Client {
  ws: WebSocket
  queue: ServerMsg[] = []
  waiters: (() => void)[] = []
  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.on('message', (d) => {
      this.queue.push(JSON.parse(String(d)) as ServerMsg)
      this.waiters.splice(0).forEach((w) => w())
    })
  }
  open() {
    return new Promise<void>((resolve, reject) => {
      this.ws.once('open', () => resolve())
      this.ws.once('error', reject)
    })
  }
  send(m: ClientMsg) {
    this.ws.send(JSON.stringify(m))
  }
  async next<T extends ServerMsg['t']>(t: T, ms = 8000): Promise<Extract<ServerMsg, { t: T }>> {
    const msg = await this.nextOf([t], ms)
    return msg as Extract<ServerMsg, { t: T }>
  }
  async nextOf(types: ServerMsg['t'][], ms = 8000): Promise<ServerMsg> {
    const start = Date.now()
    for (;;) {
      const i = this.queue.findIndex((m) => types.includes(m.t))
      if (i >= 0) return this.queue.splice(0, i + 1)[i]
      if (Date.now() - start > ms) throw new Error(`timed out waiting for ${types.join(' or ')}`)
      await Promise.race([
        new Promise<void>((resolve) => this.waiters.push(resolve)),
        new Promise<void>((resolve) => setTimeout(resolve, 20)),
      ])
    }
  }
  close() {
    this.ws.close()
  }
}

function freePort() {
  return new Promise<number>((resolve) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      server.close(() => resolve(port))
    })
  })
}

const OPTIONS = { ...DEFAULT_OPTIONS, wind: false, randomWind: false, variety: false, terrain: 'flats' as const }

describe('online match server under shot load', () => {
  let child: ChildProcess
  let base = ''
  const sockets: Client[] = []

  beforeAll(async () => {
    const port = await freePort()
    base = `127.0.0.1:${port}`
    child = spawn('npx', ['tsx', 'src/server/main.ts'], {
      env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), STATIC_DIR: '/nonexistent' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const deadline = Date.now() + 15000
    let last = ''
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://${base}/health`)
        if (res.ok) return
        last = String(res.status)
      } catch (err) {
        last = err instanceof Error ? err.message : String(err)
      }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw new Error(`match server did not start (${last})`)
  }, 20000)

  afterAll(async () => {
    for (const socket of sockets) socket.close()
    child?.kill('SIGTERM')
    await new Promise((resolve) => child?.once('exit', resolve))
  })

  it('answers other players while many rooms fire together', async () => {
    const peer = new Client(`ws://${base}/ws`)
    sockets.push(peer)
    await peer.open()
    peer.send({ t: 'create', name: 'Sam', options: OPTIONS })
    await peer.next('joined')
    const idleStarted = performance.now()
    peer.send({ t: 'ping' })
    await peer.next('pong')
    expect(performance.now() - idleStarted).toBeLessThan(MAX_PEER_PING_MS)

    const rooms = await openRooms(250, sockets, base)
    const samples: number[] = []
    let stop = false
    const watcher = (async () => {
      while (!stop) {
        const started = performance.now()
        peer.send({ t: 'ping' })
        await peer.next('pong', 5000)
        samples.push(performance.now() - started)
        const res = await fetch(`http://${base}/health`)
        expect(res.ok).toBe(true)
        await res.arrayBuffer()
        await new Promise((resolve) => setTimeout(resolve, 40))
      }
    })()

    try {
      for (let n = 0; n < 4; n++) await fireWave(rooms, (n % 2) as 0 | 1)
      if (rooms.length) await finishAndRematch(rooms[0])
    } finally {
      stop = true
      await watcher
    }

    expect(samples.length).toBeGreaterThan(0)
    const worst = Math.max(...samples)
    expect(worst, `${rooms.length} rooms firing together, slowest bystander round trip was ${worst.toFixed(0)}ms`).toBeLessThan(MAX_PEER_PING_MS)
  }, 30000)
})

async function openRooms(count: number, sockets: Client[], base: string) {
  const rooms: { a: Client; b: Client; state: Snapshot }[] = []
  for (let i = 0; i < count; i++) {
    const a = new Client(`ws://${base}/ws`)
    const b = new Client(`ws://${base}/ws`)
    sockets.push(a, b)
    await Promise.all([a.open(), b.open()])
    a.send({ t: 'create', name: 'Ann', options: OPTIONS })
    const created = await a.nextOf(['joined', 'error'], 2000)
    if (created.t !== 'joined') break
    b.send({ t: 'join', code: created.code, name: 'Bob' })
    const joined = await b.nextOf(['joined', 'error'], 2000)
    if (joined.t !== 'joined') break
    a.send({ t: 'start', quick: true })
    const started = await a.nextOf(['state', 'error'], 2000)
    if (started.t !== 'state') break
    await b.next('state')
    rooms.push({ a, b, state: started.state })
  }
  return rooms
}

async function fireWave(rooms: { a: Client; b: Client; state: Snapshot }[], seat: 0 | 1) {
  const pending = rooms.map(async (room) => {
    if (room.state.over || room.state.turn !== seat) return
    const who = seat === 0 ? room.a : room.b
    const weapon = room.state.tanks[seat].weapons[0]
    who.send({ t: 'fire', shots: room.state.shots, shot: { weapon, angle: seat === 0 ? 42 : 138, power: 28 } })
    const [fromA, fromB] = await Promise.all([room.a.next('shot'), room.b.next('shot')])
    room.state = fromA.state.shots >= fromB.state.shots ? fromA.state : fromB.state
  })
  await Promise.all(pending)
}

async function finishAndRematch(room: { a: Client; b: Client; state: Snapshot }) {
  while (!room.state.over) {
    const seat = room.state.turn
    const who = seat === 0 ? room.a : room.b
    const weapon = room.state.tanks[seat].weapons[0]
    who.send({ t: 'fire', shots: room.state.shots, shot: { weapon, angle: seat === 0 ? 30 : 150, power: 15 } })
    const shot = await who.next('shot')
    room.state = shot.state
  }
  room.a.send({ t: 'rematch' })
  room.b.send({ t: 'rematch' })
  const next = await room.a.next('state')
  await room.b.next('state')
  expect(next.state.shots).toBe(0)
  expect(next.state.over).toBe(false)
}
