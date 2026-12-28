import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from './app'

const here = dirname(fileURLToPath(import.meta.url))
const staticDir = process.env.STATIC_DIR || resolve(here, 'client')
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 4140)

const app = createApp(staticDir)
app.server.listen(port, host, () => console.log(`Pocket Tanks listening on http://${host}:${port}`))

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => app.close().then(() => process.exit(0)))
