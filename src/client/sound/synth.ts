import type { Buf } from './dsp'
import { renderInstrument } from './music'
import { renderLoop, renderSfx, type Loop, type Sfx } from './sfx'

/** One sound to render ahead of use. */
export type SynthJob = { kind: 'sfx'; key: string; name: Sfx; take: number } | { kind: 'loop'; key: string; name: Loop } | { kind: 'music'; key: string }

export function synthesize(job: SynthJob): Buf {
  switch (job.kind) {
    case 'sfx':
      return renderSfx(job.name, job.take)
    case 'loop':
      return renderLoop(job.name)
    case 'music':
      return renderInstrument(job.key)
    default: {
      const never: never = job
      return never
    }
  }
}
