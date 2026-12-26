import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { scene } from '../src/scenes.ts'
import { AU, DAY, G, SUN, add, advance, mul, predict, zero } from '../src/physics.ts'
import { makeCloud, nursery, parameters, remaining } from '../src/matter.ts'
import { centralGas, formStar, diskStats } from '../src/formation.ts'
import { reading, differences } from '../src/journal.ts'
import { validate } from '../src/save.ts'

const year = 365 * DAY
const world = (patch = {}) => ({
  ...scene('空白宇宙'),
  cloud: makeCloud({ ...nursery, count: 128, ...patch }),
})
function progress(w, years) {
  const t = w.t + year * years
  const result = advance(w, year * years)
  assert.equal(result.stop, undefined)
  assert.equal(w.t, t)
}
function checkTotals(before, w) {
  const delta = differences(before, reading(w))
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(delta[i]) / [before.mass, ...before.scale][i] < 1e-11)
}

test('A collapsing cloud launches a single sink, grows it and retains a rotating population', () => {
  const w = world()
  const a = reading(w)
  assert.equal(w.bodies.length, 0)
  progress(w, 90)
  assert.equal(w.bodies.length, 1)
  const first = w.bodies[0]
  assert.ok(first.proto.born > 0 && first.proto.born <= w.t)
  assert.ok(first.m >= w.cloud.taken.initial)
  checkTotals(a, w)
  progress(w, 50)
  const b = w.bodies[0]
  assert.equal(w.bodies.length, 1)
  assert.equal(b.id, first.id)
  assert.ok(b.m > first.m)
  assert.ok(w.cloud.taken.gas > 0 && w.cloud.taken.dust > 0)
  const rest = remaining(w.cloud)
  assert.equal(rest.gas + rest.dust, w.cloud.particles.length)
  assert.ok(Math.abs((rest.mass + b.m) / SUN - 1) < 1e-12)
  assert.ok(diskStats(w.cloud, b).mass > 0)
  assert.equal(w.events.filter((e) => e.text.includes('原恒星形成')).length, 1)
  assert.equal(w.events.filter((e) => e.text.includes('盘候选区')).length, 1)
  checkTotals(a, w)
})

test('The collapse criterion rejects rarefied, expanding, unbound and rapidly rotating configurations', () => {
  const w = world({ spin: 1.45 })
  progress(w, 140)
  assert.equal(w.bodies.length, 0)
  const compressed = world()
  for (const b of compressed.cloud.particles) {
    b.p = mul(b.p, 0.08)
    b.v = mul(b.p, 1e-10)
  }
  const candidate = centralGas(compressed.cloud)
  assert.ok(candidate.mass >= candidate.threshold)
  formStar(compressed, compressed.cloud)
  assert.equal(compressed.bodies.length, 0)
  for (const b of compressed.cloud.particles) b.v = mul(b.v, -1e6)
  formStar(compressed, compressed.cloud)
  assert.equal(compressed.bodies.length, 0)
  for (const b of compressed.cloud.particles) b.v = mul(b.v, 0.000001)
  formStar(compressed, compressed.cloud)
  assert.equal(compressed.bodies.length, 1)
  assert.equal(remaining(compressed.cloud).gas, 0)
  progress(compressed, 1)
  assert.ok(Number.isFinite(reading(compressed).mass))
})

test('Infall rejects outgoing, unbound and high angular momentum particles and accounts for recoil', () => {
  const w = world({ dust: 0 })
  progress(w, 90)
  const c = w.cloud,
    b = w.bodies[0]
  const { h, eps2, gasMass } = parameters(c.recipe)
  for (const p of c.particles) {
    p.p = add(b.p, [2 * h, 0, 0])
    p.v = b.v
  }
  const r = 0.39 * h,
    escape = Math.sqrt((2 * G * b.m) / Math.sqrt(r * r + eps2))
  const speeds = [
    [10, 0, 0],
    [-2 * escape, 0, 0],
    [-10, 0.94 * escape, 0],
    [-100, 0, 0],
  ]
  speeds.forEach((v, i) => {
    c.particles[i].p = add(b.p, [r, 0, 0])
    c.particles[i].v = add(b.v, v)
  })
  const a = reading(w),
    n = c.particles.length
  formStar(w, c)
  assert.equal(c.particles.length, n - 1)
  assert.equal(w.bodies[0].m, b.m + gasMass)
  assert.ok(w.bodies[0].v[0] < b.v[0])
  checkTotals(a, w)
})

test('Disk classification counts only bound, plane-aligned, rotationally supported matter', () => {
  const w = world()
  const c = w.cloud,
    p = parameters(c.recipe)
  const star = { p: zero(), v: zero(), axis: [0, 0, 1], m: SUN }
  for (const b of c.particles) {
    b.p = [AU, 0, 0]
    b.v = zero()
  }
  const r = 2 * p.h,
    v = Math.sqrt((G * SUN) / r)
  for (const i of [0, 1, p.gas]) {
    c.particles[i].p = [r, 0, 0]
    c.particles[i].v = [0, v, 0]
  }
  c.particles[2].p = [r, 0, 0]
  c.particles[2].v = [v, 0, 0]
  c.particles[3].p = [r, 0, 0]
  c.particles[3].v = [0, 3 * v, 0]
  const d = diskStats(c, star)
  assert.deepEqual([...d.members], [0, 1, p.gas])
  assert.equal(d.mass, 2 * p.gasMass + p.dustMass)
  assert.equal(d.dust, p.dustMass)
  assert.ok(Math.abs(d.radius / r - 1) < 1e-12)
})

test('Prediction is isolated and a mid-accretion save replays identically with external translation', () => {
  const w = world()
  for (const b of w.cloud.particles) {
    b.p = add(b.p, [AU, 2 * AU, 0])
    b.v = add(b.v, [200, 300, 0])
  }
  const before = reading(w)
  progress(w, 90)
  const copy = validate(
    JSON.parse(JSON.stringify({ version: 3, scene: '恒星诞生', world: w, speed: 10 * year })),
  ).world
  assert.ok(copy.bodies[0].proto)
  predict(w, 20 * year, 8)
  progress(w, 10)
  progress(copy, 10)
  assert.deepEqual(w, copy)
  checkTotals(before, w)
})

test('Example save and old cloud saves load, corrupt particle labels and sink states are rejected', () => {
  const read = (name) => validate(JSON.parse(readFileSync(new URL('../docs/' + name, import.meta.url))))
  const save = read('v0.7-birth.json')
  assert.equal(save.journal.others.length, 2)
  assert.equal(save.world.t, 140 * year)
  assert.ok(save.world.bodies[0].m < save.journal.others[0].head.world.bodies[0].m)
  assert.equal(save.journal.others[1].head.world.bodies.length, 0)
  assert.ok(!read('v0.6-clouds.json').world.cloud.taken)
  for (const mutate of [
    (w) => w.cloud.taken.gas++,
    (w) => (w.cloud.taken.dust = -1),
    (w) => (w.cloud.taken.last = w.t + 1),
    (w) => (w.cloud.particles[0].tag = w.cloud.particles[1].tag),
    (w) => (w.bodies[0].proto.angular[0] = Infinity),
    (w) => (w.bodies[0].proto.born = w.t + 1),
    (w) => (w.cloud.recipe.twin = true),
  ]) {
    const copy = structuredClone(save)
    mutate(copy.journal.others[0].head.world)
    assert.throws(() => validate(copy))
  }
})
