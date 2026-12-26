import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { AU, DAY, SUN, G, advance, predict, limit, norm, sub, schwarz, step } from '../src/physics.ts'
import { lifeScene, template, pair, scene } from '../src/scenes.ts'
import { lifetime } from '../src/stellar.ts'
import { YEAR, stellarBody, lifeSpeed, trackAt } from '../src/lifecycle.ts'
import { luminosity } from '../src/thermal.ts'
import { reading, differences, begin, pin, lineage } from '../src/journal.ts'
import { validate } from '../src/save.ts'

const save = (world, journal) => ({
  version: 3,
  world,
  scene: '恒星一生',
  speed: lifeSpeed(world.bodies[0].life.initial),
  journal,
})
const reload = (w) => validate(JSON.parse(JSON.stringify(save(w)))).world
for (const [mass, stage, remaining] of [
  [0.8, '白矮星', 0.536],
  [1, '白矮星', 0.555],
  [8, '中子星', 1.4],
  [12, '中子星', 1.48],
  [25, '黑洞', 8],
  [30, '黑洞', 9.6],
  [35, '黑洞', 11.2],
]) {
  test(mass + ' solar masses cross each boundary exactly once, preserving the ejecta budget', () => {
    const w = lifeScene(mass)
    const speed = lifeSpeed(mass),
      original = w.bodies[0]
    original.v = [1200, 0, 0]
    original.p = [0, 2 * AU, 0]
    const start = reading(w)
    assert.equal(advance(w, 10 * speed).stop, undefined)
    const remnant = w.bodies[0]
    assert.equal(remnant.id, original.id)
    assert.ok(Math.abs(remnant.m / SUN - remaining) < 1e-12)
    assert.deepEqual(
      w.events.map((e) => e.stage),
      [mass < 8 ? '红巨星' : '红超巨星', mass < 8 ? '外层抛射' : '核心坍缩', stage],
    )
    assert.ok(Math.abs(w.events[2].t / speed - 8.4) < 1e-10)
    assert.equal(w.events.filter((e) => e.ejection).length, 1)
    assert.equal(w.events[2].text.includes('超新星'), mass >= 8)
    const diff = differences(start, reading(w))
    for (const [i, scale] of [start.mass, ...start.scale.slice(0, 2)].entries())
      assert.ok(Math.abs(diff[i]) / scale < 1e-12)
    const copy = reload(w)
    const light = luminosity(remnant)
    advance(w, speed)
    advance(copy, speed)
    assert.deepEqual(copy, w)
    if (stage === '黑洞') {
      assert.equal(light, 0)
      assert.equal(remnant.r, schwarz(remnant.m))
    } else assert.ok(luminosity(w.bodies[0]) < light)
    assert.equal(w.events.length, 3)
  })
}

test('An aged star changes irradiation while a static star retains its settings', () => {
  const w = lifeScene(1)
  const light = luminosity(w.bodies[0])
  advance(w, lifeSpeed(1) * 7)
  assert.ok(luminosity(w.bodies[0]) > light * 500)
  assert.equal(trackAt(w.bodies[0].life, w.t).stage, '红巨星')
  const fixed = scene('空白宇宙')
  fixed.bodies = [template('恒星')]
  const original = structuredClone(fixed.bodies)
  advance(fixed, lifeSpeed(1) * 80)
  assert.deepEqual(fixed.bodies, original)
  assert.equal(fixed.events.length, 0)
})

test('An impulsive supernova heats a planet and unbinds its orbit. Prediction leaves the input intact', () => {
  const w = lifeScene(12)
  const star = stellarBody(w.bodies[0], 12, lifetime(12) * 1.1 - 1000 / YEAR, 0)
  w.bodies = pair(star, template('行星', 3), 10 * AU)
  const before = structuredClone(w)
  const result = predict(w, DAY)
  assert.deepEqual(w, before)
  assert.equal(result.reason, '')
  assert.equal(advance(w, 2000).stop, undefined)
  assert.equal(w.events.length, 1)
  assert.match(w.events[0].detail.at(-1), /行星表层吸收/)
  const [a, b] = w.bodies
  assert.ok(b.surface.temperature > 5000 && b.surface.temperature <= 6000)
  assert.ok(norm(sub(a.v, b.v)) ** 2 > (2 * G * (a.m + b.m)) / norm(sub(a.p, b.p)))
  assert.equal(limit(a, b), 100 * schwarz(a.m) + b.r)
  reload(w)
})

test('A photosphere can reach a stationary companion, including during a single drift', () => {
  const w = lifeScene(12, 1.04),
    [b] = w.bodies
  w.god = true
  b.fixed = true
  const other = template('行星', 3)
  other.fixed = true
  other.p = [b.r + other.r + 1e6, 0, 0]
  w.bodies.push(other)
  assert.match(step(w, lifeSpeed(12)), /解除固定/)
  assert.equal(w.t, 0)
})

test('A merger ends the isolated track, and reloading does not reactivate it', () => {
  const w = lifeScene(1)
  const other = template('行星', 3)
  other.p = [w.bodies[0].r + other.r + 100, 0, 0]
  other.v = [-1000, 0, 0]
  w.bodies.push(other)
  advance(w, 1)
  assert.equal(w.bodies.length, 1)
  assert.equal(w.bodies[0].life, undefined)
  validate({ version: 3, scene: '恒星一生', world: w, speed: DAY })
})

test('Snapshots and event ledgers reject forged stellar states', () => {
  const w = lifeScene(12),
    speed = lifeSpeed(12)
  let journal = begin(w, speed)
  journal = pin(journal, { world: w, speed }, '主序')
  advance(w, 10 * speed)
  const data = save(w, journal)
  validate(data)
  for (const change of [
    (x) => (x.world.bodies[0].life.initial = 36),
    (x) => (x.world.bodies[0].life.born = w.t + 1),
    (x) => (x.world.bodies[0].r = 8000),
    (x) => (x.world.bodies[0].stellarK = 5772),
    (x) => (x.world.events.at(-1).ejection.mass = -1),
    (x) => (x.world.events.at(-1).ejection.momentum[2] = NaN),
    (x) => (x.journal.current.marks[0].world.bodies[0].m *= 2),
  ]) {
    const copy = structuredClone(data)
    change(copy)
    assert.throws(() => validate(copy))
  }
})

test('Published snapshots replay to the same remnant, and the planetary archive includes the pulse', () => {
  const load = (name) => validate(JSON.parse(readFileSync('docs/v0.10-' + name + '.json', 'utf8')))
  const { journal, world } = load('lifecycle')
  assert.equal(journal.current.marks.length, 4)
  for (const { world: state, speed } of journal.current.marks) {
    for (let i = 0; i < 600 && state.t < world.t; i++) advance(state, speed / 60)
    assert.deepEqual(state, world)
  }
  const orbit = load('orbit')
  const w = orbit.world
  for (let i = 0; i < 258; i++) advance(w, orbit.speed / 60)
  const planet = w.bodies[1]
  const records = lineage(w.events, planet.id)
  assert.equal(records.length, 1)
  assert.match(records[0].detail.at(-1), /远岚表层吸收/)
  assert.ok(planet.surface.temperature > 4000)
  validate(orbit)
})
