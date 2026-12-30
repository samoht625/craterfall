import { synthesize, type SynthJob } from './synth'

const scope = self as unknown as { onmessage: (e: MessageEvent<SynthJob>) => void; postMessage(m: unknown, t: Transferable[]): void }
scope.onmessage = (e) => {
  const data = synthesize(e.data)
  scope.postMessage({ job: e.data, data }, [data.buffer])
}
