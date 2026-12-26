import { test } from 'node:test'
import assert from 'node:assert/strict'
import { advance, predict, add, cross, mul, norm, sub, unit, zero, DAY } from '../src/physics.ts'
import { scene, defaults } from '../src/scenes.ts'
import { impact, tide, resolveImpact, applyTides } from '../src/encounters.ts'
import { composition, keys } from '../src/climate.ts'
import { validate } from '../src/save.ts'

const collision = (patch = {}) => scene('行星碰撞', { ...defaults, ...patch })
const check = (w) =>
  validate({
    world: w,
    scene: w.events[0]?.encounter?.stream ? '潮汐解体' : '行星碰撞',
    speed: 600,
    version: 3,
  })
const sum = (bodies, f) => bodies.reduce((s, b) => s + f(b), 0)
const total = (bodies, f) => bodies.reduce((s, b) => add(s, f(b)), zero())
const spin = (b) => mul(unit(b.axis), (0.4 * b.m * b.r ** 2 * 2 * Math.PI) / b.spin)
const angular = (b) => add(spin(b), mul(cross(b.p, b.v), b.m))
function conserved(before, after) {
  for (const prop of [
    (b) => b.m,
    (b) => b.r ** 3,
    ...keys.map((key) => (b) => b.m * b.surface.mix[key]),
  ]) {
    const v = sum(before, prop)
    assert.ok(Math.abs(v - sum(after, prop)) <= v * 2e-13)
  }
  for (const prop of [(b) => mul(b.p, b.m), (b) => mul(b.v, b.m), angular]) {
    const scale = sum(before, (b) => norm(prop(b)))
    const error = norm(sub(total(before, prop), total(after, prop)))
    assert.ok(error <= scale * 1e-11, 'relative drift ' + error / scale)
  }
}
test('Low-speed merger retains composition, angular momentum and impact scar', () => {
  const w = collision({ speed: 1.2, angle: 5 })
  const before = structuredClone(w.bodies)
  advance(w, 5000)
  assert.equal(w.events[0].encounter.kind, '合并')
  assert.equal(w.bodies.length, 1)
  assert.ok(w.bodies[0].crater.size > 0)
  assert.ok(w.bodies[0].surface.temperature > 288)
  const initial = total(before, angular)
  assert.ok(norm(sub(total(w.bodies, angular), initial)) < norm(initial) * 1e-10)
  check(w)
})
test('Impact contact parameters, conservation and reaccretion at both precisions', () => {
  for (const high of [false, true]) {
    const w = collision()
    w.high = high
    const initial = structuredClone(w.bodies)
    advance(w, 1500)
    const event = w.events[0],
      c = event.encounter
    assert.equal(c.kind, '破碎')
    assert.ok(Math.abs(c.angle - 12) < 0.02 && Math.abs(c.speed / 1000 - 29.08) < 0.02)
    assert.ok(c.heat > 0 && c.heat <= event.loss * 1.000001e-6)
    assert.equal(w.bodies.filter((b) => b.debris).length, 12)
    assert.deepEqual(
      c.products,
      w.bodies.map((b) => b.id),
    )
    assert.deepEqual(
      event.from,
      initial.map((b) => b.id),
    )
    check(w)
    advance(w, 16000, false, false, 20000)
    assert.equal(w.bodies.length, 1)
    assert.equal(w.events.filter((e) => e.encounter.kind === '再聚集').length, 12)
    assert.equal(w.events.at(-1).to, w.bodies[0].id)
    check(w)
  }
})
test('Fragment generation preserves material mass, volume, centre of mass, momentum and spin plus orbital momentum', () => {
  const w = collision()
  const [a, b] = w.bodies
  b.p = add(a.p, [a.r + b.r, 0, 0])
  a.v = [20000, 1800, 4100]
  b.v = [-14300, 1600, 0]
  b.m *= 0.8
  const before = structuredClone(w.bodies)
  resolveImpact(w, 0, 1)
  assert.equal(w.events[0].encounter.kind, '破碎')
  conserved(before, w.bodies)
  check(w)
})
test('Grazing contact retains both IDs and separates with reduced relative speed', () => {
  const w = collision({ speed: 2, angle: 65 })
  const initial = total(w.bodies, angular)
  const ids = w.bodies.map((b) => b.id)
  advance(w, 4500)
  assert.deepEqual(
    w.bodies.map((b) => b.id),
    ids,
  )
  assert.equal(w.events.length, 1)
  const e = w.events[0]
  assert.equal(e.encounter.kind, '擦碰')
  assert.ok(norm(sub(initial, total(w.bodies, angular))) < norm(initial) * 1e-11)
  assert.ok(impact(...w.bodies).speed < e.encounter.speed)
  assert.ok(e.loss > 0 && e.encounter.heat > 0)
  check(w)
})
test('Strength of small bodies affects both disruption criteria', () => {
  const [a, b] = collision().bodies
  for (const x of [a, b]) {
    x.r = 10000
    x.m = 1e16
    x.surface.mix = composition(0, 1)
  }
  const q = impact(a, b).severity,
    d = tide(b, a).radius
  b.surface.mix = composition(1, 0)
  assert.ok(impact(a, b).severity < q && tide(b, a).radius < d)
})
test('Tidal exposure is finite, resets outside, and leaves the forecast input intact', () => {
  const w = scene('潮汐解体')
  const original = structuredClone(w)
  assert.match(predict(w, 4000).reason, /潮汐解体/)
  assert.deepEqual(w, original)
  advance(w, 400)
  assert.ok(w.bodies[1].strain > 0 && w.bodies[1].strain < 1)
  const stable = scene('潮汐解体', { ...defaults, distance: 1.2 })
  stable.bodies[1].strain = w.bodies[1].strain
  advance(stable, DAY, false, false, 10000)
  assert.equal(stable.bodies[1].strain, 0)
  assert.equal(stable.events.length, 0)
})
test('Tidal debris conserves bulk and angular quantities and resumes with intact ring data', () => {
  const w = scene('潮汐解体'),
    before = structuredClone(w.bodies)
  applyTides(w, 1400, false)
  assert.equal(w.bodies.length, 17)
  assert.equal(w.events[0].encounter.stream.host, before[0].id)
  conserved(before.slice(1), w.bodies.slice(1))
  const restored = check(JSON.parse(JSON.stringify(w))).world
  for (const world of [w, restored]) advance(world, 15000)
  assert.equal(JSON.stringify(restored), JSON.stringify(w))
  check(w)
})
test('Insufficient debris budget is explicit and merge-only mode preserves legacy collisions', () => {
  const w = collision()
  w.limit = 16
  for (let i = 0; i < 14; i++)
    w.bodies.push({ ...w.bodies[0], debris: true, id: crypto.randomUUID(), p: [1e10 * (i + 1), 0, 0] })
  advance(w, 1600)
  assert.equal(w.events[0].encounter.limited, true)
  assert.equal(w.bodies.length, 15)
  const old = { world: collision(), version: 2, scene: '行星碰撞', speed: 600 }
  const current = validate(old)
  assert.equal(current.version, 3)
  assert.equal(old.world.simple, undefined)
  advance(current.world, 2000)
  assert.equal(current.world.bodies.length, 1)
  assert.equal(current.world.events[0].encounter.heat, 0)
  const tidal = scene('潮汐解体')
  tidal.simple = true
  advance(tidal, 6000)
  assert.equal(tidal.events.length, 0)
})
test('Invalid event geometry and experiment parameters are rejected before load', () => {
  const w = scene('潮汐解体')
  advance(w, 1400)
  for (const change of [
    (x) => (x.bodies[1].debris = 'yes'),
    (x) => (x.bodies[1].strain = 2),
    (x) => (x.bodies[1].crater = { size: 2, direction: [1, 0, 0] }),
    (x) => (x.limit = 5000),
    (x) => (x.experiment.distance = -1),
    (x) => (x.events[0].encounter.masses = []),
    (x) => (x.events[0].encounter.stream.radius = 0),
    (x) => (x.events[0].encounter.stream.axis = [NaN, 0, 1]),
    (x) => (x.events[0].encounter.products = ['bad']),
  ]) {
    const copy = structuredClone(w)
    change(copy)
    assert.throws(() => check(copy))
  }
})
test('Incoming two-body orbit reaches all 272 sampled contact configurations', () => {
  const outcomes = new Set()
  for (let i = 10; i <= 40; i += 2) {
    for (let angle = 0; angle <= 80; angle += 5) {
      const w = collision({ speed: i / 10, angle })
      const { stop } = advance(w, 8000, false, false, 6000)
      assert.equal(stop, undefined)
      const c = w.events[0].encounter
      assert.ok(!c.limited && Math.abs(c.angle - angle) < 0.005)
      outcomes.add(c.kind)
      check(w)
    }
  }
  assert.deepEqual(outcomes, new Set(['合并', '擦碰', '破碎']))
})
