import { test } from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import { scene } from '../src/scenes.ts'
import { advance, DAY, G, sub, norm, mul } from '../src/physics.ts'
import {
  begin,
  reading,
  differences,
  record,
  pin,
  fork,
  swap,
  edits,
  lineage,
  catalog,
  trace,
  maxPoints,
  maxMarks,
} from '../src/journal.ts'
import { validate, database } from '../src/save.ts'

const frame = (world) => ({ world, speed: DAY })
test('Readouts count each pair once and measure vector change even at nearly zero total momentum', () => {
  const w = scene('地月系统'),
    [a, b] = w.bodies,
    d = norm(sub(a.p, b.p)),
    r = reading(w)
  assert.ok(Math.abs(r.energy / ((-G * a.m * b.m) / (2 * d)) - 1) < 1e-12)
  assert.ok(norm(r.momentum) < 1e-14 * r.scale[0])
  assert.ok(r.scale.every((x) => x > 0))
  const reverse = { ...r, momentum: [1, 0, 0], angular: mul(r.angular, -1) }
  assert.equal(differences({ ...r, momentum: [-1, 0, 0] }, reverse)[1], 2)
  assert.equal(differences(r, reverse)[2], 2 * norm(r.angular))
  advance(w, DAY * 10)
  const delta = differences(r, reading(w))
  assert.equal(delta[0], 0)
  assert.ok(delta[2] / r.scale[1] < 1e-11)
  assert.ok(Math.abs(delta[3]) / r.scale[2] < 1e-7)
  assert.deepEqual(reading(scene('空白宇宙')).scale, [0, 0, 0])
})
test('Absorbed angular momentum and fixed bodies are included in diagnostics', () => {
  const w = scene('黑洞吸积'),
    r = reading(w)
  advance(w, 5000)
  const now = reading(w)
  assert.ok(now.feeding)
  assert.ok(differences(r, now)[2] / r.scale[1] < 1e-11)
  w.bodies[0].fixed = true
  assert.equal(reading(w).fixed, true)
})
test('Marks, branch heads and loaded snapshots cannot mutate each other', async () => {
  const w = scene('地月系统')
  let j = begin(w, DAY)
  advance(w, DAY)
  j = record(j, w, 0)
  j = pin(j, frame(w), '发射前')
  advance(w, DAY)
  j = record(j, w, 0)
  const origin = structuredClone(w)
  const mark = j.current.marks[0]
  j = fork(j, frame(w), mark, '加速')
  const next = structuredClone(j.current.start.world)
  next.bodies[1].v = mul(next.bodies[1].v, 1.2)
  advance(next, DAY)
  j = record(j, next, 0)
  assert.deepEqual(j.others[0].head.world, origin)
  assert.notDeepEqual(next.bodies[1].v, mark.world.bodies[1].v)
  const save = validate({ version: 3, scene: '地月系统', ...frame(next), journal: j })
  await database('write', '分支', save)
  const fromDB = validate(await database('read', '分支'))
  assert.deepEqual(fromDB, save)
  const restored = validate(JSON.parse(JSON.stringify(fromDB)))
  // JSON normalizes -0 to 0.
  assert.equal(JSON.stringify(restored), JSON.stringify(save))
  const back = swap(restored.journal, frame(restored.world), restored.journal.others[0])
  assert.deepEqual(back.frame.world, origin)
  assert.equal(back.book.current.marks[0].world.t, DAY)
  assert.deepEqual(back.book.others[0].head.world, next)
  back.frame.world.bodies[1].surface.temperature = 5000
  assert.deepEqual(j.others[0].head.world, origin)
  assert.throws(() => fork(j, frame(next), mark, '主线'))
})
test('Interventions, downsampling and shared reference trajectories have stable baselines', () => {
  const w = scene('地月系统'),
    [a, b] = w.bodies
  let j = begin(w, DAY)
  for (let i = 0; i < maxPoints * 3; i++) {
    advance(w, 60)
    j = record(j, w, 0)
  }
  assert.ok(j.current.points.length <= maxPoints)
  assert.equal(j.current.points[0].t, 0)
  const last = trace(j.current, w, b.id, a.id, 0).at(-1)
  assert.deepEqual(last, sub(w.bodies[1].p, w.bodies[0].p))
  const before = structuredClone(w)
  w.bodies[1].m *= 2
  j = record(j, w, 0, frame(before))
  assert.deepEqual(j.current.prior.world, before)
  assert.match(edits(before.bodies[1], w.bodies[1]).join(''), /质量.*→/)
  for (let i = 0; i < maxMarks; i++) j = pin(j, frame(w), '标记' + i)
  assert.throws(() => pin(j, frame(w), '上限'))
})
test('Archive can find ancestors of a fragment after a collision and removed bodies by id', () => {
  const w = scene('行星碰撞'),
    origin = structuredClone(w)
  const b = w.bodies[0]
  w.events.push({ t: 0, text: '修改参数', subjects: [{ id: b.id, name: b.name }], intervention: true })
  advance(w, 1550)
  const fragment = w.bodies.find((o) => o.debris)
  assert.ok(fragment)
  assert.ok(lineage(w.events, fragment.id).some((e) => e.text === '修改参数'))
  assert.equal(lineage(w.events, b.id).length, 2)
  assert.equal(lineage(w.events, 'unrelated').length, 0)
  assert.equal(catalog(w, origin).get(b.id), b.name)
})
test('Journal validation covers inactive branch heads, points, snapshot worlds and labels', () => {
  const w = scene('地月系统')
  const j = pin(begin(w, DAY), frame(w), '起点')
  const save = {
    version: 3,
    scene: '地月系统',
    ...frame(w),
    journal: fork(j, frame(w), j.current.marks[0], '旁支'),
  }
  for (const mutate of [
    (j) => (j.others[0].head.world.bodies[0].m = NaN),
    (j) => (j.others[0].marks[0].world.t = 1000),
    (j) => (j.others[0].name = j.current.name),
    (j) => (j.current.points[0].mass = -1),
    (j) => (j.current.points[0].positions.bad = [1, 2, 3]),
    (j) => (j.current.points[0].angular = [0, Infinity, 0]),
    (j) => (j.current.points.length = 0),
    (j) => j.current.start.world.events.push({ t: 0, text: 'x', subjects: [null] }),
  ]) {
    const copy = structuredClone(save)
    mutate(copy.journal)
    assert.throws(() => validate(copy))
  }
  assert.doesNotThrow(() => validate({ ...save, journal: undefined }))
})
