import { createReadStream, readFileSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { WebSocketServer } from 'ws'
import { privacyPage, supportPage } from './pages'
import { RoomManager } from './rooms'
import { SupportDesk, deliveryFromEnv, readForm, senderOf, type Deliver, type SupportResult } from './support'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
}

const SUPPORT_STATUS: Record<SupportResult, number> = { sent: 303, invalid: 400, limited: 429, failed: 502 }

function sendPage(req: IncomingMessage, res: ServerResponse, html: string, status = 200) {
  res.writeHead(status, {
    'Content-Type': MIME['.html'],
    'Cache-Control': 'no-cache',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  })
  res.end(req.method === 'HEAD' ? undefined : html)
}

export function createApp(staticDir: string, deliver: Deliver = deliveryFromEnv()) {
  const root = resolve(staticDir)
  const desk = new SupportDesk(deliver)
  const receiveSupport = async (req: IncomingMessage, res: ServerResponse) => {
    const form = await readForm(req)
    if (!form) return void res.writeHead(413, { Connection: 'close' }).end()
    const result = await desk.receive(form, senderOf(req))
    if (result === 'sent') return void res.writeHead(303, { Location: '/support?sent=1#contact' }).end()
    sendPage(req, res, supportPage(result, { message: form.get('message') ?? '', contact: form.get('contact') ?? '' }), SUPPORT_STATUS[result])
  }
  let index: string | null = null
  const loadIndex = () => {
    if (index) return index
    try {
      let html = readFileSync(join(root, 'index.html'), 'utf8')
      const src = process.env.UMAMI_SCRIPT_URL
      const id = process.env.UMAMI_WEBSITE_ID
      if (src && id) html = html.replace('<!--UMAMI-->', `<script defer src="${src.replace(/"/g, '')}" data-website-id="${id.replace(/"/g, '')}"></script>`)
      index = html
    } catch {
      index = null
    }
    return index
  }

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify({ ok: true }))
      return
    }
    const site = url.pathname.replace(/\/$/, '')
    if (site === '/support' && req.method === 'POST') {
      void receiveSupport(req, res).catch(() => res.destroy())
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end()
      return
    }
    if (site === '/privacy') return sendPage(req, res, privacyPage(Boolean(process.env.UMAMI_SCRIPT_URL && process.env.UMAMI_WEBSITE_ID)))
    if (site === '/support') return sendPage(req, res, supportPage(url.searchParams.has('sent') ? 'sent' : undefined))
    let path: string
    try {
      path = decodeURIComponent(url.pathname)
    } catch {
      res.writeHead(400).end()
      return
    }
    const file = normalize(join(root, path))
    if (path !== '/' && path !== '/index.html' && file.startsWith(root + sep)) {
      try {
        const st = statSync(file)
        if (st.isFile()) {
          res.writeHead(200, {
            'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
            'Content-Length': st.size,
            'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
          })
          if (req.method === 'HEAD') res.end()
          else createReadStream(file).pipe(res)
          return
        }
      } catch {
        // fall through
      }
      if (extname(path)) {
        res.writeHead(404).end('Not found')
        return
      }
    }
    const html = loadIndex()
    if (!html) {
      res.writeHead(503).end('Client not built')
      return
    }
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' })
    res.end(req.method === 'HEAD' ? undefined : html)
  })

  const rooms = new RoomManager()
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024, perMessageDeflate: { threshold: 1024 } })
  const alive = new WeakSet<object>()
  wss.on('connection', (ws) => {
    alive.add(ws)
    ws.on('pong', () => alive.add(ws))
    rooms.attach(ws)
  })
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate()
        continue
      }
      alive.delete(ws)
      ws.ping()
    }
  }, 25_000)
  heartbeat.unref()

  const close = () =>
    new Promise<void>((done) => {
      clearInterval(heartbeat)
      rooms.close()
      for (const ws of wss.clients) ws.terminate()
      wss.close()
      server.close(() => done())
    })

  return { server, rooms, close }
}
