import { randomBytes, randomInt } from 'node:crypto'
import type { WebSocket } from 'ws'
import { createDraft, createGame, draftDone, freshSeed, draftPick, draftRandom, moveTank, sanitizeOptions, snapshot, stateHash, validateShot, type Draft, type GameState, type MatchOptions } from '../shared/game'
import { CODE_ALPHABET, cleanCode, cleanName, type ClientMsg, type RoomInfo, type RoomPhase, type ServerMsg } from '../shared/protocol'
import { playShot } from '../shared/sim'
import { isWeapon } from '../shared/weapons'

interface Seat {
  name: string
  token: string
  ws: WebSocket | null
  rematch: boolean
}

interface Room {
  code: string
  phase: RoomPhase
  options: MatchOptions
  seats: [Seat | null, Seat | null]
  draft: Draft | null
  game: GameState | null
  quick: boolean
  redraft: boolean
  touched: number
}

interface Conn {
  ws: WebSocket
  room: Room | null
  seat: 0 | 1
}

const ROOM_TTL = 6 * 60 * 60 * 1000
const MAX_ROOMS = 500

function send(ws: WebSocket | null, msg: ServerMsg) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg))
}

export class RoomManager {
  readonly rooms = new Map<string, Room>()
  private sweeper = setInterval(() => this.sweep(), 60_000)

  constructor() {
    this.sweeper.unref()
  }

  close() {
    clearInterval(this.sweeper)
  }

  private sweep() {
    const now = Date.now()
    for (const [code, r] of this.rooms) {
      const live = r.seats.some((s) => s?.ws)
      if (!live && now - r.touched > ROOM_TTL) this.rooms.delete(code)
    }
  }

  attach(ws: WebSocket) {
    const c: Conn = { ws, room: null, seat: 0 }
    let budget = 60
    let last = Date.now()
    ws.on('message', (raw) => {
      const now = Date.now()
      budget = Math.min(60, budget + ((now - last) / 1000) * 30)
      last = now
      if (--budget < 0) {
        // Tell a client whose shot was dropped so it does not wait forever.
        if (String(raw).startsWith('{"t":"fire"')) send(ws, { t: 'error', message: 'Slow down and try again' })
        return
      }
      let msg: ClientMsg
      try {
        msg = JSON.parse(String(raw))
      } catch {
        return send(ws, { t: 'error', message: 'Bad message' })
      }
      if (!msg || typeof msg !== 'object') return
      try {
        this.handle(c, msg)
      } catch (err) {
        console.error(err)
        send(ws, { t: 'error', message: 'Server error' })
      }
    })
    ws.on('close', () => this.detach(c))
    ws.on('error', () => this.detach(c))
  }

  private detach(c: Conn) {
    const r = c.room
    if (!r) return
    const s = r.seats[c.seat]
    if (s && s.ws === c.ws) {
      s.ws = null
      r.touched = Date.now()
      this.broadcast(r, { t: 'room', room: this.info(r) })
    }
    c.room = null
  }

  private info(r: Room): RoomInfo {
    const seat = (s: Seat | null) => (s ? { name: s.name, connected: !!s.ws, rematch: s.rematch } : null)
    return { code: r.code, phase: r.phase, options: r.options, seats: [seat(r.seats[0]), seat(r.seats[1])], draft: r.draft, quick: r.quick }
  }

  private broadcast(r: Room, msg: ServerMsg, except?: 0 | 1) {
    const data = JSON.stringify(msg)
    r.seats.forEach((s, i) => {
      if (i !== except && s?.ws && s.ws.readyState === s.ws.OPEN) s.ws.send(data)
    })
  }

  private seatAt(c: Conn, r: Room, i: 0 | 1) {
    if (c.room && c.room !== r) this.detach(c)
    const s = r.seats[i]!
    if (s.ws && s.ws !== c.ws) {
      send(s.ws, { t: 'error', message: 'This seat was opened in another tab.', fatal: true })
      s.ws.close()
    }
    s.ws = c.ws
    c.room = r
    c.seat = i
    r.touched = Date.now()
    send(c.ws, { t: 'joined', code: r.code, seat: i, token: s.token, room: this.info(r), state: r.game ? snapshot(r.game) : null })
    this.broadcast(r, { t: 'room', room: this.info(r) }, i)
  }

  private newSeat(name: string): Seat {
    return { name, token: randomBytes(18).toString('base64url'), ws: null, rematch: false }
  }

  private begin(r: Room, quick: boolean) {
    const seed = freshSeed(r.options, () => randomInt(1, 2 ** 31), r.game?.seed)
    const avoid = r.game && r.draft ? [...r.draft.picks[0], ...r.draft.picks[1]] : []
    r.quick = quick
    r.redraft = false
    r.draft = createDraft(seed, r.options.packs, avoid)
    r.game = null
    for (const s of r.seats) if (s) s.rematch = false
    if (quick) {
      draftRandom(r.draft)
      this.startGame(r)
    } else {
      r.phase = 'draft'
      this.broadcast(r, { t: 'room', room: this.info(r) })
    }
  }

  private startGame(r: Room) {
    const d = r.draft!
    r.game = createGame(d.seed, r.options, [r.seats[0]!.name, r.seats[1]!.name], d.picks)
    r.phase = 'playing'
    this.broadcast(r, { t: 'state', room: this.info(r), state: snapshot(r.game) })
  }

  private handle(c: Conn, m: ClientMsg) {
    const err = (message: string, fatal = false) => send(c.ws, { t: 'error', message, fatal })
    if (m.t === 'ping') return send(c.ws, { t: 'pong' })
    if (m.t === 'create') {
      if (this.rooms.size >= MAX_ROOMS) return err('Server is full, try again later.', true)
      let code = ''
      do code = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
      while (this.rooms.has(code))
      const r: Room = {
        code,
        phase: 'lobby',
        options: sanitizeOptions(m.options),
        seats: [this.newSeat(cleanName(m.name, 'Player 1')), null],
        draft: null,
        game: null,
        quick: false,
        redraft: false,
        touched: Date.now(),
      }
      this.rooms.set(code, r)
      return this.seatAt(c, r, 0)
    }
    if (m.t === 'join') {
      const r = this.rooms.get(cleanCode(String(m.code ?? '')))
      if (!r) return err('Room not found. Check the code and try again.', true)
      if (m.token) {
        const i = r.seats.findIndex((s) => s?.token === m.token)
        if (i >= 0) {
          const s = r.seats[i]!
          // A remembered token from storage only resumes a seat nobody is using.
          if (!m.resume || !s.ws || s.ws === c.ws) return this.seatAt(c, r, i as 0 | 1)
        }
      }
      if (r.seats[1]) return err('That room is already full.', true)
      r.seats[1] = this.newSeat(cleanName(m.name, 'Player 2'))
      return this.seatAt(c, r, 1)
    }

    const r = c.room
    if (!r || r.seats[c.seat]?.ws !== c.ws) return err('Not in a room')
    r.touched = Date.now()
    const me = r.seats[c.seat]!

    switch (m.t) {
      case 'options':
        if (c.seat !== 0 || r.phase !== 'lobby') return err('Only the host can change options in the lobby')
        r.options = sanitizeOptions(m.options)
        return this.broadcast(r, { t: 'room', room: this.info(r) })
      case 'start':
        if (c.seat !== 0 || r.phase !== 'lobby') return err('Only the host can start')
        if (!r.seats[1]) return err('Waiting for an opponent')
        return this.begin(r, m.quick === true)
      case 'pick': {
        if (r.phase !== 'draft' || !r.draft) return err('No draft in progress')
        if (r.draft.turn !== c.seat) return err('Not your pick')
        if (!isWeapon(m.weapon) || !draftPick(r.draft, m.weapon)) return err('Weapon unavailable')
        if (draftDone(r.draft)) return this.startGame(r)
        return this.broadcast(r, { t: 'room', room: this.info(r) })
      }
      case 'random': {
        if (r.phase !== 'draft' || !r.draft) return err('No draft in progress')
        if (r.draft.turn !== c.seat) return err('Not your pick')
        draftRandom(r.draft)
        return this.startGame(r)
      }
      case 'aim': {
        const g = r.game
        if (!g || r.phase !== 'playing' || g.turn !== c.seat) return
        if (!Number.isInteger(m.angle) || !Number.isInteger(m.power) || !isWeapon(m.weapon)) return
        if (m.angle < 0 || m.angle > 359 || m.power < 0 || m.power > 100) return
        return this.broadcast(r, { t: 'aim', seat: c.seat, angle: m.angle, power: m.power, weapon: m.weapon }, c.seat)
      }
      case 'move': {
        const g = r.game
        if (!g || r.phase !== 'playing' || g.turn !== c.seat || m.shots !== g.shots) return err('Not your turn')
        if (m.dir !== 1 && m.dir !== -1) return err('Bad move')
        if (!moveTank(g, m.dir)) return err("Can't move that way")
        return this.broadcast(r, { t: 'moved', seat: c.seat, dir: m.dir, state: snapshot(g) })
      }
      case 'fire': {
        const g = r.game
        if (!g || r.phase !== 'playing' || g.turn !== c.seat || m.shots !== g.shots) return err('Not your turn')
        const shot = { weapon: m.shot?.weapon, angle: m.shot?.angle, power: m.shot?.power }
        const problem = validateShot(g, shot)
        if (problem) return err(problem)
        const before = stateHash(g)
        playShot(g, shot)
        if (g.over) r.phase = 'over'
        return this.broadcast(r, { t: 'shot', seat: c.seat, shot, before, after: stateHash(g), state: snapshot(g), room: this.info(r) })
      }
      case 'rematch': {
        if (r.phase !== 'over') return err('Match is still running')
        me.rematch = true
        if (m.draft === true) r.redraft = true
        // A plain rematch starts at once with a fresh loadout; New Draft reopens the shop.
        if (r.seats.every((s) => s?.rematch)) return this.begin(r, !r.redraft)
        return this.broadcast(r, { t: 'room', room: this.info(r) })
      }
      case 'leave':
        this.detach(c)
        return
      default: {
        const never: never = m
        void never
        return err('Unknown message')
      }
    }
  }
}
