import type { Draft, MatchOptions, ShotInput, Snapshot } from './game'

export type RoomPhase = 'lobby' | 'draft' | 'playing' | 'over'

export interface SeatInfo {
  name: string
  connected: boolean
  rematch: boolean
}

export interface RoomInfo {
  code: string
  phase: RoomPhase
  options: MatchOptions
  seats: [SeatInfo | null, SeatInfo | null]
  draft: Draft | null
  quick: boolean
}

export type ClientMsg =
  | { t: 'create'; name: string; options: MatchOptions }
  | { t: 'join'; code: string; name: string; token?: string; resume?: boolean }
  | { t: 'options'; options: MatchOptions }
  | { t: 'start'; quick: boolean }
  | { t: 'pick'; weapon: string }
  | { t: 'random' }
  | { t: 'aim'; angle: number; power: number; weapon: string }
  | { t: 'move'; dir: -1 | 1; shots: number }
  | { t: 'fire'; shot: ShotInput; shots: number }
  | { t: 'rematch'; draft?: boolean }
  | { t: 'leave' }
  | { t: 'ping' }

export type ServerMsg =
  | { t: 'joined'; code: string; seat: 0 | 1; token: string; room: RoomInfo; state: Snapshot | null }
  | { t: 'room'; room: RoomInfo }
  | { t: 'state'; room: RoomInfo; state: Snapshot }
  | { t: 'aim'; seat: 0 | 1; angle: number; power: number; weapon: string }
  | { t: 'moved'; seat: 0 | 1; dir: -1 | 1; state: Snapshot }
  | { t: 'shot'; seat: 0 | 1; shot: ShotInput; before: number; after: number; state: Snapshot; room: RoomInfo }
  | { t: 'error'; message: string; fatal?: boolean }
  | { t: 'pong' }

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function cleanCode(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
}

export function cleanName(s: unknown, fallback: string): string {
  if (typeof s !== 'string') return fallback
  const n = s.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16)
  return n || fallback
}

/** The two names a local match shows. Only Pass & Play takes a custom second name. */
export function localNames(mode: 'cpu' | 'local' | 'practice', name: string, name2: string, level: number): [string, string] {
  const first = cleanName(name, 'Player 1')
  switch (mode) {
    case 'cpu':
      return [first, `CPU ${level}`]
    case 'local':
      return [first, cleanName(name2, 'Player 2')]
    case 'practice':
      return [first, 'Target']
    default: {
      const never: never = mode
      return never
    }
  }
}
