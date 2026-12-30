import type { IncomingMessage } from 'node:http'

export interface SupportMessage {
  message: string
  contact: string
}

/** Delivers a message to the developer. Resolves false when it could not. */
export type Deliver = (m: SupportMessage) => Promise<boolean>

export const MIN_MESSAGE = 3
export const MAX_MESSAGE = 1900
export const MAX_CONTACT = 254

const PREFIX = '[Craterfall support]\n'
const RELAY = 'https://setdaily.app/api/feedback'
const WINDOW = 10 * 60_000
const PER_SENDER = 5
// The relay accepts ten messages per ten minutes from this server.
const OVERALL = 10

async function post(url: string, body: object, headers: Record<string, string> = {}) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'Craterfall-Support/1.0', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) console.error(`Support message not delivered: HTTP ${res.status}`)
    return res.ok
  } catch (err) {
    console.error(`Support message not delivered: ${(err as Error).name}`)
    return false
  }
}

/**
 * Emails through Resend when RESEND_API_KEY and SUPPORT_EMAIL are set.
 * Otherwise hands the message to the feedback inbox of Set Daily, which has
 * the same developer and forwards it by email.
 */
export function deliveryFromEnv(env: NodeJS.ProcessEnv = process.env): Deliver {
  const { RESEND_API_KEY: key, SUPPORT_EMAIL: to, SUPPORT_FROM: from, SUPPORT_RELAY_URL: relay } = env
  if (key && to)
    return ({ message, contact }) =>
      post(
        'https://api.resend.com/emails',
        {
          from: from || 'Craterfall <deal@setdaily.app>',
          to,
          subject: 'Craterfall support message',
          text: `${message}\n\n--\nReply to: ${contact || '(none given)'}\n`,
          ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? { reply_to: contact } : {}),
        },
        { Authorization: `Bearer ${key}` },
      )
  return ({ message, contact }) => post(relay || RELAY, { message: PREFIX + message, contact, website: '', path: '/craterfall/support' })
}

export type SupportResult = 'sent' | 'invalid' | 'limited' | 'failed'

export class SupportDesk {
  private recent: { at: number; sender: string }[] = []

  constructor(private deliver: Deliver) {}

  async receive(form: URLSearchParams, sender: string): Promise<SupportResult> {
    // Only bots fill in the hidden field.
    if (form.get('website')?.trim()) return 'sent'
    const message = (form.get('message') ?? '').replace(/\r\n?/g, '\n').trim()
    const contact = (form.get('contact') ?? '').replace(/[\r\n]/g, ' ').trim()
    if (message.length < MIN_MESSAGE || message.length > MAX_MESSAGE || contact.length > MAX_CONTACT) return 'invalid'

    const now = Date.now()
    this.recent = this.recent.filter((r) => now - r.at < WINDOW)
    if (this.recent.length >= OVERALL || this.recent.filter((r) => r.sender === sender).length >= PER_SENDER) return 'limited'
    this.recent.push({ at: now, sender })
    return (await this.deliver({ message, contact })) ? 'sent' : 'failed'
  }
}

/** The visitor's address as the reverse proxy saw it. */
export function senderOf(req: IncomingMessage) {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim()
  return forwarded || req.socket.remoteAddress || ''
}

/** Reads a small form body, or null when it is too large. */
export function readForm(req: IncomingMessage, limit = 32 * 1024): Promise<URLSearchParams | null> {
  return new Promise((done) => {
    const parts: Buffer[] = []
    let size = 0
    req.on('data', (part: Buffer) => {
      size += part.length
      if (size <= limit) parts.push(part)
      else done(null)
    })
    req.on('end', () => done(new URLSearchParams(Buffer.concat(parts).toString('utf8'))))
    req.on('error', () => done(null))
  })
}
