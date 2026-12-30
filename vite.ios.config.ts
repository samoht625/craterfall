import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))

/** Ships the font license and refuses to bundle online play. */
const offline: Plugin = {
  name: 'pocket-tanks-offline',
  generateBundle(_, bundle) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== 'chunk') continue
      const online = Object.keys(chunk.modules).find((id) => /\/src\/(server\/|client\/(online|OnlineScreens)\.)/.test(id))
      if (online) this.error(`The iOS build must not include ${online}`)
    }
    this.emitFile({ type: 'asset', fileName: 'licenses/fonts-OFL.txt', source: readFileSync(here('./src/ios/fonts/OFL.txt')) })
  },
}

export default defineConfig({
  plugins: [react(), tailwindcss(), offline],
  base: './',
  build: {
    outDir: 'ios/Game',
    emptyOutDir: true,
    target: 'safari18',
    modulePreload: false,
    rollupOptions: { input: here('./ios.html') },
  },
})
