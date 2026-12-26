import { test } from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import { scene, scenes } from '../src/scenes.ts'
import { advance, DAY } from '../src/physics.ts'
import { database, validate } from '../src/save.ts'
test('S01 local and file round trips preserve replay state', async () => {
  for (const name of scenes) {
    const world = scene(name)
    const save = { world, scene: name, version: 3, speed: DAY }
    advance(world, DAY)
    await database('write', name, validate(save))
    const restored = validate(await database('read', name))
    assert.deepEqual(restored, save)
    const copy = validate(JSON.parse(JSON.stringify(save)))
    for (const state of [restored, save, copy]) advance(state.world, DAY)
    assert.deepEqual(restored.world, save.world)
    assert.equal(JSON.stringify(copy.world), JSON.stringify(save.world))
  }
  assert.equal((await database('list')).length, scenes.length)
})
test('S02 reject invalid data before replacing the scene', () => {
  const save = { world: scene('地月系统'), scene: '地月系统', version: 3, speed: DAY }
  for (const mutate of [
    (s) => (s.version = 9),
    (s) => (s.world.bodies[0].r = -1),
    (s) => (s.world.bodies[0].m = Infinity),
    (s) => (s.world.bodies[0].v = [0, 0]),
    (s) => (s.world.bodies[0].axis = [0, 0, 0]),
    (s) => (s.world.bodies[1].id = s.world.bodies[0].id),
    (s) => (s.world.bodies[1].p = s.world.bodies[0].p),
    (s) => s.world.events.push({ text: 'bad', t: NaN }),
  ]) {
    const copy = structuredClone(save)
    mutate(copy)
    assert.throws(() => validate(copy))
  }
})

test('S03 concurrent first saves cannot overwrite the same name without confirmation', async () => {
  const first = { world: scene('地月系统'), scene: '地月系统', version: 3, speed: DAY }
  const second = { ...first, speed: 2 * DAY }
  const name = '两个标签页的同名存档'
  const results = await Promise.allSettled([
    database('create', name, first),
    database('create', name, second),
  ])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal(results.find((r) => r.status === 'rejected').reason.name, 'ConstraintError')
  const saved = await database('read', name)
  assert.equal(saved.speed, results[0].status === 'fulfilled' ? DAY : 2 * DAY)
  await database('write', name, second)
  assert.deepEqual(await database('read', name), second)
})
