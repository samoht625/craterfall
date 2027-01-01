import { useEffect, useRef } from 'react'
import { BARREL, DEFAULT_OPTIONS, createGame, groundAt, pivot } from '../shared/game'
import { dirOf } from '../shared/math'
import { GRAVITY, launchSpeed, type BlastStyle } from '../shared/sim'
import { BIOME_IDS, type BiomeId } from './gfx/biome'
import { isPaused, platform } from './platform'
import { Renderer, TEAM } from './renderer'
import { onViewport, viewport } from './viewport'

const menuBiome = BIOME_IDS[Math.floor(Math.random() * BIOME_IDS.length)]

const SHOW: [BlastStyle, string][] = [['fire', ''], ['fire', ''], ['plasma', '#c084fc'], ['firework', ''], ['ice', '#bfeaff'], ['electric', '#8fd0ff']]

/** Live scenic battlefield behind the menus, in a random biome unless one is given. */
export function Backdrop({ biome = menuBiome, hero }: { biome?: BiomeId; hero?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef(createGame(20261, { ...DEFAULT_OPTIONS, terrain: 'hill', randomWind: false, variety: false }, ['', ''], [[], []]))

  useEffect(() => {
    const cv = ref.current!
    const r = new Renderer(cv)
    r.ambient = true
    r.backdrop = biome
    const st = stateRef.current
    st.wind = 2
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const fit = () => {
      const cleared = r.resize(cv.clientWidth, cv.clientHeight)
      const narrow = cv.clientWidth < cv.clientHeight * 0.9
      const pad = platform.tablet && hero ? viewport().layout : ''
      r.ambientLine = narrow ? 0.95 : pad === 'wide' ? 0.93 : hero ? 0.86 : 0.78
      const xs = narrow ? [300, 660] : pad === 'wide' ? [150, 810] : hero ? [650, 915] : [120, 840]
      st.tanks.forEach((t, i) => {
        t.x = xs[i]
        t.y = groundAt(st.terrain, t.x, 0)
        t.angle = i === 0 ? 55 : 125
      })
      if (cleared && r.drawn && (reduce || isPaused())) r.frame({ state: st, sim: null, aim: null, showArc: false }, 0)
    }
    const ro = new ResizeObserver(fit)
    ro.observe(cv)
    const unfollow = onViewport(fit)
    fit()
    let shell: { x: number; y: number; vx: number; vy: number; i: number; trail: number[] } | null = null
    let wait = 60
    let shooter = 0
    let raf = 0
    let last = performance.now()
    let acc = 0
    let drawn = -Infinity
    const step = 1000 / 60
    const loop = (now: number) => {
      if (!reduce) raf = requestAnimationFrame(loop)
      if (isPaused()) {
        last = now
        return
      }
      // The scenery runs at 60 Hz; faster displays would only repaint it twice as often.
      if (now - drawn < step - 2) return
      const dt = Math.min(Math.max(0, now - last), 100)
      drawn = now - drawn > step * 2 ? now : drawn + step
      acc = Math.min(acc + dt, 100)
      last = now
      while (acc >= step) {
        acc -= step
        if (!shell) {
          if (--wait <= 0) {
            const t = st.tanks[shooter]
            const p = pivot(t)
            const d = dirOf(t.angle)
            const sp = launchSpeed(62)
            shell = { x: p.x + d.x * BARREL, y: p.y + d.y * BARREL, vx: d.x * sp, vy: d.y * sp, i: shooter, trail: [] }
            r.handle([{ type: 'fire', x: shell.x, y: shell.y, tank: shooter, weapon: 'single-shot' }])
            shooter = 1 - shooter
          }
        } else {
          shell.vy += GRAVITY
          shell.x += shell.vx
          shell.y += shell.vy
          shell.trail.push(shell.x, shell.y)
          if (shell.trail.length > 50) shell.trail.splice(0, 2)
          if (st.terrain.solid(shell.x, shell.y) || shell.x < 0 || shell.x > 960) {
            const [style, col] = SHOW[(Math.random() * SHOW.length) | 0]
            r.fx.explode(shell.x, shell.y, 24 + Math.random() * 14, col || TEAM[shell.i], style)
            shell = null
            wait = 150
          }
        }
      }
      r.holding = !!shell
      r.frame({ state: st, sim: null, aim: null, showArc: false }, dt / step)
    }
    r.overlay = (ctx, gpu) => {
      if (shell) {
        gpu?.lamp(shell.x, shell.y, 150, TEAM[shell.i], 0.8)
        const o = r.toWorld(0, 0)
        const u = r.toWorld(1, 0).x - o.x
        const dpr = cv.width / cv.clientWidth
        ctx.setTransform(dpr / u, 0, 0, dpr / u, (-o.x / u) * dpr, (-o.y / u) * dpr)
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        ctx.lineCap = 'round'
        const tr = shell.trail
        for (let k = 2; k < tr.length; k += 2) {
          const f = k / tr.length
          ctx.strokeStyle = TEAM[shell.i]
          ctx.globalAlpha = f * 0.7
          ctx.lineWidth = 4 * f
          ctx.beginPath()
          ctx.moveTo(tr[k - 2], tr[k - 1])
          ctx.lineTo(tr[k], tr[k + 1])
          ctx.stroke()
        }
        r.fx.glow(ctx, shell.x, shell.y, 16, TEAM[shell.i], 1)
        ctx.restore()
      }
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      unfollow()
      r.dispose()
    }
  }, [])

  return (
    <div className={`pointer-events-none fixed inset-0 ${hero ? 'backdrop-hero' : ''}`} aria-hidden>
      <div className="backdrop-scene absolute inset-0">
        <canvas ref={ref} className="absolute inset-0 h-full w-full" />
      </div>
      <div className="scene-vignette" />
    </div>
  )
}
