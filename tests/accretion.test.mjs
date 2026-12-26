import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diskLight, overflow, transfer } from '../src/accretion.ts'
import { scene, defaults, template } from '../src/scenes.ts'
import { advance, add, sub, norm, unit, mul, zero, cross, schwarz, predict } from '../src/physics.ts'
import { validate } from '../src/save.ts'

const experiment = (donor = '恒星') => scene('黑洞吸积', { ...defaults, donor })
const save = (w) => ({ version: 3, scene: '黑洞吸积', world: w, speed: 600 })
const sum = (w, f) => w.bodies.reduce((v, b) => add(v, f(b)), zero())
function angular(b) {
  const spin =
    b.kind === '黑洞'
      ? (b.disk?.angular ?? zero())
      : mul(unit(b.axis), (0.8 * Math.PI * b.m * b.r ** 2) / b.spin)
  return add(mul(cross(b.p, b.v), b.m), spin)
}
for (const donor of ['恒星', '气态行星']) {
  test(
    donor +
      ' progressively overflows, conserves mass, momentum and angular momentum and leaves a fading disk',
    () => {
      const w = experiment(donor)
      const [hole, body] = w.bodies
      const initial = hole.m + body.m
      const L = sum(w, angular)
      assert.ok(overflow(body, [hole]).fill < 1)
      assert.equal(advance(w, 1200).stop, undefined)
      assert.equal(w.bodies[1].m, body.m)
      assert.equal(w.bodies[0].disk, undefined)
      assert.equal(advance(w, 4200).stop, undefined)
      const [h, b] = w.bodies
      assert.ok(b.m < body.m && b.m > 0 && h.m > hole.m)
      assert.ok(Math.abs((b.m + b.shed) / body.m - 1) < 1e-12)
      assert.ok(Math.abs(b.r ** 3 / b.m / (body.r ** 3 / body.m) - 1) < 1e-12)
      assert.ok(Math.abs((h.m + b.m) / initial - 1) < 1e-12)
      assert.ok(norm(sum(w, (a) => mul(a.p, a.m))) < body.m * norm(body.p) * 1e-11)
      assert.ok(norm(sum(w, (a) => mul(a.v, a.m))) < body.m * norm(body.v) * 1e-11)
      assert.ok(norm(sub(sum(w, angular), L)) < norm(L) * 1e-11)
      assert.equal(h.r, schwarz(h.m))
      assert.equal(w.events.length, 1)
      assert.equal(advance(w, 16000).stop, undefined)
      assert.equal(w.bodies.length, 1)
      assert.ok(Math.abs(w.bodies[0].m / initial - 1) < 1e-12)
      assert.ok(norm(sub(sum(w, angular), L)) < norm(L) * 1e-11)
      assert.equal(w.events.length, 2)
      assert.deepEqual(w.events[1].from, [body.id])
      assert.equal(w.events[1].to, hole.id)
      const disk = w.bodies[0].disk
      assert.ok(diskLight(disk, disk.time + disk.lifetime) < diskLight(disk, disk.time))
    },
  )
}
test('A grazing pass can strip only part of a dark gas planet and detach', () => {
  const w = experiment('气态行星'),
    [h, b] = w.bodies
  b.glow = false
  for (const body of [b, h]) body.v[1] *= 0.84 / 0.73
  advance(w, 18000)
  const [hole, star] = w.bodies
  assert.ok(star && star.m > 0 && star.m < b.m)
  assert.equal(overflow(star, [hole]).rate, 0)
  const left = star.m
  advance(w, 500)
  assert.equal(w.bodies[1].m, left)
})
test('Rock, fixed donors and merge-only mode do not transfer mass', () => {
  const w = experiment(),
    [h, b] = w.bodies
  assert.equal(overflow({ ...template('行星'), glow: true }, [h]), undefined)
  assert.equal(overflow({ ...b, fixed: true }, [h]), undefined)
  w.simple = true
  advance(w, 8000)
  assert.equal(w.bodies[1].m, b.m)
  assert.equal(w.bodies[0].disk, undefined)
  assert.equal(w.events.length, 0)
})
test('An overlapping update to a third body is refused without a partial transfer', () => {
  const w = experiment(),
    [hole, star] = w.bodies
  star.p = add(hole.p, [star.r * 3, 0, 0])
  const third = template('小行星')
  third.p = add(hole.p, [hole.r * 101 + third.r, 0, 0])
  w.bodies.push(third)
  const before = structuredClone(w)
  assert.match(transfer(w, 1, false), /边界/)
  assert.deepEqual(w, before)
})
test('Mid-stream save, prediction, validation and deterministic replay', () => {
  const w = experiment('气态行星')
  w.high = true
  advance(w, 6000)
  const restored = validate(JSON.parse(JSON.stringify(save(w)))).world
  const forecast = predict(w, 10000)
  assert.deepEqual(w, restored)
  assert.equal(Object.keys(forecast.frames.at(-1).points).length, 1)
  for (const change of [
    (b) => (b[0].disk.normal = zero()),
    (b) => (b[1].shed = -1),
    (b) => (b[0].disk.time = 7000),
    (b) => (b[0].disk.angular = [0, NaN, 0]),
  ]) {
    const bad = structuredClone(w)
    change(bad.bodies)
    assert.throws(() => validate(save(bad)))
  }
  advance(w, 2000)
  advance(restored, 2000)
  assert.deepEqual(w, restored)
})
