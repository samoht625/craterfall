import { spawn, type ChildProcess } from 'node:child_process'
import { createServer } from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import WebSocket, { type RawData } from 'ws'
import { DEFAULT_OPTIONS } from '../src/shared/game'
import type { ServerMsg } from '../src/shared/protocol'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const tsxCli = resolve(repoRoot, 'node_modules/tsx/dist/cli.mjs')

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createServer()
    probe.listen(0, '127.0.0.1', () => {
      const port = (probe.address() as AddressInfo).port
      probe.close((err) => (err ? reject(err) : resolvePort(port)))
    })
  })
}

function rawGet(port: number, target: string, timeoutMs = 2000): Promise<{ status: number | null }> {
  return new Promise((resolveReq, reject) => {
    const sock = net.connect({ host: '127.0.0.1', port })
    let raw = ''
    let settled = false
    const finish = (result: { status: number | null } | Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      sock.destroy()
      if (result instanceof Error) reject(result)
      else resolveReq(result)
    }
    const timer = setTimeout(() => finish(parseStatus(raw)), timeoutMs)
    sock.on('connect', () => {
      sock.write(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`)
    })
    sock.on('data', (chunk: Buffer) => {
      raw += chunk.toString('utf8')
    })
    sock.on('error', (err: NodeJS.ErrnoException) => {
      // A crash resets the socket. The caller checks whether the process survived.
      if (raw.length > 0) finish(parseStatus(raw))
      else finish(err)
    })
    sock.on('close', () => finish(parseStatus(raw)))
  })
}

function parseStatus(raw: string): { status: number | null } {
  const match = /^HTTP\/1\.[01] (\d{3})/.exec(raw)
  return { status: match ? Number(match[1]) : null }
}

function waitForMessage(ws: WebSocket, timeoutMs = 4000): Promise<ServerMsg> {
  return new Promise((resolveMsg, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('timed out waiting for a server message'))
    }, timeoutMs)
    const onMessage = (data: RawData) => {
      cleanup()
      resolveMsg(JSON.parse(String(data)) as ServerMsg)
    }
    const onError = (err: Error) => {
      cleanup()
      reject(err)
    }
    const onClose = () => {
      cleanup()
      reject(new Error('connection closed before a message arrived'))
    }
    const cleanup = () => {
      clearTimeout(timer)
      ws.off('message', onMessage)
      ws.off('error', onError)
      ws.off('close', onClose)
    }
    ws.on('message', onMessage)
    ws.on('error', onError)
    ws.on('close', onClose)
  })
}

function openSocket(url: string): Promise<WebSocket> {
  const ws = new WebSocket(url)
  return new Promise((resolveOpen, reject) => {
    ws.once('open', () => resolveOpen(ws))
    ws.once('error', reject)
  })
}

function waitForExit(child: ChildProcess, ms: number): Promise<number | 'alive'> {
  if (child.exitCode !== null) return Promise.resolve(child.exitCode)
  return new Promise((resolveExit) => {
    const timer = setTimeout(() => {
      child.off('exit', onExit)
      resolveExit('alive')
    }, ms)
    const onExit = (code: number | null) => {
      clearTimeout(timer)
      resolveExit(code ?? -1)
    }
    child.once('exit', onExit)
  })
}

describe('request target handling', () => {
  let child: ChildProcess | undefined

  afterEach(() => {
    if (child && child.exitCode === null && !child.killed) child.kill('SIGKILL')
  })

  it('keeps the game server and its in-memory rooms up when the request target is //', async () => {
    const port = await freePort()
    let logs = ''
    child = spawn(process.execPath, [tsxCli, 'src/server/main.ts'], {
      cwd: repoRoot,
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(port),
        STATIC_DIR: resolve(repoRoot, 'missing-client'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout?.on('data', (chunk: Buffer) => {
      logs += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      logs += chunk.toString('utf8')
    })

    let healthy = false
    for (let attempt = 0; attempt < 50 && child.exitCode === null; attempt++) {
      try {
        const res = await rawGet(port, '/health')
        if (res.status === 200) {
          healthy = true
          break
        }
      } catch {
        // The listener is not up yet.
      }
      await new Promise((r) => setTimeout(r, 100))
    }
    expect(healthy, logs).toBe(true)

    const host = await openSocket(`ws://127.0.0.1:${port}/ws`)
    host.send(JSON.stringify({ t: 'create', name: 'Ann', options: DEFAULT_OPTIONS }))
    const created = await waitForMessage(host)
    expect(created.t).toBe('joined')
    if (created.t !== 'joined') return
    const code = created.code
    const token = created.token
    host.close()

    try {
      await rawGet(port, '//')
    } catch {
      // A reset connection is the crash symptom. Survival is checked next.
    }

    const exited = await waitForExit(child, 500)
    expect(exited, logs).toBe('alive')

    const health = await rawGet(port, '/health')
    expect(health.status).toBe(200)

    const resumedSocket = await openSocket(`ws://127.0.0.1:${port}/ws`)
    resumedSocket.send(JSON.stringify({ t: 'join', code, name: 'Ann', token }))
    const resumed = await waitForMessage(resumedSocket)
    expect(resumed.t).toBe('joined')
    if (resumed.t === 'joined') {
      expect(resumed.code).toBe(code)
      expect(resumed.seat).toBe(0)
    }
    resumedSocket.close()
  })
})
