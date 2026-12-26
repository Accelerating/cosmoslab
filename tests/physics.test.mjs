import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pair, template, scene } from '../src/scenes.ts'
import {
  G,
  DAY,
  EARTH,
  sub,
  mul,
  add,
  norm,
  cross,
  dot,
  advance,
  step,
  acceleration,
  predict,
  orbitVelocity,
  schwarz,
  limit,
} from '../src/physics.ts'
const r = 4e8,
  v = Math.sqrt((G * 2 * EARTH) / r),
  T = (2 * Math.PI * r) / v
function system(k = 1) {
  const w = scene('空白宇宙')
  w.bodies = pair(template('行星'), template('行星'), r)
  for (let b of w.bodies) b.v = mul(b.v, k)
  return w
}
const relative = (w, key = 'p') => sub(w.bodies[1][key], w.bodies[0][key])
const energy = (w) => norm(relative(w, 'v')) ** 2 / 2 - (G * 2 * EARTH) / norm(relative(w))
test('P01 inertia', () => {
  const w = scene('空白宇宙'),
    a = template('行星')
  a.v = [4, 3, -1]
  w.bodies.push(a)
  for (let i = 1; i <= 10; i++) {
    advance(w, 10)
    assert.deepEqual(w.bodies[0].p, mul(a.v, 10 * i))
    assert.deepEqual(w.bodies[0].v, a.v)
  }
})
for (const high of [false, true])
  test('P02 10 orbits ' + (high ? 'high' : 'standard'), () => {
    const w = system()
    w.high = high
    let dr = 0,
      de = 0,
      dl = 0,
      dc = 0,
      count = 0
    const e = energy(w)
    for (let i = 1; i <= 1000; i++) {
      count += advance(w, T / 100).count
      const x = relative(w),
        u = relative(w, 'v')
      dr = Math.max(dr, Math.abs(norm(x) / r - 1))
      de = Math.max(de, Math.abs(energy(w) / e - 1))
      dl = Math.max(dl, Math.abs(norm(cross(x, u)) / (r * v) - 1))
      dc = Math.max(dc, norm(add(...w.bodies.map((b) => b.p))) / 2 / r)
    }
    const final = norm(sub(relative(w), [r, 0, 0])) / r
    console.log({ dr, de, dl, dc, final, count })
    assert.ok(
      dr < (high ? 1e-4 : 1e-3) &&
        de < (high ? 1e-4 : 1e-3) &&
        dl < 1e-8 &&
        dc < 1e-9 &&
        final < (high ? 0.001 : 0.01),
    )
  })
test('P03 ellipse', () => {
  const w = system(1.2)
  const period = T / (2 - 1.2 ** 2) ** 1.5
  advance(w, period / 2)
  assert.ok(Math.abs(norm(relative(w)) / ((18 * r) / 7) - 1) < 0.005)
  advance(w, period / 2)
  assert.ok(Math.abs(norm(relative(w)) / r - 1) < 0.005)
})
test('P04 escape', () => {
  const w = system(1.5)
  for (let k = 0; k < 200; k++) {
    const before = norm(relative(w))
    assert.ok(Math.abs(energy(w) / (v ** 2 / 8) - 1) < 0.005)
    if (before >= 5 * r) return
    advance(w, T / 100)
    assert.ok(norm(relative(w)) > before)
  }
  assert.fail('escape radius')
})
test('P05 cross-system acceleration', () => {
  const w = system(),
    right = system().bodies
  const a = acceleration(w.bodies)
  right.forEach((b) => (b.p[0] += 20 * r))
  w.bodies.push(...right)
  const b = acceleration(w.bodies)
  for (let i = 0; i < 2; i++) {
    const expected = G * EARTH * (1 / (20 * r) ** 2 + 1 / ((21 - 2 * i) * r) ** 2)
    assert.ok(Math.abs((b[i][0] - a[i][0]) / expected - 1) < 1e-8)
  }
  advance(w, DAY)
  assert.ok(Math.abs(w.bodies.reduce((s, b) => s + b.p[0], 0) / 4 / r - 10) < 1e-9)
})
test('P06 fixed-step convergence', () => {
  const [a, b, c] = [512, 1024, 4096].map((n) => {
    const w = system(1.2)
    for (let i = 0; i < n; i++) step(w, T / n)
    return relative(w)
  })
  assert.ok(norm(sub(a, c)) > 2 * norm(sub(b, c)))
})
test('P07 prediction isolation and consistency', () => {
  const w = system(),
    copy = structuredClone(w)
  let forecast
  for (let i = 0; i < 10; i++) forecast = predict(w, T)
  assert.deepEqual(w, copy)
  for (const f of forecast.frames) {
    advance(w, f.t - w.t)
    assert.ok(
      norm(sub(relative(w), sub(f.points[w.bodies[1].id], f.points[w.bodies[0].id]))) / r < 0.001,
    )
  }
})
function crash(y = 0) {
  const w = system()
  w.bodies.forEach((b, i) => {
    b.m = i ? 1e5 : 2e5
    b.r = 10
    b.p = [i ? 100 : -100, i ? y : 0, 0]
    b.v = [i ? -200 : 300, 0, 0]
  })
  return w
}
test('P08 inelastic merge', () => {
  const w = crash(8),
    ids = w.bodies.map((b) => b.id)
  step(w, 1)
  assert.equal(w.bodies.length, 1)
  const a = w.bodies[0],
    e = w.events[0]
  assert.equal(a.m, 3e5)
  assert.ok(Math.abs(a.r ** 3 - 2000) < 1e-9 && Math.abs(a.v[0] * a.m - 4e7) < 1e-6)
  assert.ok(norm(sub(a.p, [-100 / 3 + (400 * w.t) / 3, 8 / 3, 0])) < 1e-8)
  assert.deepEqual(e.from, ids)
  assert.equal(e.to, a.id)
  assert.ok(e.loss > 0)
})
test('P09 transit, miss and fixed-body stop', () => {
  const a = crash(),
    b = crash(21),
    c = crash()
  c.bodies[0].fixed = true
  assert.match(predict(a, 1).reason, /接触/)
  step(a, 1)
  step(b, 1)
  assert.equal(a.bodies.length, 1)
  assert.equal(b.bodies.length, 2)
  assert.match(step(c, 1), /解除固定/)
  assert.equal(c.t, 0)
})
test('P10 black hole far-field and boundary', () => {
  for (const dual of [false, true]) {
    const w = system(),
      a = template('黑洞'),
      b = template(dual ? '黑洞' : '小行星')
    b.m *= 2
    if (dual) b.r = schwarz(b.m)
    b.p = [limit(a, b) * 5, 0, 0]
    w.bodies = [a, b]
    assert.deepEqual(acceleration([a, b]), acceleration([{ ...a, kind: '恒星' }, b]))
    assert.match(advance(w, 10).stop, /黑洞/)
    assert.ok(norm(relative(w)) >= limit(a, b))
    assert.equal(w.bodies.length, 2)
  }
})
test('U12 inclined orbit relative to moving body', () => {
  const [a, b] = system().bodies
  a.v = [15, -12, 13]
  b.p[2] += r
  const dx = sub(b.p, a.p),
    u = sub(orbitVelocity(b, a, 0.7), a.v)
  assert.ok(Math.abs(dot(dx, u)) / (r * v) < 1e-12)
  assert.ok(Math.abs(norm(u) / Math.sqrt((2 * G * EARTH) / norm(dx)) - 1) < 1e-12)
  assert.ok(norm(add(u, sub(orbitVelocity(b, a, 0.7, -1), a.v))) < 1e-10)
})
