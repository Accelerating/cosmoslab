import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profile, inertia, standardInterior, temperatures, layerIssue } from '../src/interior.ts'
import { template, scene, defaults } from '../src/scenes.ts'
import { G, DAY, norm, sub, volume, advance } from '../src/physics.ts'
import { begin, edits, reading } from '../src/journal.ts'
import { validate } from '../src/save.ts'
import { composition } from '../src/climate.ts'

function near(a, b, tolerance = 1e-11) {
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), a + ' vs ' + b)
}
const earth = () => ({ ...template('行星', 3), interior: { ...standardInterior } })
test('Equal shell densities reproduce the homogeneous pressure, gravity and moment of inertia', () => {
  const b = earth()
  b.interior.coreDensity = b.interior.crustDensity = 1
  const p = profile(b, b.interior)
  const center = (3 * G * b.m ** 2) / (8 * Math.PI * b.r ** 4)
  near(inertia(b), 0.4 * b.m * b.r ** 2)
  for (let n = 0; n <= 100; n++) {
    const x = n / 100,
      q = p.probe(x)
    near(q.pa, b.surface.pressure + center * (1 - x * x))
    near(q.gravity, (x * G * b.m) / b.r ** 2)
    near(q.mass, x ** 3 * b.m)
  }
})
test('Layer boundaries close the rock, iron, water and volume budgets, including thin crusts', () => {
  for (const iron of [0.01, 0.32, 0.9])
    for (const crust of [0.005, 0.35]) {
      const b = earth()
      b.surface.mix = composition(iron, 0.02)
      b.interior.crust = crust
      const p = profile(b, b.interior)
      const [c, m, s] = p.layers
      near(c.fraction, iron)
      near(m.fraction, b.surface.mix.rock * (1 - crust))
      near(s.fraction, b.surface.mix.rock * crust + 0.02)
      near(c.density / m.density, b.interior.coreDensity)
      near(s.density / m.density, b.interior.crustDensity)
      for (const l of p.layers) {
        near((volume(b.r * l.hi) - volume(b.r * l.lo)) * l.density, l.fraction * b.m)
        const q = p.probe(l.hi)
        near(q.pa, l.outerPa)
        near(q.temperature, l.outerK)
        near(q.mass, (l.enclosed + l.fraction) * b.m)
        const mid = (l.hi + l.lo) / 2,
          h = 1e-6
        near(
          (p.probe(mid - h).pa - p.probe(mid + h).pa) / (2 * h * b.r),
          l.density * p.probe(mid).gravity,
          1e-7,
        )
      }
      near(p.probe(0).gravity, 0)
      near(p.probe(1).gravity, (G * b.m) / b.r ** 2)
      assert.ok(inertia(b) < inertia({ ...b, interior: undefined }))
    }
})
test('Preset temperature changes phase without altering pressure and surface water stays separate', () => {
  const b = earth(),
    i = b.interior
  const cold = profile(b, { ...i, ...temperatures.冷却 }),
    normal = profile(b, i),
    hot = profile(b, { ...i, ...temperatures.岩浆海 })
  near(normal.centerPa, 334.134e9, 1e-5)
  assert.equal(hot.centerPa, cold.centerPa)
  assert.equal(cold.melt, 0)
  assert.ok(normal.melt > 0 && normal.melt < 0.1 && hot.melt > 0.99)
  assert.equal(normal.probe(0).melt, 0)
  assert.equal(hot.probe(1).temperature, b.surface.temperature)
  b.surface.mix = composition(0.4, 0.02)
  const wet = profile(b, { ...i, ...temperatures.岩浆海 })
  near(
    wet.melt,
    (0.4 * wet.melts[0] + 0.58 * ((1 - i.crust) * wet.melts[1] + i.crust * wet.melts[2])) / 0.98,
  )
  b.m *= 3
  assert.ok(profile(b, i).extrapolated)
})
test('Interior settings round-trip through saves, validate in journal frames and remain optional', () => {
  const world = scene('地月系统')
  const save = { world, speed: DAY, scene: '地月系统', version: 3 }
  const before = structuredClone(world.bodies[0])
  validate(save)
  world.bodies[0].interior = { ...standardInterior }
  save.journal = begin(world, DAY)
  const copy = JSON.parse(JSON.stringify(save))
  assert.deepEqual(validate(copy), copy)
  assert.ok(edits(before, world.bodies[0]).join().includes('三层'))
  for (const i of [
    null,
    {},
    { ...standardInterior, centerK: -1 },
    { ...standardInterior, crust: 0 },
    { ...standardInterior, coreDensity: Infinity },
    { ...standardInterior, crustDensity: 1.1 },
  ]) {
    const next = structuredClone(save)
    next.journal.current.start.world.bodies[0].interior = i
    assert.throws(() => validate(next))
  }
  for (const b of [template('行星', 5), template('恒星'), template('黑洞')]) assert.ok(layerIssue(b))
  world.bodies[0].surface.mix = composition(0.2, 0.5)
  assert.throws(() => validate(save))
})
test('Collisions redistribute the spin of a layered body and record the return to homogeneous products', () => {
  for (const settings of [defaults, { ...defaults, speed: 1.2, angle: 5 }]) {
    const w = scene('行星碰撞', settings)
    w.bodies[0].interior = { ...standardInterior }
    const initial = reading(w)
    advance(w, settings === defaults ? 1500 : 5000)
    assert.ok(w.events[0].detail[0].includes('均质'))
    assert.ok(w.bodies.every((b) => !b.interior))
    assert.ok(norm(sub(initial.angular, reading(w).angular)) < initial.scale[1] * 1e-10)
    validate({ world: w, speed: 600, scene: '行星碰撞', version: 3 })
  }
})
