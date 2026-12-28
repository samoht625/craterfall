import { spawn, type ChildProcess } from 'node:child_process'
import { chmodSync, mkdtempSync, mkdirSync, openSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { createApp } from '../src/server/app'
import { DEFAULT_OPTIONS } from '../src/shared/game'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const assetName = 'bundle.js'
const children: ChildProcess[] = []
const dirs: string[] = []

afterEach(async () => {
  for (const child of children.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM')
      await Promise.race([
        new Promise((resolve) => child.once('exit', resolve)),
        new Promise((resolve) => setTimeout(resolve, 1000)).then(() => child.kill('SIGKILL')),
      ])
    }
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeStaticDir(): { dir: string; asset: string } {
  const dir = mkdtempSync(join(tmpdir(), 'pt-static-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'assets'))
  const asset = join(dir, 'assets', assetName)
  writeFileSync(asset, Buffer.alloc(2 * 1024 * 1024, 7))
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html></html>')
  return { dir, asset }
}

function fdsPointingAt(pid: number, file: string): number {
  let count = 0
  let names: string[]
  try {
    names = readdirSync(`/proc/${pid}/fd`)
  } catch {
    return -1
  }
  for (const name of names) {
    try {
      if (readlinkSync(`/proc/${pid}/fd/${name}`) === file) count += 1
    } catch {
      // The descriptor can close between the directory read and the link read.
    }
  }
  return count
}

function abortDownload(url: string): Promise<number> {
  return new Promise((resolve) => {
    let status = 0
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve(status)
    }
    const req = httpRequest(url, (res) => {
      status = res.statusCode ?? 0
      res.on('error', () => {})
      req.destroy()
    })
    req.setTimeout(2000, () => req.destroy())
    req.on('error', finish)
    req.on('close', finish)
    req.end()
  })
}

async function openSocket(url: string): Promise<WebSocket> {
  const ws = new WebSocket(url)
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve())
    ws.once('error', reject)
  })
  return ws
}

function onceMessage(ws: WebSocket, type: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${type} message`)), 3000)
    ws.on('message', (data) => {
      const message = JSON.parse(String(data)) as Record<string, unknown>
      if (message.t === type) {
        clearTimeout(timer)
        resolve(message)
      }
    })
  })
}

async function createRoom(wsUrl: string): Promise<{ ws: WebSocket; code: string }> {
  const ws = await openSocket(wsUrl)
  ws.on('error', () => {})
  const joined = onceMessage(ws, 'joined')
  ws.send(JSON.stringify({ t: 'create', name: 'Ann', options: DEFAULT_OPTIONS }))
  const message = await joined
  return { ws, code: String(message.code) }
}

async function joinRoom(wsUrl: string, code: string): Promise<number> {
  const ws = await openSocket(wsUrl)
  try {
    const joined = onceMessage(ws, 'joined')
    ws.send(JSON.stringify({ t: 'join', code, name: 'Bob' }))
    const message = await joined
    return Number(message.seat)
  } finally {
    ws.close()
  }
}

async function freePort(): Promise<number> {
  const probe = createServer()
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', () => resolve()))
  const port = (probe.address() as AddressInfo).port
  await new Promise<void>((resolve) => probe.close(() => resolve()))
  return port
}

interface RunningServer {
  child: ChildProcess
  port: number
  stderr: () => string
}

function launchMain(staticDir: string, limitFds?: number): Promise<RunningServer> {
  return new Promise((resolve, reject) => {
    void (async () => {
      const port = await freePort()
      let stderr = ''
      let stop = false
      const command = limitFds === undefined
        ? process.execPath
        : 'bash'
      const commandArgs = limitFds === undefined
        ? ['--import', 'tsx', 'src/server/main.ts']
        : ['-c', `ulimit -n ${limitFds} && exec "$0" "$@"`, process.execPath, '--import', 'tsx', 'src/server/main.ts']
      const child = spawn(command, commandArgs, {
        cwd: repoRoot,
        env: {
          ...process.env,
          HOST: '127.0.0.1',
          PORT: String(port),
          STATIC_DIR: staticDir,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      children.push(child)
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString()
      })
      const timer = setTimeout(() => fail('server did not start'), 8000)
      const fail = (message: string) => {
        if (stop) return
        stop = true
        clearTimeout(timer)
        reject(new Error(`${message}\n${stderr}`))
      }
      child.once('exit', (code) => fail(`server exited ${code} before accepting requests`))
      try {
        while (!stop) {
          try {
            const response = await fetch(`http://127.0.0.1:${port}/health`)
            if (response.ok) break
          } catch {
            // Not listening yet.
          }
          await new Promise((r) => setTimeout(r, 30))
        }
        if (stop) return
        stop = true
        clearTimeout(timer)
        child.removeAllListeners('exit')
        resolve({ child, port, stderr: () => stderr })
      } catch (err) {
        clearTimeout(timer)
        fail(err instanceof Error ? err.message : String(err))
      }
    })()
  })
}

async function waitForAssetFds(pid: number, file: string): Promise<number> {
  const deadline = Date.now() + 2000
  let count = fdsPointingAt(pid, file)
  while (count > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 40))
    count = fdsPointingAt(pid, file)
  }
  return count
}

describe('static file serving', () => {
  it('releases the asset file after aborted downloads and keeps the room', async () => {
    const { dir, asset } = makeStaticDir()
    const app = createApp(dir)
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', () => resolve()))
    const port = (app.server.address() as AddressInfo).port
    const httpBase = `http://127.0.0.1:${port}`
    const wsBase = `ws://127.0.0.1:${port}/ws`
    const host = await createRoom(wsBase)
    try {
      const statuses = await Promise.all(
        Array.from({ length: 32 }, () => abortDownload(`${httpBase}/assets/${assetName}`)),
      )
      expect(statuses.every((status) => status === 200)).toBe(true)
      const openFds = await waitForAssetFds(process.pid, asset)
      expect(openFds).toBe(0)
      const health = await fetch(`${httpBase}/health`)
      expect(health.ok).toBe(true)
      expect(await joinRoom(wsBase, host.code)).toBe(1)
    } finally {
      host.ws.close()
      await app.close()
    }
  })

  it('keeps running and keeps the room when a static file cannot be opened', async () => {
    const { dir } = makeStaticDir()
    const blocked = join(dir, 'assets', 'blocked.js')
    writeFileSync(blocked, 'blocked')
    chmodSync(blocked, 0o000)
    expect(() => openSync(blocked, 'r')).toThrow()

    const server = await launchMain(dir)
    const httpBase = `http://127.0.0.1:${server.port}`
    const wsBase = `ws://127.0.0.1:${server.port}/ws`
    const host = await createRoom(wsBase)
    try {
      await abortDownload(`${httpBase}/assets/blocked.js`)
      await new Promise((resolve) => setTimeout(resolve, 750))
      expect(server.child.exitCode, server.stderr()).toBeNull()
      expect(await joinRoom(wsBase, host.code)).toBe(1)
      const health = await fetch(`${httpBase}/health`)
      expect(health.ok).toBe(true)
    } finally {
      host.ws.close()
    }
  })

  it('survives a burst of aborted downloads under a small open-file limit', async () => {
    const { dir, asset } = makeStaticDir()
    const server = await launchMain(dir, 96)
    const httpBase = `http://127.0.0.1:${server.port}`
    const wsBase = `ws://127.0.0.1:${server.port}/ws`
    const host = await createRoom(wsBase)
    try {
      for (let i = 0; i < 80 && server.child.exitCode === null; i++) {
        await abortDownload(`${httpBase}/assets/${assetName}`)
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(server.child.exitCode, server.stderr()).toBeNull()
      expect(await waitForAssetFds(server.child.pid!, asset)).toBe(0)
      expect(await joinRoom(wsBase, host.code)).toBe(1)
    } finally {
      host.ws.close()
    }
  }, 30000)
})
