import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { norm, dot, add, sub } from '../src/vectors.ts'
import { fluidFlash } from '../src/radiance.ts'
import { preferences } from '../src/performance.ts'

const samples = (name) =>
  JSON.parse(readFileSync('docs/v0.11-' + name + '.json', 'utf8')).journal.current.marks.map(
    (m) => m.world,
  )
test('Film: enhanced visuals default on and respect an explicit device opt-out', () => {
  assert.equal(preferences('{"quality":"均衡"}').enhanced, true)
  assert.equal(preferences('{"enhanced":false}').enhanced, false)
  assert.equal(preferences('{"enhanced":"false"}').enhanced, true)
})
test('Film: no collision burst before mixing, without dissipation, during capture, or after cooling', () => {
  const [late, , early] = samples('impact')
  for (const w of [early, ...samples('accretion'), ...samples('tides')])
    assert.equal(fluidFlash(w.hydro, w.t), undefined)
  assert.equal(fluidFlash(late.hydro, late.hydro.mixed), undefined)
  assert.equal(fluidFlash({ ...late.hydro, dissipated: 0 }, late.t), undefined)
  assert.equal(fluidFlash(late.hydro, late.t + 86400), undefined)
})
test('Film: snapshot glow tracks the hot material, stays bounded, and leaves the SPH state intact', () => {
  const [late, early] = samples('impact')
  const raw = JSON.stringify(late)
  const beam = fluidFlash(late.hydro, late.t)
  assert.ok(beam.phase > fluidFlash(early.hydro, early.t).phase && beam.phase < 1)
  assert.ok(beam.strength > 0 && beam.strength <= 1)
  assert.ok(Math.abs(dot(beam.normal, beam.tangent)) < 1e-10)
  assert.ok(Math.abs(norm(beam.normal) - 1) < 1e-10)
  assert.deepEqual(beam, fluidFlash(JSON.parse(raw).hydro, late.t))
  assert.equal(JSON.stringify(late), raw)
  const offset = [1720000, -3810000, 147000]
  for (const s of late.hydro.particles) s.p = add(s.p, offset)
  const moved = fluidFlash(late.hydro, late.t)
  assert.ok(norm(sub(moved.point, add(beam.point, offset))) < 1e-6)
  assert.ok(norm(sub(moved.normal, beam.normal)) < 1e-10)
})
