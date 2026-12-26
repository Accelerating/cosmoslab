import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  climate,
  transition,
  luminosity,
  irradiance,
  evolve,
  composition,
  keys,
  phases,
  layer,
  FUSION,
  MELT,
  SIGMA,
} from '../src/climate.ts'
import { advance, step, DAY, AU, EARTH } from '../src/physics.ts'
import { template, scene } from '../src/scenes.ts'
import { validate } from '../src/save.ts'
const approx = (x, y, e = 1e-8) => assert.ok(Math.abs(x - y) < e, x + ' vs ' + y)
const file = (w) => ({ world: w, version: 3, scene: '冰海实验', speed: DAY })
test('Thermal radiation follows radius squared, T⁴ and inverse distance squared, independent of glow', () => {
  const star = template('恒星'),
    b = template('行星', 3)
  b.p = [AU, 0, 0]
  const f = irradiance(b, [star])
  approx(f, 1361, 5)
  star.glow = false
  assert.equal(irradiance(b, [star]), f)
  const sun2 = { ...star, p: [-AU, 0, 0] }
  approx(irradiance(b, [sun2, star]), 1.25 * f)
  star.stellarK *= 2
  approx(irradiance(b, [star]), 16 * f)
  star.r *= 2
  approx(irradiance(b, [star]), 64 * f)
  b.glow = true
  assert.equal(luminosity(b), 0)
})
test('Equilibrium and outgoing flux agree with the global mean grey-body model', () => {
  const a = template('恒星'),
    b = template('行星', 3)
  b.p = [AU, 0, 0]
  const c = climate(b, [a])
  approx(c.absorbed, 238.5, 1)
  approx(c.equilibrium, 288, 2)
  b.surface.temperature = c.equilibrium
  evolve(b, [a], DAY * 365)
  approx(b.surface.temperature, c.equilibrium, 1e-6)
  b.surface.pressure = 0
  approx(climate(b, [a]).emission, SIGMA * b.surface.temperature ** 4)
  b.surface.albedo = 1
  assert.equal(climate(b, [a]).absorbed, 0)
})
test('Water boiling point varies with pressure and no liquid is present below the triple point', () => {
  approx(transition(101325), 373.124, 0.01)
  approx(transition(1e6), 453.03, 0.05)
  approx(transition(1000), 280.12, 0.05)
  const b = template('行星', 3)
  b.surface.pressure = 100
  for (const t of [200, transition(100), 300]) {
    b.surface.temperature = t
    const p = phases(b)
    assert.equal(p.liquid, 0)
    approx(p.ice + p.vapor, 1)
  }
})
test('Melting plateau consumes the expected latent heat and survives save/load', () => {
  const w = scene('冰海实验')
  const [star, b] = w.bodies
  b.surface.temperature = MELT
  const initial = climate(b, [star])
  const dt = (layer(b).water * FUSION * 0.33) / initial.net
  evolve(b, [star], dt)
  assert.equal(b.surface.temperature, MELT)
  approx(phases(b).liquid, 0.33)
  const resumed = validate(JSON.parse(JSON.stringify(file(w)))).world
  advance(resumed, DAY)
  advance(w, DAY)
  assert.deepEqual(resumed, w)
})
test('Ice experiment heats, boils, cools and refreezes without creating or losing water', () => {
  const w = scene('冰海实验')
  const mass = w.bodies[1].m * w.bodies[1].surface.mix.water
  const run = (days, k) => {
    w.bodies[0].stellarK = k
    for (let i = 0; i < days; i++) {
      const result = advance(w, DAY)
      assert.equal(result.stop, undefined)
      const b = w.bodies[1],
        p = phases(b)
      approx(p.ice + p.liquid + p.vapor, 1)
      assert.ok(Object.values(p).every((x) => x >= 0 && x <= 1))
      assert.equal(b.m * b.surface.mix.water, mass)
    }
    return phases(w.bodies[1])
  }
  assert.equal(phases(w.bodies[1]).ice, 1)
  assert.ok(run(90, 6500).liquid > 0.9)
  assert.equal(run(60, 8500).vapor, 1)
  assert.equal(run(120, 3900).ice, 1)
})
test('Dry, isolated bodies cool without overshooting absolute zero', () => {
  const b = template('小行星')
  evolve(b, [], 1e12)
  assert.ok(b.surface.temperature > 0 && b.surface.temperature < 230)
  assert.deepEqual(phases(b), { ice: 0, liquid: 0, vapor: 0 })
})
test('Bulk mass of each material survives an inelastic merger', () => {
  const w = scene('冰海实验')
  const a = template('行星'),
    b = template('行星')
  b.m = 2 * EARTH
  a.surface.mix = composition(0.3, 0.08)
  b.surface.mix = composition(0.6, 0.04)
  a.p = [-7e6, 0, 0]
  b.p = [7e6, 0, 0]
  a.v = [1e5, 0, 0]
  b.v = [-1e5, 0, 0]
  w.simple = true
  w.bodies = [a, b]
  step(w, 10)
  assert.equal(w.bodies.length, 1)
  const merged = w.bodies[0]
  for (const key of keys)
    approx(merged.surface.mix[key], (a.surface.mix[key] + 2 * b.surface.mix[key]) / 3)
  validate(file(w))
})
test('V0.1 migration preserves orbital state and does not mutate the input', () => {
  const world = scene('太阳系')
  for (const b of world.bodies) {
    delete b.surface
    delete b.stellarK
  }
  const before = structuredClone(world)
  const migrated = validate({ version: 1, world, scene: '太阳系', speed: DAY })
  assert.equal(migrated.version, 3)
  assert.deepEqual(before, world)
  assert.equal(migrated.world.bodies[0].stellarK, 5772)
  assert.equal(migrated.world.bodies[3].surface.temperature, 288)
  assert.deepEqual(
    migrated.world.bodies.map((b) => b.v),
    world.bodies.map((b) => b.v),
  )
})
test('Reject missing or invalid climate fields, including impossible phase progress', () => {
  for (const patch of [
    (s) => (s.temperature = -1),
    (s) => (s.progress = 0.1),
    (s) => (s.pressure = Infinity),
    (s) => (s.albedo = 1.1),
    (s) => (s.greenhouse = 1),
    (s) => (s.mix.iron = 1),
    (s) => (s.terrain = -5),
  ]) {
    const w = scene('冰海实验')
    patch(w.bodies[1].surface)
    assert.throws(() => validate(file(w)))
  }
  const w = scene('冰海实验')
  delete w.bodies[1].surface
  assert.throws(() => validate(file(w)))
})
