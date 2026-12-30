import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readlinkSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { createApp } from '../src/server/app'
import { DEFAULT_OPTIONS } from '../src/shared/game'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const assetPath = '/assets/app.js'

function descriptorsOf(file: string) {
  const hits: string[] = []
  for (const fd of readdirSync('/proc/self/fd')) {
    try {
      if (readlinkSync(`/proc/self/fd/${fd}`) === file) hits.push(fd)
    } catch {
      // The descriptor closed while we were listing it.
    }
  }
  return hits
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Drop the socket once response bytes arrive, before the body has been read. */
function abortDownload(port: number, requestPath: string) {
  return new Promise<void>((resolve, reject) => {
    const sock = net.connect(port, '127.0.0.1', () => {
      sock.write(`GET ${requestPath} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`)
    })
    const finish = () => resolve()
    sock.once('data', () => sock.destroy())
    sock.on('close', finish)
    sock.on('error', finish)
    sock.setTimeout(5000, () => {
      sock.destroy()
      reject(new Error('timed out waiting for the static response'))
    })
  })
}

async function waitUntilReleased(file: string) {
  const deadline = Date.now() + 1500
  let open = descriptorsOf(file)
  while (open.length > 0 && Date.now() < deadline) {
    await delay(20)
    open = descriptorsOf(file)
  }
  expect(open).toEqual([])
}

class Client {
  ws: WebSocket
  queue: ServerMsg[] = []
  waiters: (() => void)[] = []
  closed = false
  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.on('message', (data) => {
      this.queue.push(JSON.parse(String(data)) as ServerMsg)
      this.waiters.splice(0).forEach((wake) => wake())
    })
    this.ws.on('close', () => {
      this.closed = true
      this.waiters.splice(0).forEach((wake) => wake())
    })
    this.ws.on('error', () => {
      this.closed = true
      this.waiters.splice(0).forEach((wake) => wake())
    })
  }
  open() {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out opening a match socket')), 3000)
      this.ws.once('open', () => {
        clearTimeout(timer)
        resolve()
      })
      this.ws.once('error', () => {
        clearTimeout(timer)
        reject(new Error('match socket failed'))
      })
    })
  }
  send(message: ClientMsg) {
    this.ws.send(JSON.stringify(message))
  }
  async next<T extends ServerMsg['t']>(type: T): Promise<Extract<ServerMsg, { t: T }>> {
    for (;;) {
      const index = this.queue.findIndex((message) => message.t === type)
      if (index >= 0) return this.queue.splice(0, index + 1)[index] as Extract<ServerMsg, { t: T }>
      if (this.closed) throw new Error('match socket closed')
      await new Promise<void>((resolve) => this.waiters.push(resolve))
    }
  }
  close() {
    this.ws.close()
  }
}

describe('static file downloads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'craterfall-static-'))
  const publicDir = join(dir, 'public')
  const asset = join(publicDir, 'assets', 'app.js')
  const body = Buffer.alloc(2 * 1024 * 1024, 0x61)
  mkdirSync(join(publicDir, 'assets'), { recursive: true })
  writeFileSync(asset, body)
  const app = createApp(publicDir)
  let port = 0

  beforeAll(async () => {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', () => resolve()))
    port = (app.server.address() as AddressInfo).port
  })

  afterAll(async () => {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('serves the asset and drops the file once the client has read it', async () => {
    const response = await fetch(`http://127.0.0.1:${port}${assetPath}`)
    expect(response.status).toBe(200)
    const received = Buffer.from(await response.arrayBuffer())
    expect(received.equals(body)).toBe(true)
    await waitUntilReleased(asset)
  })

  it('does not keep the file open after the client aborts the download', async () => {
    for (let i = 0; i < 8; i++) await abortDownload(port, assetPath)
    await waitUntilReleased(asset)
    const again = await fetch(`http://127.0.0.1:${port}/health`)
    expect(again.status).toBe(200)
  })

  it('keeps the process and the in-memory room alive when a static open fails', async () => {
    const root = mkdtempSync(join(tmpdir(), 'craterfall-entry-'))
    const staticDir = join(root, 'public')
    mkdirSync(join(staticDir, 'assets'), { recursive: true })
    writeFileSync(join(staticDir, 'assets', 'app.js'), Buffer.alloc(64 * 1024, 0x62))
    const mark = join(root, 'exhausted')
    const preload = join(repoRoot, 'tests', 'static-fd-preload.cjs')
    const listeningPort = await freePort()
    const child: ChildProcess = spawn(
      'bash',
      ['-c', 'ulimit -n 256 && exec "$NODE" --import tsx src/server/main.ts'],
      {
        cwd: repoRoot,
        env: {
          ...process.env,
          NODE: process.execPath,
          HOST: '127.0.0.1',
          PORT: String(listeningPort),
          STATIC_DIR: staticDir,
          FD_EXHAUST_MARK: mark,
          NODE_OPTIONS: `--require ${preload}`,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    let output = ''
    child.stdout?.on('data', (chunk) => {
      output += String(chunk)
    })
    child.stderr?.on('data', (chunk) => {
      output += String(chunk)
    })
    const stop = () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
    }
    try {
      const listening = await Promise.race([
        (async () => {
          const ready = `http://127.0.0.1:${listeningPort}`
          while (!output.includes(ready)) {
            if (child.exitCode !== null) throw new Error(output || 'server exited before listening')
            await delay(20)
          }
          return listeningPort
        })(),
        delay(8000).then(() => {
          throw new Error(`server did not listen\n${output}`)
        }),
      ])
      const host = new Client(`ws://127.0.0.1:${listening}/ws`)
      await host.open()
      host.send({ t: 'create', name: 'Ann', options: DEFAULT_OPTIONS })
      const created = await host.next('joined')
      expect(created.code).toHaveLength(4)

      const controller = new AbortController()
      const request = fetch(`http://127.0.0.1:${listening}${assetPath}`, { signal: controller.signal }).catch(() => null)
      const outcome = await Promise.race([
        once(child, 'exit').then(([code, signal]) => ({ kind: 'exit' as const, code, signal })),
        (async () => {
          const deadline = Date.now() + 1500
          while (!statExists(mark) && Date.now() < deadline && child.exitCode === null) await delay(20)
          await delay(800)
          return { kind: 'alive' as const }
        })(),
      ])
      controller.abort()
      await request
      expect(child.exitCode, output).toBeNull()
      expect(outcome.kind, output).toBe('alive')
      expect(statExists(mark), `static open was not attempted at the file-descriptor limit\n${output}`).toBe(true)

      const health = await fetch(`http://127.0.0.1:${listening}/health`)
      expect(health.status).toBe(200)

      const rejoined = new Client(`ws://127.0.0.1:${listening}/ws`)
      await rejoined.open()
      rejoined.send({ t: 'join', code: created.code, name: 'Bob' })
      const joined = await rejoined.next('joined')
      expect(joined.code).toBe(created.code)
      expect(joined.room.phase).toBe('lobby')
      host.close()
      rejoined.close()
    } finally {
      stop()
      await Promise.race([once(child, 'exit'), delay(2000)])
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      rmSync(root, { recursive: true, force: true })
    }
  }, 20000)
})

function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo
      server.close((err) => (err ? reject(err) : resolve(address.port)))
    })
  })
}

function statExists(file: string) {
  try {
    statSync(file)
    return true
  } catch {
    return false
  }
}
