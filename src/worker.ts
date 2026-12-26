import { advance, predict } from './physics.ts'
self.onmessage = ({ data }) => {
  const { w, duration, one, preview, until, frames = 1 } = data
  const size =
    (w.bodies.length + (w.cloud?.particles.length ?? w.hydro?.particles.length ?? 0) * 0.55) ** 2
  if (preview) {
    self.postMessage(predict(w, duration, Math.max(1, Math.floor(2400000 / (size + 1)))))
    return
  }
  const started = performance.now()
  let substeps = 0
  const reply = (stop?: string) =>
    self.postMessage({ w, stop, substeps, ms: performance.now() - started })
  // A delayed animation frame batches multiple simulation requests. Keep their
  // integration boundaries independent of the refresh rate.
  let budget = Math.max(1, Math.floor((w.hydro ? 350000 : 70000) / (size + 20)))
  // During alignment, batch more normal frames per reply without changing
  // the size of a step. Leave a denser series of samples near the target.
  const batch = until === undefined ? frames : Math.max(frames, Math.ceil((until - w.t) / duration / 36))
  for (let i = 0; i < batch && budget > 0; i++) {
    if (until !== undefined && w.t >= until) break
    const span = until === undefined ? duration : Math.min(duration, until - w.t)
    if (w.t + span === w.t) {
      reply('当前步长已达数值精度极限')
      return
    }
    const { count, stop } = advance(w, span, one, false, budget)
    substeps += count
    if (stop) {
      reply(stop)
      return
    }
    budget -= count
  }
  reply()
}
