import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import net, { type AddressInfo } from 'node:net'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { DEFAULT_OPTIONS } from '../src/shared/game'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// fetch() and most HTTP clients collapse a target of "//" before sending it.
// Write the request line directly so the server sees that target unchanged.
function requestTarget(port: number, target: string): Promise<void> {
  return new Promise((resolveRequest) => {
    const socket = net.connect(port, '127.0.0.1')
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      socket.destroy()
      resolveRequest()
    }
    socket.setTimeout(2000, finish)
    socket.on('error', finish)
    socket.on('close', finish)
    socket.on('connect', () => {
      socket.end(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`)
    })
  })
}

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer()
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port
      server.close((err) => (err ? reject(err) : resolvePort(port)))
    })
  })
}

async function health(port: number): Promise<{ status: number; body: string } | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`)
    return { status: res.status, body: await res.text() }
  } catch {
    return null
  }
}

function roundtrip(port: number, msg: ClientMsg): Promise<ServerMsg> {
  return new Promise((resolveMsg, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`)
    const timer = setTimeout(() => {
      ws.terminate()
      reject(new Error('timed out waiting for the game server'))
    }, 4000)
    let settled = false
    const finish = (err: Error | null, value?: ServerMsg) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      ws.close()
      if (err) reject(err)
      else resolveMsg(value as ServerMsg)
    }
    ws.on('error', (err) => finish(err))
    ws.on('open', () => ws.send(JSON.stringify(msg)))
    ws.on('message', (data) => {
      try {
        finish(null, JSON.parse(String(data)) as ServerMsg)
      } catch {
        // Ignore a non-JSON frame and keep waiting until the timeout.
      }
    })
  })
}

async function stillUp(child: ChildProcess): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return false
  let exited = false
  const onExit = () => {
    exited = true
  }
  child.once('exit', onExit)
  await new Promise((r) => setTimeout(r, 500))
  child.off('exit', onExit)
  return !exited && child.exitCode === null && child.signalCode === null
}

describe('game server request targets', () => {
  let child: ChildProcess | undefined

  afterEach(async () => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    child.kill('SIGTERM')
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 2000))])
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  })

  it.each(['//', '///'])('stays up and keeps the room after a request target of %s', async (target) => {
    const port = await freePort()
    child = spawn(process.execPath, [resolve(root, 'node_modules/tsx/dist/cli.mjs'), resolve(root, 'src/server/main.ts')], {
      cwd: root,
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(port),
        STATIC_DIR: resolve(root, 'nonexistent-static'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    const deadline = Date.now() + 8000
    let ready = false
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`server exited before listening (${child.exitCode})`)
      const check = await health(port)
      if (check?.status === 200) {
        ready = true
        break
      }
      await new Promise((r) => setTimeout(r, 30))
    }
    expect(ready).toBe(true)

    const created = await roundtrip(port, { t: 'create', name: 'Ann', options: DEFAULT_OPTIONS })
    expect(created.t).toBe('joined')
    if (created.t !== 'joined') return

    await requestTarget(port, target)

    expect(await stillUp(child)).toBe(true)
    const check = await health(port)
    expect(check?.status).toBe(200)
    expect(check && JSON.parse(check.body)).toEqual({ ok: true })

    const rejoined = await roundtrip(port, { t: 'join', code: created.code, name: 'Bob' })
    expect(rejoined.t).toBe('joined')
    if (rejoined.t === 'joined') {
      expect(rejoined.code).toBe(created.code)
      expect(rejoined.seat).toBe(1)
    }
  })
})
