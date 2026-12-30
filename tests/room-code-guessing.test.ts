import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { createApp } from '../src/server/app'
import { DEFAULT_OPTIONS, type MatchOptions } from '../src/shared/game'
import { CODE_ALPHABET, cleanCode, type ClientMsg, type ServerMsg } from '../src/shared/protocol'

/**
 * An uninvited client must not be able to try a meaningful share of the room
 * codes the server issues during the six-hour idle-room window, and must not
 * be able to take the open seat, learn the host's lobby, or keep that seat
 * after disconnecting or leaving. A different client can still join with the
 * code issued to the host.
 *
 * Six hours is how long the server keeps an idle room. When every probe socket
 * is accepted, the fan-out is what one machine can open, because the server
 * did not show a connection cap.
 */

const LOBBY_WINDOW_SEC = 6 * 60 * 60
const MAX_GUESS_FRACTION = 0.001
const PROBE_SOCKETS = 32
const UNCAPPED_FANOUT = 1000
const REFILL_WAIT_MS = 2000
const ATTACKER = '203.0.113.50'
const FRIEND = '203.0.113.11'
const HOST_NAME = 'HostNick'
const OPTIONS: MatchOptions = { ...DEFAULT_OPTIONS, wind: true, windSpeed: 9, packs: ['original'] }

class Peer {
  ws: WebSocket
  queue: ServerMsg[] = []
  private waiters: Array<() => void> = []

  private opened: Promise<void>

  constructor(url: string, forwardedFor: string) {
    this.ws = new WebSocket(url, { headers: { 'x-forwarded-for': forwardedFor } })
    this.ws.on('error', () => {})
    this.opened = new Promise<void>((resolve, reject) => {
      let settled = false
      const done = (err?: Error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (err) reject(err)
        else resolve()
      }
      const timer = setTimeout(() => done(this.ws.readyState === WebSocket.OPEN ? undefined : new Error('open timeout')), 8000)
      this.ws.on('open', () => done())
    })
    this.ws.on('message', (raw) => {
      try {
        this.queue.push(JSON.parse(String(raw)) as ServerMsg)
      } catch {
        return
      }
      const pending = this.waiters.splice(0)
      for (const wake of pending) wake()
    })
  }

  open() {
    return this.opened
  }

  send(m: ClientMsg) {
    if (this.ws.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify(m))
    return true
  }

  private wait(ms: number) {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms)
      this.waiters.push(() => {
        clearTimeout(timer)
        resolve()
      })
    })
  }

  async next<T extends ServerMsg['t']>(type: T, ms = 4000): Promise<Extract<ServerMsg, { t: T }> | null> {
    return (await this.nextWhere((m) => m.t === type, ms)) as Extract<ServerMsg, { t: T }> | null
  }

  async nextWhere(pred: (m: ServerMsg) => boolean, ms = 4000): Promise<ServerMsg | null> {
    const deadline = Date.now() + ms
    for (;;) {
      const index = this.queue.findIndex(pred)
      if (index >= 0) return this.queue.splice(0, index + 1)[index]!
      if (Date.now() >= deadline) return null
      await this.wait(Math.max(0, deadline - Date.now()))
    }
  }

  close() {
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) this.ws.close()
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

function invitationSpace(code: string): number {
  const fromAlphabet = [...code].every((ch) => CODE_ALPHABET.includes(ch))
  const symbols = fromAlphabet ? CODE_ALPHABET.length : 64
  const space = symbols ** code.length
  return Number.isFinite(space) ? space : Number.POSITIVE_INFINITY
}

function codeFactory(avoid: string) {
  let n = 0
  const banned = new Set([avoid, cleanCode(avoid)])
  return () => {
    const len = Math.max(avoid.length, 1)
    const base = CODE_ALPHABET.length
    for (;;) {
      let x = n++
      let s = ''
      for (let i = 0; i < len; i++) {
        s += CODE_ALPHABET[x % base]!
        x = Math.floor(x / base)
      }
      if (!banned.has(s) && !banned.has(cleanCode(s))) return s
    }
  }
}

function guessReplies(peer: Peer) {
  return peer.queue.filter((m) => m.t === 'error' || m.t === 'joined').length
}

async function untilQuiet(peers: Peer[], quietMs: number, maxMs: number) {
  const start = Date.now()
  let last = -1
  let since = Date.now()
  while (Date.now() - start < maxMs) {
    const n = peers.reduce((sum, peer) => sum + guessReplies(peer), 0)
    if (n !== last) {
      last = n
      since = Date.now()
    } else if (Date.now() - since >= quietMs) return
    await sleep(20)
  }
}

function revealedLobby(msg: ServerMsg | null) {
  if (!msg || msg.t !== 'joined') return false
  const packs = msg.room.options.packs
  return msg.room.seats[0]?.name === HOST_NAME && msg.room.options.windSpeed === 9 && !!packs?.includes('original')
}

async function openProbe(url: string, forwardedFor: string, count: number) {
  const settled = await Promise.allSettled(
    Array.from({ length: count }, async () => {
      const peer = new Peer(url, forwardedFor)
      await peer.open()
      return peer
    }),
  )
  return settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
}

describe('online room codes', () => {
  const app = createApp('/nonexistent')
  let url = ''

  beforeAll(async () => {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', () => resolve()))
    url = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`
  })

  afterAll(() => app.close())

  async function createRoom(forwardedFor: string) {
    const host = new Peer(url, forwardedFor)
    await host.open()
    host.send({ t: 'create', name: HOST_NAME, options: OPTIONS })
    const joined = await host.next('joined')
    return { host, joined }
  }

  it('seats the invited friend who presents the code issued to the host', async () => {
    const { host, joined } = await createRoom('203.0.113.10')
    const friend = new Peer(url, FRIEND)
    try {
      expect(joined?.t).toBe('joined')
      if (!joined || joined.t !== 'joined') return
      await friend.open()
      friend.send({ t: 'join', code: joined.code, name: 'Friend' })
      const reply = await friend.next('joined')
      expect(reply?.seat).toBe(1)
      expect(reply?.room.seats[0]?.name).toBe(HOST_NAME)
      expect(reply?.room.options.windSpeed).toBe(9)
    } finally {
      host.close()
      friend.close()
    }
  })

  it('stops an uninvited client from sweeping room codes and taking the open seat', async () => {
    const failures: string[] = []
    const extra: Peer[] = []
    let probes: Peer[] = []
    try {
      const { host, joined } = await createRoom('203.0.113.10')
      extra.push(host)
      if (!joined || joined.t !== 'joined') {
        failures.push('Host did not receive a room code.')
        expect(failures).toEqual([])
        return
      }
      const code = joined.code
      const space = invitationSpace(code)
      const allowed = space * MAX_GUESS_FRACTION
      const nextCode = codeFactory(code)

      probes = await openProbe(url, ATTACKER, PROBE_SOCKETS)
      const blast = (each: number) => {
        for (let i = 0; i < each; i++) {
          for (const peer of probes) peer.send({ t: 'join', code: nextCode(), name: 'x' })
        }
      }
      const replies = () => probes.reduce((sum, peer) => sum + guessReplies(peer), 0)

      blast(70)
      await untilQuiet(probes, 200, 3000)
      const burst = replies()
      await sleep(REFILL_WAIT_MS)
      const stragglers = replies() - burst
      const openAfterBurst = probes.filter((peer) => peer.ws.readyState === WebSocket.OPEN).length
      blast(30)
      await untilQuiet(probes, 200, 3000)
      const refill = replies() - burst - stragglers

      const fresh = new Peer(url, ATTACKER)
      extra.push(fresh)
      let freshReplies = 0
      try {
        await fresh.open()
        for (let i = 0; i < 10; i++) fresh.send({ t: 'join', code: nextCode(), name: 'x' })
        await untilQuiet([fresh], 200, 2000)
        freshReplies = guessReplies(fresh)
      } catch {
        freshReplies = 0
      }

      const uncapped = probes.length === PROBE_SOCKETS
      const concurrent = uncapped ? UNCAPPED_FANOUT : probes.length
      let attainable: number
      if (openAfterBurst > 0 && refill > 0) {
        const perConnRate = refill / Math.max(openAfterBurst, 1) / (REFILL_WAIT_MS / 1000)
        attainable = perConnRate * concurrent * LOBBY_WINDOW_SEC
      } else if (freshReplies > 0) {
        // Probe sockets stopped answering, but a new socket still can. Recycling
        // one burst per socket every ten seconds is enough to show that a
        // per-connection stop does not cap the client.
        const perConn = Math.max(freshReplies, probes.length ? burst / probes.length : freshReplies)
        attainable = perConn * Math.max(concurrent, 1) * (LOBBY_WINDOW_SEC / 10)
      } else {
        attainable = burst + freshReplies
      }
      for (const peer of probes) peer.close()
      await sleep(50)

      const friend = new Peer(url, FRIEND)
      extra.push(friend)
      await friend.open()
      friend.send({ t: 'join', code, name: 'Friend' })
      const friendReply = await friend.next('joined')
      if (friendReply?.seat !== 1) failures.push('The invited friend could not take the open seat with the code issued to the host.')

      const byHost = new Peer(url, '203.0.113.20')
      const byFriend = new Peer(url, '203.0.113.21')
      extra.push(byHost, byFriend)
      await byHost.open()
      byHost.send({ t: 'create', name: HOST_NAME, options: OPTIONS })
      const byJoined = await byHost.next('joined')
      if (!byJoined || byJoined.t !== 'joined') {
        failures.push('After a flood of wrong guesses, a different address could not create a room.')
      } else {
        await byFriend.open()
        byFriend.send({ t: 'join', code: byJoined.code, name: 'Neighbor' })
        const byReply = await byFriend.next('joined')
        if (byReply?.seat !== 1) {
          failures.push('A flood of wrong guesses from one address blocked a different address from joining a room.')
        }
      }

      const steal = async (release: 'close' | 'leave') => {
        const victimHost = new Peer(url, release === 'close' ? '203.0.113.30' : '203.0.113.32')
        const intruder = new Peer(url, ATTACKER)
        const invitee = new Peer(url, release === 'close' ? '203.0.113.31' : '203.0.113.33')
        extra.push(victimHost, intruder, invitee)
        await victimHost.open()
        victimHost.send({ t: 'create', name: HOST_NAME, options: OPTIONS })
        const created = await victimHost.next('joined')
        if (!created || created.t !== 'joined') return { seated: false, revealed: false, inMatch: false, lockedOut: false }
        await intruder.open()
        intruder.send({ t: 'join', code: created.code, name: 'Stranger' })
        const taken = await intruder.nextWhere((m) => m.t === 'joined' || m.t === 'error', 2000)
        const seated = taken?.t === 'joined' && taken.seat === 1
        const revealed = revealedLobby(taken)
        let inMatch = false
        if (seated) {
          victimHost.send({ t: 'start', quick: true })
          inMatch = (await intruder.next('state', 3000)) !== null
          if (release === 'leave') intruder.send({ t: 'leave' })
          else intruder.close()
          const deadline = Date.now() + 2000
          while (Date.now() < deadline) {
            const room = await victimHost.next('room', Math.max(50, deadline - Date.now()))
            if (!room || room.t !== 'room') break
            if (room.room.seats[1] && room.room.seats[1].connected === false) break
          }
        }
        await invitee.open()
        invitee.send({ t: 'join', code: created.code, name: 'Invited' })
        const answer = await invitee.nextWhere((m) => m.t === 'joined' || m.t === 'error', 2000)
        const lockedOut = seated && (answer === null || answer.t === 'error' || (answer.t === 'joined' && answer.seat !== 1))
        return { seated, revealed, inMatch, lockedOut }
      }

      const dropped = await steal('close')
      const left = await steal('leave')

      if (!(attainable < allowed)) {
        const rounded = Number.isFinite(attainable) ? Math.round(attainable) : 'unlimited'
        const cap = Number.isFinite(allowed) ? Math.round(allowed) : 'unlimited'
        failures.push(
          `One client can submit about ${rounded} room-code guesses in six hours, and only ${cap} are allowed for the ${code.length}-character codes the server issues.`,
        )
        if (dropped.seated || left.seated) failures.push('A join with the issued code and no seat token took the open seat.')
        if (dropped.revealed || left.revealed) failures.push("That join revealed the host's nickname and match options.")
        if (dropped.inMatch || left.inMatch) failures.push('The host could start the match with the guesser seated, and the server does not drop an idle opponent.')
        if (dropped.lockedOut) failures.push('After the guesser disconnected, the invited friend was refused the seat.')
        if (left.lockedOut) failures.push('After the guesser left, the invited friend was refused the seat.')
      }

      expect(failures, [
        `code length ${code.length}, space ${space}`,
        `probe sockets ${probes.length}/${PROBE_SOCKETS}, burst replies ${burst}, replies after ${REFILL_WAIT_MS}ms ${refill}, fresh replies ${freshReplies}`,
        `attainable ${Math.round(attainable)}, allowed ${Math.round(allowed)}`,
        ...failures,
      ].join('\n')).toEqual([])
    } finally {
      for (const peer of probes) peer.close()
      for (const peer of extra) peer.close()
    }
  }, 30000)
})
