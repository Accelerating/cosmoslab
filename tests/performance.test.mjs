import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { Scene } from 'three'
import { comparison } from './convergence.mjs'
import { advance, stepSize, acceleration, DAY, G, norm, sub, mul, add, zero } from '../src/physics.ts'
import { scene, template, defaults } from '../src/scenes.ts'
import { lifeSpeed } from '../src/lifecycle.ts'
import { levels, precision, settings } from '../src/precision.ts'
import { validate } from '../src/save.ts'
import { smallBodies } from '../src/smallBodies.ts'
import { preferences, defaults as device, governor } from '../src/performance.ts'
import { eventCue, soundEngine } from '../src/sound.ts'
import { generate, preset } from '../src/batch.ts'

test('Four profiles converge at the analytic period and import with their branch', () => {
  const { results, period } = comparison()
  const save = validate(JSON.parse(readFileSync('docs/v0.13-precision.json', 'utf8')))
  let previous = Infinity,
    steps = 0
  for (const result of results) {
    assert.ok(result.steps > steps)
    assert.ok(result.error < previous && result.error < 250000)
    const stored =
      result.level === '标准'
        ? save.world
        : save.journal.others.find((b) => b.name === result.level).head.world
    assert.equal(precision(stored), result.level)
    assert.equal(stored.t, period)
    assert.ok(norm(sub(result.world.bodies[1].p, stored.bodies[1].p)) < 0.01)
    steps = result.steps
    previous = result.error
  }
  assert.ok(previous < 1300)
})
test('Legacy precision, malformed combinations and nested frames', () => {
  const data = { version: 3, world: scene('双星'), scene: '双星', speed: DAY }
  for (const high of [false, true]) {
    data.world.high = high
    assert.equal(precision(validate(data).world), high ? '高精度' : '标准')
  }
  for (const value of [null, '极致', '性能', true, 0]) {
    data.world.precision = value
    assert.throws(() => validate(data))
  }
  const demo = JSON.parse(readFileSync('docs/v0.13-precision.json', 'utf8'))
  demo.journal.others[0].start.world.precision = 'invalid'
  assert.throws(() => validate(demo))
})
test('Optimized force kernel agrees with independent direct summation for 65 orbiting masses', () => {
  const w = scene('空白宇宙')
  const bs = generate(w, { ...preset(w, '行星系'), count: 64 }).added
  const a = acceleration(bs)
  for (const [i, b] of bs.entries()) {
    const reference = bs.reduce((sum, o) => {
      if (o === b) return sum
      const d = sub(o.p, b.p)
      return add(sum, mul(d, (G * o.m) / norm(d) ** 3))
    }, zero())
    assert.ok(norm(sub(a[i], reference)) < norm(reference) * 1e-12)
  }
})
test('All profiles respect the SPH stability bound, even in performance mode', () => {
  for (const w of [scene('星云实验'), scene('行星碰撞', { ...defaults, resolution: 128 })]) {
    const dt = stepSize(w)
    for (const [i, level] of levels.entries()) {
      Object.assign(w, settings(level))
      const expected = dt * [1, 1, 0.4, 0.2][i]
      assert.ok(Math.abs(stepSize(w) - expected) < dt * 1e-10)
      const copy = structuredClone(w)
      assert.equal(advance(copy, dt * 3, true).stop, undefined)
      assert.ok(Math.abs(copy.t - expected) < dt * 1e-10)
    }
  }
})
test('Quality governor resists isolated drops, steps down and recovers slowly', () => {
  const adjust = governor()
  let state = '高清'
  for (const rate of [29, 33, 25]) state = adjust(state, rate)
  assert.equal(state, '高清')
  state = adjust(state, 24)
  assert.equal(state, '均衡')
  for (let i = 0; i < 5; i++) state = adjust(state, 58)
  assert.equal(state, '均衡')
  assert.equal(adjust(state, 58), '高清')
  assert.deepEqual(preferences('['), device)
  assert.deepEqual(preferences('{"quality":"future","volume":120,"cues":"yes"}'), device)
  assert.deepEqual(preferences('{"quality":"均衡","volume":0,"monitor":true}'), {
    ...device,
    quality: '均衡',
    volume: 0,
    monitor: true,
  })
})
test('GPU batch grows, hides, releases and never writes display coordinates back into physics', () => {
  const s = new Scene(),
    rocks = smallBodies(s)
  const list = Array.from({ length: 65 }, (_, i) => ({
    b: template('小行星'),
    x: 30 + i,
    y: 70,
    r: 4,
    z: 2e7,
  }))
  const copy = structuredClone(list)
  const update = (a) => rocks.update(a, [], 600, 400, (v) => v, true)
  update(list.slice(0, 2))
  update(list)
  assert.equal(s.children.length, 1)
  const mesh = s.children[0]
  assert.equal(mesh.count, 65)
  assert.equal(mesh.instanceMatrix.array[12], -270)
  assert.equal(mesh.instanceMatrix.array[14], 140000)
  update([])
  assert.equal(mesh.visible, false)
  update(list.slice(0, 4))
  assert.equal(mesh.count, 4)
  assert.deepEqual(list, copy)
  rocks.dispose()
  assert.equal(s.children.length, 0)
})
test('Live signals follow physical events and never replay earlier entries', () => {
  for (const [world, time, kind] of [
    [scene('行星碰撞'), 3600, '撞击'],
    [scene('潮汐解体'), 14000, '撕裂'],
    [scene('黑洞吸积'), 4200, '吸积'],
    [scene('恒星一生'), lifeSpeed(12) * 10, '超新星'],
    [scene('行星碰撞', { ...defaults, resolution: 128 }), 3600, '撞击'],
  ]) {
    const before = structuredClone(world)
    assert.equal(advance(world, time).stop, undefined)
    assert.equal(eventCue(before, world)?.kind, kind)
    assert.equal(eventCue(world, structuredClone(world)), undefined)
  }
})
test('Mute, event and UI channels, cooldown and unavailable audio devices', () => {
  const engine = soundEngine()
  globalThis.document = { hidden: false }
  let created = 0,
    stopped = 0
  const node = () => ({
    gain: param(),
    frequency: param(),
    Q: {},
    threshold: {},
    ratio: {},
    connect: (next) => next,
    start: () => created++,
    stop: (time) => {
      if (time === undefined) stopped++
    },
  })
  const param = () => ({
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
    linearRampToValueAtTime() {},
  })
  globalThis.window = {
    AudioContext: class {
      currentTime = 0
      sampleRate = 48000
      createGain = node
      createBiquadFilter = node
      createDynamicsCompressor = node
      createOscillator = node
      createBuffer() {
        return { getChannelData: () => new Float32Array(48) }
      }
      createBufferSource() {
        return { ...node(), buffer: null }
      }
      close() {}
    },
  }
  try {
    const enabled = { ...device, muted: false }
    assert.equal(engine.play(device, '撞击'), false)
    assert.equal(engine.play({ ...enabled, cues: false }, '播放'), false)
    assert.equal(engine.play({ ...enabled, eventsAudio: false }, '撞击'), false)
    assert.equal(created, 0)
    assert.equal(engine.play(enabled, '撞击'), true)
    assert.equal(engine.play(enabled, '撞击'), false)
    assert.equal(created, 3)
    engine.prepare(device)
    assert.equal(stopped, 3)
    assert.equal(engine.play(enabled, '播放'), true)
    engine.close()
    window.AudioContext = class {
      constructor() {
        throw Error('unavailable')
      }
    }
    assert.equal(engine.play(enabled, '播放'), false)
  } finally {
    delete globalThis.document
    delete globalThis.window
  }
})
