import { useEffect, useImperativeHandle, useState, type Ref } from 'react'
import type { Callout } from './director'
import { TEAM } from './gfx/biome'

export interface CalloutHost {
  say: (c: Callout) => void
}

const BIG = new Set<Callout['kind']>(['intro', 'final', 'end'])

/** Announcements over the battlefield: one banner at a time in the middle, one strip under the scores. */
export function Callouts({ ref }: { ref: Ref<CalloutHost> }) {
  const [big, setBig] = useState<Callout | null>(null)
  const [small, setSmall] = useState<Callout | null>(null)
  useImperativeHandle(ref, () => ({
    say: (c) => {
      if (BIG.has(c.kind)) {
        setBig(c)
        setSmall(null)
      } else {
        setSmall(c)
        setBig((b) => (b?.kind === 'end' ? b : null))
      }
    },
  }), [])
  useEffect(() => {
    if (!big) return
    const t = setTimeout(() => setBig(null), big.ms)
    return () => clearTimeout(t)
  }, [big])
  useEffect(() => {
    if (!small) return
    const t = setTimeout(() => setSmall(null), small.ms)
    return () => clearTimeout(t)
  }, [small])
  return (
    <div className="callouts" aria-hidden>
      {[big, small].map((c) =>
        c ? (
          <div key={c.id} className={`callout callout-${c.kind} ${BIG.has(c.kind) ? 'big' : 'small'}`} style={{ ['--k' as string]: c.color, ['--ms' as string]: `${c.ms}ms` }}>
            <b className="head">{c.title}</b>
            {c.sub && <span>{c.sub}</span>}
          </div>
        ) : null,
      )}
    </div>
  )
}

/** Running score of both tanks across the match. */
export function ScoreChart({ log }: { log: { seat: number; points: number }[] }) {
  if (log.length < 4) return null
  const run = [0, 0]
  const pts: [number, number][] = [[0, 0]]
  for (const s of log) {
    run[s.seat] += s.points
    pts.push([run[0], run[1]])
  }
  const all = pts.flat()
  const lo = Math.min(0, ...all)
  const hi = Math.max(20, ...all)
  const y = (v: number) => 52 - ((v - lo) / (hi - lo)) * 48
  const line = (i: number) => pts.map((p, k) => `${((k / (pts.length - 1)) * 300).toFixed(1)},${y(p[i]).toFixed(1)}`).join(' ')
  return (
    <div className="well score-chart">
      <svg viewBox="0 0 300 56" preserveAspectRatio="none" role="img" aria-label="Score over the match">
        <line x1="0" x2="300" y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.15)" vectorEffect="non-scaling-stroke" />
        {[1, 0].map((i) => (
          <polyline key={i} points={line(i)} fill="none" stroke={TEAM[i]} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    </div>
  )
}
