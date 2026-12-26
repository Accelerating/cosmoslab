import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ageAt,
  progressAt,
  starAt,
  milestones,
  defaultStudy,
  critical,
  lifetime,
  diskStats,
  solarRadius,
} from '../src/stellar.ts'
import { columns, rows, angleStep, impactAt, traceRay, rayTable } from '../src/lightRays.ts'
import { scene } from '../src/scenes.ts'
import { validate } from '../src/save.ts'
import { SUN, schwarz } from '../src/physics.ts'

test('Shared timeline is monotone, invertible and reaches both stellar endpoints', () => {
  for (const masses of [
    [1, 12],
    [30, 12],
    [0.8, 35],
    [1, 1],
    [3.1, 3.2],
  ]) {
    let prev = -1
    for (let i = 0; i <= 200; i++) {
      const age = ageAt(masses, i / 200)
      assert.ok(age > prev)
      assert.ok(Math.abs(progressAt(masses, age) - i / 200) < 1e-9)
      prev = age
    }
    for (const age of milestones(masses)) {
      assert.ok(Math.abs(ageAt(masses, progressAt(masses, age)) - age) <= Math.max(1, age) * 1e-9)
    }
    for (const m of masses) assert.ok(starAt(m, prev).remnant)
  }
})
test('Solar calibration, red giants, three types of remnant and cooling', () => {
  const solar = starAt(1, 4.6e9)
  assert.ok(Math.abs(solar.temp - 5772) < 4 && Math.abs(solar.lum - 1) < 0.002)
  assert.equal(starAt(1, 1.07e10).stage, '红巨星')
  assert.ok(lifetime(35) < lifetime(10) && lifetime(10) < lifetime(1))
  for (const [m, type] of [
    [1, '白矮星'],
    [7.9, '白矮星'],
    [8, '中子星'],
    [24.9, '中子星'],
    [25, '黑洞'],
    [35, '黑洞'],
  ]) {
    const t = lifetime(m)
    const s = starAt(m, t * 1.12)
    assert.equal(s.stage, type)
    assert.ok(s.mass < m && s.mass > 0)
    if (type === '黑洞') {
      assert.equal(s.radius, schwarz(s.mass * SUN))
      assert.equal(s.lum, 0)
    } else assert.ok(s.temp > starAt(m, 2 * t).temp)
  }
})
test('The displayed luminosity follows radius and temperature on every track', () => {
  for (let i = 8; i <= 350; i += 3) {
    const m = i / 10
    for (const f of [0, 0.6, 1, 1.03, 1.08, 1.1, 1.2]) {
      const s = starAt(m, f * lifetime(m))
      assert.ok(s.radius > 0 && Number.isFinite(s.radius))
      assert.ok(Math.abs(s.lum - (s.radius / solarRadius) ** 2 * (s.temp / 5772) ** 4) < 1e-6)
    }
  }
})
test('Schwarzschild rays distinguish capture, winding and weak deflection', () => {
  assert.equal(traceRay(critical - 0.0001), 0)
  assert.ok(traceRay(critical + 0.01) > 2 * Math.PI)
  assert.ok(traceRay(4) > traceRay(10))
  assert.ok(Math.abs((traceRay(100) - Math.PI) / 0.02 - 1) < 0.02)
  const data = rayTable()
  let previous = -1
  for (let j = 0; j < rows; j++) {
    const b = impactAt(j)
    assert.ok(b > previous)
    previous = b
    if (b < critical - 0.01) assert.equal(data[j * columns], 0)
    if (b > critical + 0.01) assert.ok(data[j * columns] > Math.PI)
  }
  const at = Math.round(Math.PI / (2 * angleStep))
  const row = Math.floor(0.8 * rows)
  assert.ok(data[row * columns + at] > 1 / impactAt(row))
})
test('Disk radii, clock, supply and luminosity have consistent scaling', () => {
  const a = diskStats(10, 0.1),
    b = diskStats(100, 0.1)
  assert.ok(Math.abs(a.rs - 29533) < 20)
  assert.ok(Math.abs(a.period - 0.00455) < 0.00001)
  assert.equal(a.inner, 3 * a.rs)
  assert.equal(a.shadow, critical * a.rs)
  assert.ok(Math.abs(b.period / a.period - 10) < 1e-10)
  assert.ok(Math.abs(b.rate / a.rate - 10) < 1e-10)
  assert.equal(diskStats(10, 0).luminosity, 0)
})
test('Saved observation presets are optional, bounded and round-trip through JSON', () => {
  const file = { world: scene('太阳系'), version: 3, scene: '太阳系', speed: 600 }
  assert.deepEqual(validate(file), file)
  file.study = defaultStudy
  assert.deepEqual(validate(JSON.parse(JSON.stringify(file))), file)
  for (const patch of [
    { mass: 0 },
    { masses: [] },
    { masses: [0.1, 5] },
    { progress: 1.5 },
    { feed: -1 },
    { zoom: Infinity },
    { lens: 1 },
    { inclination: 90 },
  ]) {
    assert.throws(() => validate({ ...file, study: { ...defaultStudy, ...patch } }))
  }
})
