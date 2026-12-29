import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { createApp } from '../src/server/app'
import { DEFAULT_OPTIONS, restore, stateHash } from '../src/shared/game'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'
import { playShot } from '../src/shared/sim'

class Client {
  ws: WebSocket
  queue: ServerMsg[] = []
  waiters: (() => void)[] = []
  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.on('message', (d) => {
      this.queue.push(JSON.parse(String(d)))
      this.waiters.splice(0).forEach((w) => w())
    })
  }
  open() {
    return new Promise((r) => this.ws.once('open', r))
  }
  send(m: ClientMsg) {
    this.ws.send(JSON.stringify(m))
  }
  async next<T extends ServerMsg['t']>(t: T): Promise<Extract<ServerMsg, { t: T }>> {
    for (;;) {
      const i = this.queue.findIndex((m) => m.t === t)
      if (i >= 0) return this.queue.splice(0, i + 1)[i] as Extract<ServerMsg, { t: T }>
      await new Promise<void>((r) => this.waiters.push(r))
    }
  }
}

describe('server', () => {
  const app = createApp('/nonexistent')
  let base = ''
  beforeAll(async () => {
    await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r))
    base = `127.0.0.1:${(app.server.address() as AddressInfo).port}`
  })
  afterAll(() => app.close())

  it('answers health checks', async () => {
    const res = await fetch(`http://${base}/health`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })

  it('syncs draft, turns and reconnects', async () => {
    const a = new Client(`ws://${base}/ws`)
    const b = new Client(`ws://${base}/ws`)
    await Promise.all([a.open(), b.open()])
    a.send({ t: 'create', name: 'Ann', options: DEFAULT_OPTIONS })
    const ja = await a.next('joined')
    expect(ja.code).toHaveLength(4)
    b.send({ t: 'join', code: ja.code, name: 'Bob' })
    const jb = await b.next('joined')
    expect(jb.seat).toBe(1)

    a.send({ t: 'start', quick: false })
    let room = (await b.next('room')).room
    while (room.phase !== 'draft') room = (await b.next('room')).room
    const pool = room.draft!.pool
    b.send({ t: 'pick', weapon: pool[0] })
    expect((await b.next('error')).message).toMatch(/pick/)
    a.send({ t: 'pick', weapon: pool[0] })
    expect((await b.next('room')).room.draft!.turn).toBe(1)
    b.send({ t: 'random' })
    const sa = await a.next('state')
    const sb = await b.next('state')
    const local = restore(sb.state)
    expect(stateHash(local)).toBe(stateHash(restore(sa.state)))

    const shot = { weapon: local.tanks[0].weapons[0], angle: 45, power: 60 }
    b.send({ t: 'fire', shot, shots: 0 })
    expect((await b.next('error')).message).toMatch(/turn/)
    a.send({ t: 'fire', shot, shots: 0 })
    const m = await b.next('shot')
    expect(m.before).toBe(stateHash(local))
    playShot(local, m.shot)
    expect(stateHash(local)).toBe(m.after)
    expect(local.turn).toBe(1)

    b.ws.close()
    const b2 = new Client(`ws://${base}/ws`)
    await b2.open()
    b2.send({ t: 'join', code: ja.code, name: 'Bob', token: jb.token })
    const re = await b2.next('joined')
    expect(re.seat).toBe(1)
    expect(stateHash(restore(re.state!))).toBe(m.after)
    a.ws.close()
    b2.ws.close()
  })

  it('starts a rematch with a fresh loadout after a draft', async () => {
    const a = new Client(`ws://${base}/ws`)
    const b = new Client(`ws://${base}/ws`)
    await Promise.all([a.open(), b.open()])
    a.send({ t: 'create', name: 'Ann', options: DEFAULT_OPTIONS })
    const { code } = await a.next('joined')
    b.send({ t: 'join', code, name: 'Bob' })
    await b.next('joined')
    a.send({ t: 'start', quick: false })
    let room = (await a.next('room')).room
    while (room.phase !== 'draft') room = (await a.next('room')).room
    a.send({ t: 'random' })
    let st = (await a.next('state')).state
    const used = st.tanks.flatMap((t) => t.weapons)
    while (!st.over) {
      const who = st.turn === 0 ? a : b
      const t = st.tanks[st.turn]
      who.send({ t: 'fire', shots: st.shots, shot: { weapon: t.weapons[0], angle: t.angle, power: 20 } })
      st = (await a.next('shot')).state
    }
    a.send({ t: 'rematch' })
    b.send({ t: 'rematch' })
    const next = (await a.next('state')).state
    expect(next.seed).not.toBe(st.seed)
    const fresh = next.tanks.flatMap((t) => t.weapons)
    expect(fresh).toHaveLength(20)
    expect(fresh.some((id) => used.includes(id))).toBe(false)
    a.ws.close()
    b.ws.close()
  })
})
