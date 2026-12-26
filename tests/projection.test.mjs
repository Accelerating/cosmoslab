import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { scene } from '../src/scenes.ts'
import { advance } from '../src/physics.ts'
import { impactPlayer } from '../src/impactMotion.ts'
import { fitMarkers, fitRelative, projectImpact } from '../src/projection.ts'

function disc(b, x, y, z, r) {
  return { b, x, y, z, r }
}
const copy = () => JSON.parse(readFileSync('docs/v1.0-infall.json', 'utf8'))
test('A shared scale preserves the solar, Jovian and terrestrial radii, including after editing', () => {
  const bodies = scene('太阳系').bodies
  const ds = [bodies[0], bodies[5], bodies[3]].map((b, i) => disc(b, 210 * i, 0, 0, 10))
  for (const scale of [1e-12, 1e-8]) {
    fitRelative(ds, scale, 85)
    for (const d of ds) assert.ok(Math.abs(d.r / ds[0].r - d.b.r / ds[0].b.r) < 1e-12)
    assert.ok(ds[0].r > 9 * ds[1].r && ds[1].r > 10 * ds[2].r)
  }
  const before = ds[2].r
  ds[2].b.r *= 2
  fitRelative(ds, 1e-8, 85)
  assert.equal(ds[2].r, 2 * before)
})
test('Crowded markers respect compressed 3D separation and are independent of draw order', () => {
  const w = scene('太阳系')
  const ds = [
    disc(w.bodies[0], 0, 0, 0, 60),
    disc(w.bodies[5], -51, 50, 3, 41),
    disc(w.bodies[3], 3, 55, 1, 15),
  ]
  const before = structuredClone(w)
  for (const fit of [fitMarkers, fitRelative]) {
    const direct = structuredClone(ds),
      rev = structuredClone(ds).reverse()
    fit(direct, 1e-9, 80)
    fit(rev, 1e-9, 80)
    assert.deepEqual(direct, rev.reverse())
    for (const [i, d] of direct.entries()) {
      assert.deepEqual(d.b, ds[i].b)
      for (const o of direct.slice(0, i))
        assert.ok(d.r + o.r < Math.hypot(d.x - o.x, d.y - o.y, d.z - o.z))
    }
  }
  assert.deepEqual(w, before)
})
test('An aligned transit stays depth-separated and does not create an impact', () => {
  const { world: w, speed } = copy()
  const discs = w.bodies.map((b, i) => disc(b, 0, 0, 150 * i, 60))
  const play = impactPlayer()
  play(w, speed, true)
  fitRelative(discs, 1e-9, 90)
  assert.ok(discs[0].r + discs[1].r < 150)
  assert.equal(discs[0].r, 90)
  assert.deepEqual(play(w, speed, true).bursts, [])
})
test('Stellar infall emits a visible overview plume only after real contact and then clears', () => {
  const { world: w, speed } = copy()
  const play = impactPlayer()
  play(structuredClone(w), speed, true)
  advance(w, 6000)
  assert.equal(play(w, speed, true).bursts.length, 0)
  const after = structuredClone(w)
  advance(after, 1600)
  const motion = play(after, speed, true)
  assert.equal(after.events[0].encounter.kind, '合并')
  assert.equal(motion.bursts.length, 1)
  const burst = motion.bursts[0]
  assert.ok(burst.stellar && motion.bodies[0].wave > 0)
  const host = disc(after.bodies[0], 100, 90, 50, 70)
  const view = (markers) =>
    projectImpact(
      burst,
      [host],
      1e-10,
      () => [100, 90, 50],
      (v) => v,
      markers,
    )
  assert.ok(view(false).pixels < 0.8)
  const { x, y, z, pixels } = view(true)
  assert.ok(pixels > 25)
  assert.ok(Math.abs(Math.hypot(x - 100, y - 90, z - 50) - 70) < 1e-8)
  const later = structuredClone(after)
  advance(later, 6000)
  assert.deepEqual(play(later, speed, true).bursts, [])
})
