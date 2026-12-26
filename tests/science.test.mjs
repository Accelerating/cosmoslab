import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { AU, DAY, G, norm, sub, mul, cross, acceleration, advance, volume } from '../src/physics.ts'
import { scene, defaults, template } from '../src/scenes.ts'
import { reading } from '../src/journal.ts'
import { validate } from '../src/save.ts'
import { fieldModel, fieldAt, limits, probePoint, initialField } from '../src/gravity.ts'
import { generate, preset, presets, distanceUnit } from '../src/batch.ts'
import { remaining } from '../src/matter.ts'
import { eps2, sampleMass } from '../src/hydro.ts'
const near = (got, want, rel = 1e-11) =>
  assert.ok(Math.abs(got - want) <= rel * Math.abs(want), got + ' vs ' + want)
const empty = () => scene('空白宇宙')
const fluid = () => scene('黑洞吸积', { ...defaults, resolution: 128 })
test('Point mass field, zero at infinity, exact cancellation and compact boundary', () => {
  const w = empty(),
    a = template('恒星'),
    b = template('恒星')
  assert.equal(fieldModel(w).mass, 0)
  w.bodies = [a]
  const m = fieldModel(w),
    g = fieldAt(m, 0, 0, AU)
  near(g.az, (-G * a.m) / AU ** 2)
  near(g.potential, (-G * a.m) / AU)
  assert.equal(fieldAt(m, a.r, 0, 0).excluded, a.name)
  assert.equal(probePoint(m, initialField)[2], 0)
  a.p = [AU, 0, 0]
  b.p = [-AU, 0, 0]
  w.bodies.push(b)
  const mid = fieldAt(fieldModel(w), 0, 0, 0)
  assert.equal(mid.strength, 0)
  near(mid.potential, (-2 * G * a.m) / AU)
  const hole = template('黑洞')
  w.bodies.push(hole)
  const model = fieldModel(w)
  assert.equal(fieldAt(model, 0, 99 * hole.r, 0).excluded, hole.name)
  assert.equal(fieldAt(model, 0, 101 * hole.r, 0).excluded, '')
})
test('Probe acceleration matches the 3D N-body solver including vertical component', () => {
  const w = scene('太阳系')
  w.bodies[0].p[2] = AU * 0.25
  const p = [AU * 0.5, AU * 0.12, 0],
    m = fieldModel(w)
  const a = acceleration([...w.bodies, { ...template('小行星'), p }]).at(-1)
  const g = fieldAt(m, ...p)
  ;[g.ax, g.ay, g.az].forEach((v, i) => near(v, a[i]))
  assert.equal(g.primary, '太阳')
  for (const layer of ['加速度', '引力势']) {
    const [lo, hi] = limits(m, layer)
    assert.ok(lo > 0 && hi > lo)
  }
})
test('Both particle solvers contribute live mass, weighted velocity and softened potentials', () => {
  for (const w of [scene('星云实验'), fluid()]) {
    const copy = structuredClone(w),
      m = fieldModel(w),
      r = reading(w)
    near(m.mass, r.mass)
    assert.ok(norm(sub(m.velocity, mul(r.momentum, 1 / r.mass))) < 1e-7)
    const c = w.cloud ?? w.hydro
    const q = w.cloud ? remaining(c) : { gas: c.count, gasMass: sampleMass(c), eps2: eps2(c) }
    const p = c.particles[0].p
    let phi = 0
    for (const b of w.bodies) phi -= (G * b.m) / norm(sub(b.p, p))
    c.particles.forEach((s, i) => {
      phi -= (G * (i < q.gas ? q.gasMass : q.dustMass)) / Math.sqrt(norm(sub(s.p, p)) ** 2 + q.eps2)
    })
    near(fieldAt(m, ...p).potential, phi)
    assert.deepEqual(w, copy)
    if (w.hydro) assert.equal(fieldAt(m, ...w.bodies[0].p).excluded, w.bodies[0].name)
  }
})
for (const family of presets)
  test(family + ' preserves the requested elements and barycentric rest frame', () => {
    const w = empty(),
      recipe = preset(w, family)
    const batch = generate(w, recipe)
    assert.equal(batch.error, '')
    assert.equal(w.bodies.length, 0)
    assert.equal(batch.added.length, recipe.count + 1)
    const { center, members } = batch
    const reversed = generate(w, { ...recipe, reverse: true })
    members.forEach((b, i) => {
      const r = sub(b.p, center.p),
        v = sub(b.v, center.v)
      const h = cross(r, v),
        mu = G * (center.m + b.m)
      const a = 1 / (2 / norm(r) - norm(v) ** 2 / mu)
      near(
        a,
        recipe.inner *
          (recipe.outer / recipe.inner) ** ((i + 0.5) / recipe.count) *
          distanceUnit(family),
      )
      near(Math.sqrt(1 - norm(h) ** 2 / (mu * a)), recipe.ecc, 1e-9)
      assert.ok(h[2] > 0 && Math.acos(h[2] / norm(h)) <= (recipe.inclination * Math.PI) / 180)
      const back = reversed.members[i]
      assert.deepEqual(back.p, b.p)
      assert.equal(back.m, b.m)
      assert.deepEqual(back.v, mul(b.v, -1))
      if (family === '彗星群') near(b.m / volume(b.r), 570, 0.151)
    })
    w.bodies = batch.added
    const model = fieldModel(w)
    assert.ok(norm(model.center) < model.extent * 1e-12)
    assert.ok(norm(model.velocity) < 1e-8)
    assert.equal(advance(w, 3600).stop, undefined)
    const data = { version: 3, scene: '空白宇宙', speed: DAY, world: w }
    assert.equal(validate(JSON.parse(JSON.stringify(data))).world.bodies.length, recipe.count + 1)
  })
test('An existing moving host stays untouched. No partial batches after invalid input or overlap', () => {
  const w = scene('太阳系'),
    copy = structuredClone(w),
    host = w.bodies[3]
  const r = preset(w, '卫星群', host.id)
  const batch = generate(w, r)
  assert.equal(batch.error, '')
  assert.equal(batch.added.length, r.count)
  assert.deepEqual(w, copy)
  assert.equal(batch.center, host)
  const changed = generate(w, { ...r, seed: r.seed + 1 })
  assert.notDeepEqual(batch.members[0].p, changed.members[0].p)
  for (const patch of [
    { count: 0 },
    { count: 65 },
    { count: 1.1 },
    { seed: -1 },
    { host: 'absent' },
    { outer: NaN },
    { inner: 1 },
    { ecc: 0.91 },
    { inclination: 91 },
  ]) {
    const invalid = generate(w, { ...r, ...patch })
    assert.ok(invalid.error)
    assert.equal(invalid.added.length, 0)
  }
  w.bodies.push(...batch.added)
  assert.match(generate(w, r).error, /重叠/)
  assert.match(generate(fluid(), r).error, /流体/)
})
test('A fixed parent omits the reflex acceleration from a circular orbit', () => {
  const w = empty()
  const host = template('行星', 3)
  host.fixed = true
  w.bodies = [host]
  const batch = generate(w, { ...preset(w, '卫星群'), count: 1, ecc: 0 })
  const moon = batch.members[0]
  near(norm(moon.v) ** 2, (G * host.m) / norm(moon.p))
})
test('The comet comparison can be imported with matching identities, opposite orbits and equal times', () => {
  const save = validate(JSON.parse(readFileSync('docs/v0.12-comets.json', 'utf8')))
  const {
    current,
    others: [rev],
  } = save.journal
  assert.equal(save.world.t, 90 * DAY)
  assert.equal(rev.head.world.t, save.world.t)
  assert.equal(current.start.world.bodies.length, 17)
  for (const [i, b] of current.start.world.bodies.entries()) {
    const other = rev.start.world.bodies[i]
    assert.deepEqual(b.p, other.p)
    assert.equal(b.id, other.id)
    assert.equal(norm(sub(b.v, mul(other.v, -1))), 0)
  }
  near(norm(sub(save.world.bodies[1].p, rev.head.world.bodies[1].p)) / AU, 1.76966, 1e-5)
})
