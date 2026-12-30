import { restore, type MatchOptions } from '../shared/game'
import type { ClientMsg, RoomInfo, ServerMsg } from '../shared/protocol'
import { MatchController } from './controller'

const key = (code: string) => `craterfall-room-${code}`

export class OnlineSession {
  room: RoomInfo | null = null
  seat: 0 | 1 = 0
  code = ''
  connected = false
  error = ''
  fatal = false
  match: MatchController | null = null
  private ws: WebSocket | null = null
  private closed = false
  private retry = 0
  private timer: number | null = null
  private ping: number | null = null
  private listeners = new Set<() => void>()
  version = 0

  constructor(private name: string, private init: { create?: MatchOptions; code?: string }) {
    this.code = init.code ?? ''
    this.connect()
    document.addEventListener('visibilitychange', this.onVisible)
    window.addEventListener('online', this.onVisible)
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  getVersion = () => this.version
  private changed() {
    this.version++
    for (const l of this.listeners) l()
  }

  private onVisible = () => {
    if (document.hidden) {
      this.match?.skip()
      return
    }
    if (!this.closed && !this.fatal && (!this.ws || this.ws.readyState > WebSocket.OPEN)) {
      this.retry = 0
      this.connect()
    } else this.send({ t: 'ping' })
  }

  private connect() {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${proto}://${location.host}/ws`)
    this.ws = ws
    ws.onopen = () => {
      this.retry = 0
      if (this.code) {
        const own = sessionStorage.getItem(key(this.code))
        const saved = localStorage.getItem(key(this.code))
        this.send({ t: 'join', code: this.code, name: this.name, token: own ?? saved ?? undefined, resume: !own && !!saved })
      } else if (this.init.create) this.send({ t: 'create', name: this.name, options: this.init.create })
      this.ping = window.setInterval(() => this.send({ t: 'ping' }), 20000)
    }
    ws.onmessage = (ev) => this.handle(JSON.parse(ev.data) as ServerMsg)
    ws.onclose = () => {
      if (this.ping !== null) clearInterval(this.ping)
      this.ping = null
      this.connected = false
      this.changed()
      if (this.closed || this.fatal) return
      if (!this.code) {
        this.fatal = true
        this.error = 'Could not reach the game server.'
        this.changed()
        return
      }
      const delay = Math.min(5000, 400 * 2 ** this.retry++)
      this.timer = window.setTimeout(() => this.connect(), delay)
    }
  }

  send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m))
  }

  private ensureMatch(state: Parameters<typeof restore>[0]) {
    const s = restore(state)
    if (this.match) {
      this.match.replace(s)
      return
    }
    this.match = new MatchController(s, null, {
      seat: this.seat,
      fire: (shot, shots) => {
        if (this.ws?.readyState !== WebSocket.OPEN) return this.match?.reject('Reconnecting. Try again in a moment.')
        this.send({ t: 'fire', shot, shots })
      },
      move: (dir, shots) => this.send({ t: 'move', dir, shots }),
      aim: (angle, power, weapon) => this.send({ t: 'aim', angle, power, weapon }),
    })
  }

  private handle(m: ServerMsg) {
    switch (m.t) {
      case 'joined':
        this.code = m.code
        this.seat = m.seat
        this.room = m.room
        this.connected = true
        this.error = ''
        sessionStorage.setItem(key(m.code), m.token)
        localStorage.setItem(key(m.code), m.token)
        history.replaceState(null, '', `?room=${m.code}`)
        if (m.state) this.ensureMatch(m.state)
        else this.dropMatch()
        break
      case 'room':
        this.room = m.room
        if (m.room.phase === 'draft' || m.room.phase === 'lobby') this.dropMatch()
        break
      case 'state':
        this.room = m.room
        this.ensureMatch(m.state)
        break
      case 'aim':
        this.match?.remoteAim(m.seat, m.angle, m.power, m.weapon)
        return
      case 'moved':
        this.match?.remoteState(m.state)
        return
      case 'shot':
        this.room = m.room
        this.match?.remoteShot(m.shot, m.before, m.after, m.state)
        break
      case 'error':
        if (m.fatal) {
          this.fatal = true
          this.error = m.message
          this.ws?.close()
        } else if (this.match) this.match.reject(m.message)
        else this.error = m.message
        break
      case 'pong':
        return
      default: {
        const never: never = m
        void never
      }
    }
    this.changed()
  }

  private dropMatch() {
    this.match?.dispose()
    this.match = null
  }

  leave() {
    this.closed = true
    if (this.timer !== null) clearTimeout(this.timer)
    document.removeEventListener('visibilitychange', this.onVisible)
    window.removeEventListener('online', this.onVisible)
    this.send({ t: 'leave' })
    this.ws?.close()
    this.dropMatch()
  }
}
