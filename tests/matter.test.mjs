import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scene, template } from '../src/scenes.ts'
import { advance, AU, DAY, norm, sub, mul, add, zero, dot, stepSize } from '../src/physics.ts'
import {
  parameters,
  cold,
  makeCloud,
  cloudField,
  cloudStats,
  kernel,
  cloudBoundary,
} from '../src/matter.ts'
import { begin, differences, fork, reading } from '../src/journal.ts'
import { validate } from '../src/save.ts'

const year = 365 * DAY
const world = (recipe = {}) => ({
  ...scene('空白宇宙'),
  cloud: makeCloud({ ...cold, count: 128, ...recipe }),
})

test('SPH kernel has unit integral, compact support and an isolated particle self density', () => {
  let integral = 0
  for (let i = 0; i < 2000; i++) {
    const q = (i + 0.5) / 1000
    integral += (4 * q * q * kernel(q)) / 1000
  }
  assert.ok(Math.abs(integral - 1) < 1e-10)
  assert.equal(kernel(2), 0)
  assert.equal(kernel(3), 0)
  const { cloud: c } = world()
  c.particles[0].p = [100 * AU, 0, 0]
  const { h, gasMass } = parameters(c.recipe)
  const { rho } = cloudField(c, [], [])
  assert.ok(Math.abs((rho[0] * Math.PI * h ** 3) / gasMass - 1) < 1e-12)
  assert.ok(Math.max(...rho) > rho[0])
})

test('Mass fractions, mirror symmetry and reproducible twin seeds at all resolutions', () => {
  for (const count of [128, 256, 512])
    for (const dust of [0, 1, 30]) {
      const w = world({ count, dust, twin: true })
      const c = w.cloud
      const p = parameters(c.recipe)
      assert.equal(((p.dustMass * p.dust) / p.mass) * 100 === 0, dust === 0)
      assert.ok(Math.abs(((p.dustMass * p.dust) / p.mass) * 100 - dust) < 1e-12)
      assert.deepEqual(makeCloud(c.recipe), c)
      assert.equal(norm(cloudStats(c).center), 0)
      const r = reading(w)
      assert.equal(norm(r.momentum), 0)
      assert.ok(Math.abs(r.mass / p.mass - 1) < 1e-13)
    }
})

test('Pressure changes gas acceleration, dust is pressureless and linear drag dissipates relative motion', () => {
  const c = world({ spin: 0 }).cloud
  const { gas, dustMass, gasMass } = parameters(c.recipe)
  const a = cloudField(c, [], []).acc
  const hot = cloudField({ ...c, recipe: { ...c.recipe, temperature: 300 } }, [], []).acc
  assert.ok(dot(sub(hot[0], a[0]), c.particles[0].p) > 0)
  assert.deepEqual(a.slice(gas), hot.slice(gas))
  c.particles[gas].v = [100, 50, 20]
  const drift = cloudField(c, [], []).acc.map((v, i) => mul(sub(v, a[i]), i < gas ? gasMass : dustMass))
  assert.ok(dot(drift[gas], c.particles[gas].v) < 0)
  assert.ok(norm(drift.reduce(add, zero())) / norm(drift[gas]) < 1e-11)
})

test('Temperature reverses the size trend, high precision reduces the time step', () => {
  const a = world(),
    b = world({ temperature: 240 })
  const r = cloudStats(a.cloud).rms
  assert.ok(stepSize({ ...a, high: true }) < stepSize(a))
  for (const w of [a, b]) {
    const result = advance(w, 70 * year)
    assert.equal(result.stop, undefined)
    assert.equal(w.t, 70 * year)
  }
  assert.ok(cloudStats(a.cloud).rms < 0.93 * r)
  assert.ok(cloudStats(b.cloud).rms > 2 * r)
})

test('Gas, dust and an off-axis star gravitate mutually and conserve mass and both momenta', () => {
  const w = world({ twin: true })
  w.bodies = [{ ...template('恒星'), p: [24 * AU, 11 * AU, 0] }]
  const a = reading(w)
  assert.equal(advance(w, 4 * year).stop, undefined)
  assert.ok(w.bodies[0].v[0] < 0)
  assert.ok(cloudStats(w.cloud).center[0] > 0)
  const [dm, dp, dl] = differences(a, reading(w))
  assert.equal(dm, 0)
  assert.ok(dp / a.scale[0] < 1e-11)
  assert.ok(dl / a.scale[1] < 1e-11)
})

test('Boundary crossing is detected even on a full transit, unsupported contact leaves the state intact', () => {
  for (const kind of ['恒星', '黑洞']) {
    const w = world()
    const b = template(kind)
    w.bodies.push(b)
    const c = w.cloud
    c.particles[0].p = [200 * b.r, 0, 0]
    const moved = structuredClone(c)
    moved.particles[0].p = [-200 * b.r, 0, 0]
    assert.match(cloudBoundary(c, [b], [b], moved), /触及/)
    c.particles[0].p = [b.r * (kind === '黑洞' ? 90 : 0.9), 0, 0]
    const before = structuredClone(w)
    assert.match(advance(w, DAY).stop, /触及/)
    assert.deepEqual(w, before)
  }
})

test('Cloud checkpoints remain independent and replayable, including validation of archived branches', () => {
  const w = world()
  const journal = begin(w, year)
  advance(w, year)
  const book = fork(
    journal,
    { world: w, speed: year },
    { ...journal.current.start, label: '开始' },
    '热云',
  )
  const save = {
    world: structuredClone(book.current.start.world),
    speed: year,
    journal: book,
    scene: '星云实验',
    version: 3,
  }
  const copy = validate(JSON.parse(JSON.stringify(save)))
  advance(copy.world, year)
  assert.deepEqual(copy.world, w)
  assert.notDeepEqual(copy.world, copy.journal.current.start.world)
  for (const invalid of [
    (c) => c.particles.pop(),
    (c) => (c.particles[3].v[1] = Infinity),
    (c) => (c.recipe.dust = 101),
    (c) => (c.recipe.count = 20000),
    (c) => (c.recipe.temperature = -1),
    (c) => (c.recipe.center = null),
  ]) {
    const broken = structuredClone(save)
    invalid(broken.journal.others[0].head.world.cloud)
    assert.throws(() => validate(broken), /物质云/)
  }
})
