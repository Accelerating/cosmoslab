import { test } from 'node:test'
import assert from 'node:assert/strict'
import { advance, sub, norm, dot, DAY } from '../src/physics.ts'
import { scene, defaults } from '../src/scenes.ts'
import { impactPlayer, scarRadiance } from '../src/impactMotion.ts'
import { validate } from '../src/save.ts'

function start(config = {}) {
  const original = scene('行星碰撞', { ...defaults, ...config })
  const w = structuredClone(original)
  while (!w.events.length && w.t < 8000) advance(w, 100, true)
  assert.equal(w.events.length, 1)
  const play = impactPlayer()
  play(original, 600, true)
  return { w, original, play }
}
const later = (w, dt) => {
  const next = structuredClone(w)
  advance(next, dt)
  return next
}
function exact(frame, w) {
  assert.equal(frame.bodies.length, w.bodies.length)
  for (const [i, o] of frame.bodies.entries()) {
    assert.deepEqual(o.p, w.bodies[i].p)
    assert.equal(o.size, 1)
    assert.equal(o.heat, 0)
  }
  assert.deepEqual(frame.bursts, [])
}

test('Contact preserves both silhouettes before debris emerges from the point of impact', () => {
  const { w, original, play } = start()
  const first = play(w, 600, true)
  assert.deepEqual(
    first.bodies.map((o) => o.b.id),
    original.bodies.map((b) => b.id),
  )
  const contact = w.events[0].encounter.contact
  for (const o of first.bodies) {
    assert.ok(Math.abs(norm(sub(o.p, contact.point)) - o.b.r) < 0.01)
    assert.equal(o.target, w.bodies[0].id)
    assert.equal(o.size, 1)
  }
  const compression = play(later(w, 160), 600, true)
  assert.ok(compression.bodies.some((o) => o.stretch < 1 && o.heat > 0))
  const mid = later(w, 410)
  const before = structuredClone(mid)
  const frame = play(mid, 600, true)
  const flying = frame.bodies.filter((o) => o.b.debris)
  assert.equal(flying.length, 12)
  assert.ok(flying.every((o) => norm(sub(o.p, contact.point)) < norm(sub(o.b.p, contact.point))))
  assert.ok(new Set(flying.map((o) => o.size)).size > 1)
  assert.deepEqual(play(mid, 600, true), frame)
  assert.deepEqual(mid, before)
  exact(play(later(w, 1600), 600, true), later(w, 1600))
})
test('Changing scenes, editing or entering scientific view immediately clears cinematic offsets', () => {
  const { w, play, original } = start()
  play(w, 600, true)
  const mid = later(w, 300)
  assert.equal(play(mid, 600, true).bursts.length, 1)
  exact(play(mid, 600, false), mid)
  exact(play(mid, 600, true), mid)
  exact(play(original, 600, true), original)
  play(w, 600, true)
  const edit = structuredClone(w)
  exact(play(edit, 600, true), edit)
})
test('Grazes preserve both physical paths, and the flash starts at surface contact', () => {
  const { w, play } = start({ speed: 2, angle: 65 })
  const { contact } = w.events[0].encounter
  const next = later(w, 105)
  const frame = play(next, 600, true)
  assert.deepEqual(frame.bursts[0].point, contact.point)
  assert.equal(frame.bodies.length, 2)
  assert.ok(frame.bodies.every((o) => o.heat > 0 && o.p === o.b.p))
  const file = { world: w, scene: '行星碰撞', speed: 600, version: 3 }
  assert.deepEqual(validate(file), file)
  contact.normal = [0, 0, 0]
  assert.throws(() => validate(file))
  delete w.events[0].encounter.contact
  assert.deepEqual(validate(file), file)
})
test('Accretion maps all retiring fragments to the surviving body across batched contacts', () => {
  const { w, play } = start()
  const before = later(w, 12000)
  play(before, 3600, true)
  const after = later(before, 1000)
  assert.equal(after.bodies.length, 1)
  const frame = play(after, 3600, true)
  assert.ok(frame.bodies.some((o) => o.target))
  assert.ok(frame.bodies.every((o) => (o.target || o.b.id) === after.bodies[0].id))
  const end = later(after, 3700)
  exact(play(end, 3600, true), end)
})

test('Impact plumes stay in the contact frame and distinguish a grazing spray from a breakup', () => {
  for (const config of [
    { speed: 2.6, angle: 0 },
    { speed: 2, angle: 65 },
    { speed: 1.2, angle: 5 },
  ]) {
    const { w, play } = start(config)
    const shot = play(later(w, 110), 600, true)
    const plume = shot.bursts[0]
    assert.ok(Math.abs(norm(plume.tangent) - 1) < 1e-10)
    assert.ok(Math.abs(dot(plume.tangent, plume.normal)) < 1e-10)
    assert.ok(Math.abs(plume.obliquity - Math.sin((config.angle * Math.PI) / 180)) < 0.001)
    assert.deepEqual(
      plume.fragments,
      w.bodies.filter((b) => b.debris).map((b) => b.id),
    )
    if (config.angle === 65) assert.ok(plume.strength < 0.7)
  }
})
test('Impact scars cool with simulation time, survive reaccretion and migrate from unmarked saves', () => {
  const { w } = start()
  const core = w.bodies[0],
    melt = core.crater.melt
  const initial = scarRadiance(core, w.t)
  assert.ok(initial > 0.85 && initial <= 1)
  const final = later(w, 18000)
  assert.equal(final.bodies.length, 1)
  const file = validate(
    JSON.parse(JSON.stringify({ world: final, scene: '行星碰撞', speed: 600, version: 3 })),
  )
  const remnant = file.world.bodies[0]
  assert.deepEqual(remnant.crater.melt, melt)
  const after = scarRadiance(remnant, final.t)
  assert.ok(after > 0 && after < initial)
  assert.ok(scarRadiance(remnant, final.t + 30 * DAY) < 1e-3)
  for (const bad of [
    { ...melt, extent: 1.01 },
    { ...melt, formed: final.t + 1 },
    { ...melt, formed: NaN },
    null,
  ]) {
    remnant.crater.melt = bad
    assert.throws(() => validate(file))
  }
  delete remnant.crater.melt
  assert.equal(scarRadiance(remnant, final.t), 0)
  assert.deepEqual(validate(file), file)
})
