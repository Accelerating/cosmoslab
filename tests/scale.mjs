import { performance } from 'node:perf_hooks'
import { comparison } from './convergence.mjs'
import { defaults, scene, template } from '../src/scenes.ts'
import { AU, orbitVelocity, advance, sub, norm } from '../src/physics.ts'

// CPU integration only. No measurement of render or message-passing costs.
for (const count of [32, 128, 512]) {
  const w = scene('空白宇宙')
  const star = template('恒星')
  w.bodies.push(star)
  for (let i = 1; i < count; i++) {
    const b = template('小行星'),
      phase = i * 2.39996322973,
      r = (1 + i / count) * AU
    b.p = [r * Math.cos(phase), r * Math.sin(phase), 0]
    b.v = orbitVelocity(b, star)
    w.bodies.push(b)
  }
  for (const high of [false, true]) {
    w.high = high
    const times = []
    for (let i = 0; i < 24; i++) {
      const then = performance.now()
      const result = advance(w, 1440)
      if (result.stop) throw Error(result.stop)
      if (i >= 4) times.push(performance.now() - then)
    }
    times.sort((a, b) => a - b)
    console.log(
      count,
      high ? 'high' : 'standard',
      'median 1440 s (ms)',
      times[10].toFixed(3),
      'worst',
      times.at(-1).toFixed(3),
    )
  }
}
const local = scene('地月系统')
const far = structuredClone(local)
far.bodies.forEach((body) => (body.p[0] += 4 * 9.46073e15))
const displacement = () =>
  sub(sub(far.bodies[1].p, far.bodies[0].p), sub(local.bodies[1].p, local.bodies[0].p))
console.log('Offset by 4 light years, initial relative position error (m)', norm(displacement()))
for (const w of [local, far]) advance(w, 86400)
console.log('Relative position error after 1 day (m)', norm(displacement()))

const { results } = comparison()
for (const { level, steps, error } of results)
  console.log('Earth-Moon orbit', level, steps, 'steps, endpoint error (m)', error.toFixed(2))
for (const resolution of [128, 512]) {
  const w = scene('行星碰撞', { ...defaults, resolution })
  const times = []
  for (let i = 0; i < 24; i++) {
    const start = performance.now()
    const result = advance(w, 3)
    if (result.stop) throw Error(result.stop)
    if (i >= 4) times.push(performance.now() - start)
  }
  console.log('SPH', resolution, 'median 3 s (ms)', times.sort((a, b) => a - b)[10].toFixed(3))
}
