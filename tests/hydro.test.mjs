import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { scene, defaults } from '../src/scenes.ts'
import { advance, predict, stepSize, sub, norm, schwarz } from '../src/physics.ts'
import { reading, differences, begin, pin } from '../src/journal.ts'
import { fluidStats, fluidField, sampleMass, taken } from '../src/hydro.ts'
import { validate } from '../src/save.ts'

const experiment = (name = '行星碰撞', options = {}) =>
  scene(name, { ...defaults, resolution: 128, ...options })
const save = (world) => ({ version: 3, scene: world.hydro.mode, world, speed: 600 })
const conserve = (a, w) => {
  const delta = differences(a, reading(w))
  for (const [i, scale] of [a.mass, ...a.scale.slice(0, 2)].entries())
    assert.ok(Math.abs(delta[i]) / scale < 1e-11, 'conservation channel ' + i)
}
function total(w) {
  const c = w.hydro
  const { rho } = fluidField(c, w.bodies[0])
  return reading(w).energy + sampleMass(c) * c.particles.reduce((u, b, i) => u + b.k * rho[i], 0)
}
test('Presets retain their masses, centre and velocity at each resolution', () => {
  for (const name of ['行星碰撞', '潮汐解体', '黑洞吸积']) {
    const base = scene(name)
    for (const resolution of [128, 256, 512]) {
      const w = experiment(name, { resolution })
      assert.equal(w.hydro.particles.length, resolution)
      assert.equal(w.bodies.length, name === '行星碰撞' ? 0 : 1)
      const a = reading(base),
        b = reading(w)
      assert.ok(Math.abs(a.mass - b.mass) < 1e-12 * a.mass)
      assert.ok(norm(sub(a.momentum, b.momentum)) < 1e-12 * a.scale[0])
      assert.ok(
        norm(
          fluidStats(w.hydro).center.map((x, i) => x - (name === '行星碰撞' ? 0 : base.bodies[1].p[i])),
        ) <
          1e-11 * w.hydro.gap,
      )
      validate(save(w))
    }
  }
})
test('Pressure impulses are symmetric and viscosity heats only approaching pairs', () => {
  const c = experiment().hydro
  c.particles = c.particles.slice(0, 2)
  for (const sign of [1, -1]) {
    c.particles[0].p = [0, 0, 0]
    c.particles[1].p = [c.h, 0, 0]
    c.particles[0].v = [sign * 100, 0, 0]
    c.particles[1].v = [0, 0, 0]
    const { heating, acc } = fluidField(c)
    assert.equal(heating[0] > 0, sign > 0)
    assert.equal(heating[0], heating[1])
    assert.equal(acc[0][0], -acc[1][0])
  }
})
test('Impact converts kinetic energy to heat. Shorter steps reduce total energy error', () => {
  const w = experiment(),
    high = structuredClone(w)
  high.high = true
  assert.ok(stepSize(high) < stepSize(w))
  const energy = total(w),
    initial = reading(w)
  for (const state of [w, high]) {
    assert.equal(advance(state, 3600).stop, undefined)
    assert.equal(state.events.filter((e) => e.text.includes('相遇')).length, 1)
    assert.ok(state.hydro.dissipated > 5e32)
    assert.equal(state.hydro.particles.length, 128)
    conserve(initial, state)
  }
  const err = (x) => Math.abs(total(x) - energy) / initial.scale[2]
  assert.ok(err(w) < 0.001 && err(high) < err(w))
  const slow = experiment('行星碰撞', { speed: 1.2 })
  advance(slow, 3600)
  assert.ok(slow.hydro.dissipated < w.hydro.dissipated)
})
test('Tidal shear spreads the inner moon, while an outer moon stays compact', () => {
  const inner = experiment('潮汐解体'),
    outer = experiment('潮汐解体', { distance: 1.2 })
  for (const w of [inner, outer]) {
    const a = reading(w)
    assert.equal(advance(w, 14000).stop, undefined)
    conserve(a, w)
  }
  assert.ok(inner.hydro.stretched && !outer.hydro.stretched)
  assert.ok(fluidStats(inner.hydro).rms > 5 * fluidStats(outer.hydro).rms)
})
for (const donor of ['恒星', '气态行星'])
  test(donor + ' is partly captured and transfers momentum and angular momentum to the sink', () => {
    const w = experiment('黑洞吸积', { donor })
    const mass = w.bodies[0].m,
      a = reading(w)
    assert.equal(advance(w, 13000).stop, undefined)
    const b = w.bodies[0]
    assert.ok(taken(w.hydro) > 0 && taken(w.hydro) < w.hydro.mass)
    assert.ok(norm(b.disk.angular) > 0)
    assert.ok(Math.abs(mass + taken(w.hydro) - b.m) < 1e-12 * b.m)
    assert.equal(b.r, schwarz(b.m))
    assert.ok(w.hydro.sink >= 100 * b.r)
    assert.equal(w.events.filter((e) => e.text.includes('首次捕获')).length, 1)
    conserve(a, w)
    const copy = validate(JSON.parse(JSON.stringify(save(w)))).world
    advance(w, 100)
    advance(copy, 100)
    assert.deepEqual(w, copy)
  })
test('Preview leaves particle states untouched. Invalid samples and snapshots fail validation', () => {
  const w = experiment('黑洞吸积'),
    initial = structuredClone(w)
  predict(w, 200, 5)
  assert.deepEqual(w, initial)
  const data = { ...save(w), journal: pin(begin(w, 600), { world: w, speed: 600 }, '起点') }
  for (const corrupt of [
    (x) => (x.world.hydro.particles[1].tag = 0),
    (x) => x.world.hydro.particles.pop(),
    (x) => (x.world.hydro.particles[0].v[2] = Infinity),
    (x) => (x.world.hydro.particles[0].k = -1),
    (x) => (x.world.hydro.h = 0),
    (x) => (x.world.hydro.sink *= 2),
    (x) => (x.world.experiment.resolution = 512),
    (x) => (x.world.bodies[0].m *= 2),
    (x) => (x.world.simple = true),
    (x) => (x.journal.current.marks[0].world.hydro.particles[0].heat = NaN),
  ]) {
    const copy = structuredClone(data)
    corrupt(copy)
    assert.throws(() => validate(copy))
  }
})
test('Published fluid saves resume from snapshots and keep the control branch', () => {
  for (const kind of ['impact', 'tides', 'accretion']) {
    const { journal, world, speed } = validate(
      JSON.parse(readFileSync('docs/v0.11-' + kind + '.json', 'utf8')),
    )
    const from = journal.current.marks[1].world
    for (let i = 0; i < 900 && from.t < world.t; i++) advance(from, speed / 60)
    assert.equal(from.t, world.t)
    assert.equal(from.hydro.particles.length, world.hydro.particles.length)
    assert.ok(Math.abs(from.hydro.dissipated / world.hydro.dissipated - 1) < 1e-8)
    if (kind === 'tides') assert.equal(journal.others[0].head.world.t, world.t)
  }
})
