import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DAY, advance, predict } from '../src/physics.ts'
import {
  evolve,
  layer,
  irradiance,
  climate,
  phases,
  surfaceEnergy,
  depositHeat,
  composition,
  SIGMA,
} from '../src/climate.ts'
import { scene, template } from '../src/scenes.ts'
import {
  makeWeather,
  insolation,
  weatherReport,
  weatherError,
  weatherIssue,
  belts,
} from '../src/weather.ts'
import { validate } from '../src/save.ts'
import { begin } from '../src/journal.ts'
const near = (x, y, err = 1e-9) =>
  assert.ok(Math.abs(x - y) <= err * Math.max(1, Math.abs(y)), x + ' vs ' + y)
const save = (world) => ({ version: 3, scene: '气候实验', speed: DAY * 10, world })
test('Latitude integrals recover intercepted power, polar night and mirrored seasons', () => {
  const {
    bodies: [star, b],
  } = scene('气候实验')
  for (const axis of [
    [1, 0, 0],
    [0, 0, 1],
    [1, 2, 3],
  ]) {
    b.axis = axis
    const stars = [star, { ...star, p: [0, 2e11, 0] }]
    const sun = insolation(b, stars)
    assert.equal(sun.length, belts)
    near(sun.reduce((x, y) => x + y, 0) / belts, irradiance(b, stars) / 4)
    b.axis = axis.map((x) => -x)
    insolation(b, stars)
      .reverse()
      .forEach((s, j) => near(s, sun[j]))
  }
  b.axis = [-1, 0, 0]
  assert.equal(insolation(b, [star])[0], 0)
  assert.ok(insolation(b, [star]).at(-1) > 1000)
})
test('Global heat exchange balances radiation and conserves energy across a dry melting front', () => {
  const {
    bodies: [star, b],
  } = scene('气候实验')
  b.surface.mix = composition(0.2, 0)
  b.weather = makeWeather(b, undefined, (lat) => 1500 + lat * 6)
  b.surface.temperature = weatherReport(b).temperature
  star.stellarK = 33000
  const before = weatherReport(b, [star])
  const start = surfaceEnergy(b),
    dt = 3000
  evolve(b, [star], dt)
  const after = weatherReport(b, [star])
  const emission =
    after.bands.reduce((s, c, j) => s + SIGMA * c.t ** 4 * before.bands[j].emissivity, 0) / belts
  near(surfaceEnergy(b) - start, dt * (before.absorbed - emission), 1e-8)
  assert.ok(after.magma > 0 && after.magma < 1)
  assert.equal(after.rain, 0)
  assert.equal(after.evap, 0)
  assert.equal(weatherError(b), '')
})
test('Water budget closes locally through heating, boiling, condensation, snow and refreezing', () => {
  for (const high of [false, true]) {
    const w = scene('气候实验')
    w.high = high
    const water = layer(w.bodies[1]).water
    function run(k, d) {
      w.bodies[0].stellarK = k
      let result
      for (let i = 0; i < d; i++) {
        advance(w, DAY)
        const b = w.bodies[1]
        assert.equal(weatherError(b), '')
        result = climate(b, w.bodies)
        near(b.surface.temperature, result.temperature)
        const { ice, liquid, vapor } = phases(b)
        near(ice + liquid + vapor, 1)
        for (const a of result.bands) {
          assert.ok(
            [a.ice, a.ocean, a.cloud, a.vapor, a.rain, a.evap, a.t].every(
              (x) => Number.isFinite(x) && x >= 0,
            ),
          )
          near(a.ice + a.ocean + a.cloud + a.vapor, water)
        }
      }
      return result
    }
    const mild = run(5772, 30)
    assert.ok(mild.rain > 0 && mild.evap > 0 && mild.bands[0].t > mild.bands.at(-1).t)
    const hot = run(42000, 4)
    assert.ok(hot.magma > 0.8 && hot.vapor > 0.99)
    const cool = run(3900, 180)
    assert.ok(cool.groundIce > water * 0.97 && cool.magma === 0)
    validate(save(w))
  }
})
test('Cloud residence time affects precipitation and shortwave reflection. Heat input preserves surface energy', () => {
  const {
    bodies: [star, b],
  } = scene('气候实验')
  const copy = structuredClone(b)
  copy.weather.hours = 72
  evolve(b, [star], DAY / 4)
  evolve(copy, [star], DAY / 4)
  const a = climate(b, [star]),
    d = climate(copy, [star])
  assert.ok(a.rain > d.rain && a.cover < d.cover && a.albedo < d.albedo)
  const start = surfaceEnergy(b)
  const supplied = depositHeat(b, 1e23)
  near(surfaceEnergy(b) - start, supplied / (4 * Math.PI * b.r ** 2))
  assert.equal(weatherError(b), '')
})
test('Weather histories survive save, branch validation and preview without mutating the input', () => {
  const w = scene('气候实验')
  advance(w, DAY * 9)
  const data = { ...save(w), journal: begin(w, DAY) }
  const copy = validate(JSON.parse(JSON.stringify(data)))
  predict(w, DAY)
  assert.deepEqual(copy.world, w)
  advance(w, DAY)
  advance(copy.world, DAY)
  assert.deepEqual(copy.world, w)
  for (const damage of [
    (b) => b.weather.columns.pop(),
    (b) => (b.weather.columns[0].cloud = 1e20),
    (b) => (b.weather.columns[0].vapor = -1),
    (b) => (b.weather.columns[1].heat = NaN),
    (b) => (b.weather.hours = 0),
    (b) => b.surface.temperature++,
    (b) => (b.surface.pressure = 0),
    (b) => (b.weather = null),
  ]) {
    const corrupt = structuredClone(copy)
    damage(corrupt.journal.current.start.world.bodies[1])
    assert.throws(() => validate(corrupt))
  }
  assert.ok(weatherIssue(template('行星', 5)))
  assert.ok(weatherIssue(template('黑洞')))
})
test('After breakup, climate columns are removed and bulk water remains conserved', () => {
  const w = scene('行星碰撞')
  const water = w.bodies.reduce((sum, b) => sum + b.m * b.surface.mix.water, 0)
  for (const b of w.bodies) b.weather = makeWeather(b)
  advance(w, 1500)
  assert.ok(w.events[0].detail[0].includes('纬带'))
  assert.ok(w.bodies.every((b) => !b.weather))
  near(
    w.bodies.reduce((sum, b) => sum + b.m * b.surface.mix.water, 0),
    water,
  )
  validate(save(w))
})
