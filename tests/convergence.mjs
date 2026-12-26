import { G, DAY, advance, norm, sub } from '../src/physics.ts'
import { levels, settings } from '../src/precision.ts'
import { begin, record, pin } from '../src/journal.ts'
import { scene } from '../src/scenes.ts'

// Sample all branches at the same boundaries, including the analytic period.
export function comparison() {
  const initial = scene('地月系统')
  const relative = (w) => sub(w.bodies[1].p, w.bodies[0].p)
  const r = norm(relative(initial)),
    mu = G * (initial.bodies[0].m + initial.bodies[1].m)
  const period = 2 * Math.PI * Math.sqrt(r ** 3 / mu),
    speed = 30 * DAY
  const results = levels.map((level) => {
    const world = Object.assign(structuredClone(initial), settings(level))
    let journal = begin(world, speed, level, '同一地月圆轨道'),
      steps = 0
    for (let i = 1; i <= 64; i++) {
      const result = advance(world, (period * i) / 64 - world.t)
      if (result.stop) throw Error(result.stop)
      steps += result.count
      journal = record(journal, world, 0)
      if (i === 32) journal = pin(journal, { world, speed }, '半个周期')
    }
    return {
      level,
      world,
      branch: journal.current,
      steps,
      error: norm(sub(relative(world), relative(initial))),
    }
  })
  const { world, branch: current } = results[1]
  const others = results
    .filter((r) => r.branch !== current)
    .reverse()
    .map(({ branch, world }) => ({ ...branch, head: { world, speed } }))
  return {
    save: { version: 3, world, speed, scene: '地月系统', journal: { current, others } },
    results,
    period,
  }
}
