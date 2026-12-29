import { mkdtempSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { createApp } from '../src/server/app'
import { DEFAULT_OPTIONS } from '../src/shared/game'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'

/**
 * Security property: someone with no account must not be able to stall the
 * game server for everyone else. The server has a single event loop. A fire
 * runs the whole shot, including a straight-up volley that is not removed
 * when it leaves the top of the map, before any other socket is served.
 * Opening another connection gets a fresh message budget, so one client can
 * stack those shots.
 *
 * The bound is well above an idle probe and well below a stacked burst. A fix
 * can take the work off the loop, make a shot too cheap to pile up, or refuse
 * the extra connections or messages.
 */

const ATTACK_ROOMS = 12

class Conn {
  readonly ws: WebSocket
  private inbox: ServerMsg[] = []
  private waiters: (() => void)[] = []

  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.on('message', (data) => {
      this.inbox.push(JSON.parse(String(data)) as ServerMsg)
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

  async next(pred: (message: ServerMsg) => boolean, timeoutMs = 4000): Promise<ServerMsg> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const index = this.inbox.findIndex(pred)
      if (index >= 0) return this.inbox.splice(index, 1)[0]
      if (Date.now() >= deadline) throw new Error(`timeout waiting for ${this.inbox.map((m) => m.t).join(',')}`)
      await new Promise<void>((resolve) => this.waiters.push(resolve))
    }
  }
}

interface Match {
  host: Conn
  guest: Conn
  shots: number
}

function refused(message: ServerMsg | undefined): boolean {
  return message?.t === 'error'
}

async function openMatch(url: string): Promise<{ kind: 'ready'; match: Match } | { kind: 'refused' }> {
  const host = new Conn(url)
  const guest = new Conn(url)
  await Promise.all([host.open(), guest.open()])
  host.send({
    t: 'create',
    name: 'Host',
    options: { ...DEFAULT_OPTIONS, packs: ['magic'], wind: false, terrain: 'flats' },
  })
  const created = await host.next((m) => m.t === 'joined' || m.t === 'error')
  if (refused(created) || created.t !== 'joined') {
    host.ws.close()
    guest.ws.close()
    return { kind: 'refused' }
  }
  guest.send({ t: 'join', code: created.code, name: 'Guest' })
  const joined = await guest.next((m) => m.t === 'joined' || m.t === 'error')
  if (refused(joined) || joined.t !== 'joined') {
    host.ws.close()
    guest.ws.close()
    return { kind: 'refused' }
  }
  host.send({ t: 'start', quick: false })
  const started = await host.next((m) => (m.t === 'room' && m.room.phase === 'draft') || m.t === 'error')
  if (started.t !== 'room') {
    host.ws.close()
    guest.ws.close()
    return { kind: 'refused' }
  }
  let state: Extract<ServerMsg, { t: 'state' }> | null = null
  let draft = started.room
  while (draft.phase === 'draft' && draft.draft) {
    const pool = draft.draft.pool
    const turn = draft.draft.turn
    const weapon = turn === 0 && pool.includes('railgun') ? 'railgun' : pool[0]
    const seat = turn === 0 ? host : guest
    seat.send({ t: 'pick', weapon })
    const update = await host.next(
      (m) =>
        m.t === 'error' ||
        m.t === 'state' ||
        (m.t === 'room' && !!m.room.draft && m.room.draft.pool.length < pool.length),
    )
    if (update.t === 'error') {
      host.ws.close()
      guest.ws.close()
      return { kind: 'refused' }
    }
    if (update.t === 'state') {
      state = update
      break
    }
    if (update.t !== 'room') throw new Error('unexpected draft reply')
    draft = update.room
  }
  if (!state) throw new Error('match did not start')
  if (!state.state.tanks[0].weapons.includes('railgun')) {
    throw new Error('host was not dealt the straight-line weapon the attack fires')
  }
  return { kind: 'ready', match: { host, guest, shots: state.state.shots } }
}

describe('online shot load', () => {
  const staticDir = mkdtempSync(join(tmpdir(), 'pocket-tanks-'))
  writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>Pocket Tanks</title>')
  const app = createApp(staticDir)
  let base = ''

  beforeAll(async () => {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
    base = `127.0.0.1:${(app.server.address() as AddressInfo).port}`
  })

  afterAll(() => app.close())

  it('keeps the server responsive while unauthenticated clients fire', async () => {
    const url = `ws://${base}/ws`
    const matches: Match[] = []
    for (let i = 0; i < ATTACK_ROOMS; i++) {
      const opened = await openMatch(url)
      if (opened.kind === 'refused') break
      matches.push(opened.match)
    }

    const bystander = new Conn(url)
    await bystander.open()

    const idleHealthStarted = performance.now()
    const idleHealth = await fetch(`http://${base}/health`)
    const idleHealthMs = performance.now() - idleHealthStarted
    const idlePageStarted = performance.now()
    const idlePage = await fetch(`http://${base}/`)
    const idlePageMs = performance.now() - idlePageStarted
    const idlePingStarted = performance.now()
    bystander.send({ t: 'ping' })
    await bystander.next((m) => m.t === 'pong')
    const idlePingMs = performance.now() - idlePingStarted
    expect(idleHealth.status).toBe(200)
    expect(await idleHealth.json()).toEqual({ ok: true })
    expect(idlePage.status).toBe(200)
    expect(Math.max(idleHealthMs, idlePageMs, idlePingMs)).toBeLessThan(500)

    const bound = Math.max(100, Math.max(idleHealthMs, idlePageMs, idlePingMs) * 4)
    if (matches.length === 0) return

    const results = matches.map((match) => match.host.next((m) => m.t === 'shot' || m.t === 'error'))
    const loop = monitorEventLoopDelay({ resolution: 20 })
    loop.enable()
    for (const match of matches) {
      match.host.send({
        t: 'fire',
        shot: { weapon: 'railgun', angle: 90, power: 100 },
        shots: match.shots,
      })
    }
    // Let the fires reach the sockets before the probes, without handling them.
    const holdUntil = performance.now() + 30
    while (performance.now() < holdUntil) {}

    const started = performance.now()
    const healthP = fetch(`http://${base}/health`).then(async (res) => ({
      status: res.status,
      ms: performance.now() - started,
    }))
    const pageP = fetch(`http://${base}/`).then(async (res) => ({
      status: res.status,
      ms: performance.now() - started,
    }))
    const pingP = (async () => {
      bystander.send({ t: 'ping' })
      await bystander.next((m) => m.t === 'pong')
      return performance.now() - started
    })()
    const timerP = new Promise<number>((resolve) => setTimeout(() => resolve(performance.now() - started), 20))

    const [health, page, pingMs, timerMs] = await Promise.all([healthP, pageP, pingP, timerP])
    loop.disable()
    const loopMs = loop.max / 1e6
    const replies = await Promise.race([
      Promise.all(results),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
    ])
    const accepted = replies?.filter((m) => m.t === 'shot').length ?? 0
    const detail = `${accepted}/${matches.length} shots accepted, health ${health.ms.toFixed(0)}ms, page ${page.ms.toFixed(0)}ms, ping ${pingMs.toFixed(0)}ms, timer ${timerMs.toFixed(0)}ms, loop ${loopMs.toFixed(0)}ms, bound ${bound.toFixed(0)}ms`

    expect(health.status, detail).toBe(200)
    expect(page.status, detail).toBe(200)
    // The health and page requests above can win the race and finish before the
    // burst is read. The loop delay is how long a request that arrives during
    // the burst waits, and the ping is another client waiting on the same loop.
    expect(loopMs, detail).toBeLessThan(bound)
    expect(pingMs, detail).toBeLessThan(bound)
    expect(timerMs, detail).toBeLessThan(bound)

    for (const match of matches) {
      match.host.ws.close()
      match.guest.ws.close()
    }
    bystander.ws.close()
  }, 20_000)
})
