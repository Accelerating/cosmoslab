import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createGalaxy,
  galaxyDefault,
  galaxyPresets,
  galaxyFrame,
  galaxyCounts,
  validRecipe,
  separation,
  stepGalaxy,
  centerEnergy,
} from '../src/galaxy.ts'

const recipe = { ...galaxyDefault, count: 4000 }
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`)
test('Seeded galaxy disks and origin labels are reproducible, count is bounded', () => {
  const a = createGalaxy(recipe),
    b = createGalaxy(recipe),
    c = createGalaxy({ ...recipe, seed: recipe.seed + 1 })
  assert.deepEqual(a.p, b.p)
  assert.deepEqual(a.v, b.v)
  assert.notDeepEqual(a.p, c.p)
  assert.equal(a.p.length, recipe.count * 3)
  assert.ok(!validRecipe({ ...recipe, count: 300000 }))
  assert.ok(!validRecipe({ ...recipe, seed: -1 }))
  assert.ok(!validRecipe({ ...recipe, massRatio: NaN }))
  assert.equal(galaxyCounts.length, 3)
  assert.throws(() => createGalaxy({ ...recipe, offset: 100 }))
})
test('Initial center positions and velocities are barycentric', () => {
  const g = createGalaxy({ ...recipe, massRatio: 0.45 })
  const [a, b] = g.centers
  for (let i = 0; i < 3; i++) {
    near(a.p[i] * a.m + b.p[i] * b.m, 0, 1e-12)
    near(a.v[i] * a.m + b.v[i] * b.m, 0, 1e-12)
  }
  assert.ok(separation(g) > 66)
  assert.ok(g.initial.every((r) => r >= 0 && r <= 1))
})
test('Mutual smooth gravitational potentials conserve their momentum and energy', () => {
  const g = createGalaxy({ ...recipe, massRatio: 0.45 }),
    energy = centerEnergy(g)
  let closest = separation(g)
  for (let i = 0; i < 800; i++) {
    stepGalaxy(g)
    closest = Math.min(closest, separation(g))
  }
  assert.equal(g.t, 400)
  const [a, b] = g.centers
  for (let i = 0; i < 3; i++) near(a.v[i] * a.m + b.v[i] * b.m, 0, 1e-10)
  assert.ok(Math.abs(centerEnergy(g) - energy) / Math.abs(energy) < 0.001)
  assert.ok(closest < separation(g))
  assert.ok(g.p.every(Number.isFinite) && g.v.every(Number.isFinite))
})
test('Passage creates real displaced tracer stars, not a fixed animation', () => {
  const a = createGalaxy(recipe),
    b = createGalaxy({ ...recipe, ...galaxyPresets['掠过成尾'], count: 4000 })
  const d = separation(a)
  let closest = d
  for (let i = 0; i < 640; i++) {
    stepGalaxy(a)
    stepGalaxy(b)
    closest = Math.min(closest, separation(a))
  }
  const f = galaxyFrame(a, closest)
  assert.ok(f.closest < d / 3)
  assert.ok(f.dispersed[0] > 0.1)
  assert.ok(f.dispersed[1] > 0.1)
  assert.notDeepEqual(a.p, b.p)
  assert.equal(f.positions.length, recipe.count * 3)
  assert.ok(f.positions.every(Number.isFinite))
  assert.ok(f.dispersed.every((x) => x >= 0 && x <= 1))
})
test('Tracer sample count does not change center dynamics', () => {
  const a = createGalaxy(recipe),
    b = createGalaxy({ ...recipe, count: 12000 })
  for (let i = 0; i < 40; i++) {
    stepGalaxy(a)
    stepGalaxy(b)
  }
  assert.deepEqual(a.centers, b.centers)
})
test('Refining fixed step converges center trajectory', () => {
  const a = createGalaxy(recipe),
    b = createGalaxy(recipe)
  for (let i = 0; i < 240; i++) {
    stepGalaxy(a)
    stepGalaxy(b, 0.25)
    stepGalaxy(b, 0.25)
  }
  near(separation(a), separation(b), 0.01)
})
