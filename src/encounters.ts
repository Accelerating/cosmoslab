import { bodyId } from './identity.ts'
import { guardRadius } from './lifecycle.ts'
import { inertia } from './interior.ts'
import { subjects } from './journal.ts'
import { combineClimate, depositHeat, partitionHeat } from './climate.ts'
import { G, add, mul, sub, norm, dot, cross, unit, zero, type Vec } from './vectors.ts'
import type { Body, World } from './physics.ts'

export type Stream = { host: string; axis: Vec; tangent: Vec; radius: number; width: number; mu: number }
export type Encounter = {
  kind: '合并' | '再聚集' | '破碎' | '擦碰' | '潮汐解体'
  parents: string[]
  masses: number[]
  products: string[]
  speed: number
  angle: number
  heat: number
  origin: Vec
  velocity: Vec
  radius: number
  contact?: { point: Vec; normal: Vec; size: number }
  stream?: Stream
  limited?: boolean
}
const strength = (b: Body) => {
  const m = b.surface?.mix
  return m ? m.rock * 45000 + m.iron * 120000 + m.water * 6000 : 0
}
const gas = (b: Body) => b.surface && b.surface.mix.helium + b.surface.mix.hydrogen > 0.5
export const susceptible = (b: Body) => !!b.surface && !b.debris && !b.fixed && !gas(b)
const available = (w: World) => Math.max(0, (w.limit ?? 32) - w.bodies.filter((b) => b.debris).length)
function perpendicular(n: Vec) {
  return unit(cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]))
}
function overlaps(a: Body, b: Body) {
  return norm(sub(a.p, b.p)) <= Math.max(a.r + b.r, guardRadius(a) + b.r, guardRadius(b) + a.r)
}
function clear(products: Body[], rest: Body[]) {
  return products.every(
    (p, i) => !rest.some((b) => overlaps(p, b)) && !products.slice(0, i).some((b) => overlaps(p, b)),
  )
}
// Specific centre-of-mass kinetic energy, reduced by the incident angle.
// Strength and thresholds are adjustable game approximations, not SPH data.
export function impact(a: Body, b: Body) {
  const m = a.m + b.m,
    mu = (a.m / m) * b.m
  const n = unit(sub(a.p, b.p)),
    dv = sub(a.v, b.v),
    speed = norm(dv)
  const cosine = speed ? Math.min(1, Math.abs(dot(n, dv)) / speed) : 1
  const angle = (Math.acos(cosine) * 180) / Math.PI
  const energy = 0.5 * mu * speed ** 2
  const r = Math.cbrt(a.r ** 3 + b.r ** 3)
  const binding = (0.6 * G * m) / r
  const material = (strength(a) * a.m + strength(b) * b.m) / m
  const severity = ((energy / m) * cosine ** 2) / (1.65 * binding + material)
  const escape = Math.sqrt((2 * G * m) / (a.r + b.r))
  return { angle, speed, energy, escape, severity, n, dv, r, m }
}
// The common angular
// speed distributes residual angular momentum in proportion to moment of inertia.

function transferSpin(incoming: Body[], outgoing: Body[], origin: Vec, velocity: Vec) {
  const orbital = (b: Body) => mul(cross(sub(b.p, origin), sub(b.v, velocity)), b.m)
  let residual = zero(),
    sum = 0
  for (const b of incoming) {
    if (b.proto) residual = add(residual, b.proto.angular)
    residual = add(residual, add(orbital(b), mul(unit(b.axis), (2 * Math.PI * inertia(b)) / b.spin)))
  }
  for (const b of outgoing) {
    residual = sub(residual, orbital(b))
    sum += inertia(b)
  }
  const amount = norm(residual)
  for (const b of outgoing) {
    b.axis = amount ? unit(residual) : b.axis
    b.spin = amount ? Math.min(1e100, (2 * Math.PI * sum) / amount) : 1e100
  }
}
function shard(base: Body, index: number, mass: number, p: Vec, v: Vec): Body {
  return {
    ...base,
    interior: undefined,
    id: bodyId(),
    kind: '小行星',
    debris: true,
    strain: 0,
    crater: undefined,
    name: base.name.slice(0, 18) + ' · 碎块 ' + index,
    m: mass,
    r: base.r * Math.cbrt(mass / base.m),
    p,
    v,
    seed: 0,
    surface: base.surface ? { ...base.surface, terrain: 0 } : undefined,
  }
}
function split(core: Body, n: Vec, energy: number, severity: number, count: number) {
  const fraction = Math.min(0.82, 0.25 + 0.36 * (severity - 1))
  const mass = (core.m * fraction) / count
  const ejected = energy * Math.min(0.54, 0.065 + 0.16 * (severity - 1))
  const v0 = Math.sqrt((2 * ejected) / (core.m * fraction))
  const main = { ...core, m: core.m * (1 - fraction), r: core.r * Math.cbrt(1 - fraction) }
  const u = perpendicular(n),
    v = cross(n, u)
  const products = [main]
  // Paired ejecta cancel recoil and retain the original centre of mass.
  for (let i = 0; i < count / 2; i++) {
    const z = (i + 0.5) / (count / 2),
      phi = 2.39996323 * i
    const d = add(
      mul(n, z),
      mul(add(mul(u, Math.cos(phi)), mul(v, Math.sin(phi))), Math.sqrt(1 - z * z)),
    )
    for (const sign of [1, -1]) {
      const p = add(core.p, mul(d, sign * core.r * 1.64))
      products.push(shard(core, products.length, mass, p, add(core.v, mul(d, sign * v0))))
    }
  }
  return { products, ejected }
}
export function resolveImpact(w: World, i: number, j: number) {
  const a = w.bodies[i],
    b = w.bodies[j]
  const { angle, speed, energy, escape, severity, n, dv, r, m } = impact(a, b)
  const avg = (key: 'p' | 'v') => add(mul(a[key], a.m / m), mul(b[key], b.m / m))
  const origin = avg('p'),
    velocity = avg('v')
  const parent = a.kind === '恒星' ? a : b.kind === '恒星' ? b : a.m > b.m ? a : b
  const bothDebris = !!a.debris && !!b.debris
  const ordinary = !w.simple && a.surface && b.surface && !gas(a) && !gas(b)
  const encounter: Encounter = {
    kind: a.debris || b.debris ? '再聚集' : '合并',
    speed,
    angle,
    origin,
    velocity,
    radius: r,
    contact: { point: add(b.p, mul(n, b.r)), normal: n, size: Math.min(a.r, b.r) },
    parents: [b.name, a.name],
    masses: [b.m, a.m],
    products: [],
    heat: 0,
  }
  const log = (out: Body[], loss: number) => {
    encounter.products = out.map((o) => o.id)
    w.events.push({
      t: w.t,
      text: b.name + ' 与 ' + a.name + ' ' + encounter.kind,
      subjects: subjects([b, a, ...out]),
      detail:
        encounter.kind !== '擦碰' &&
        (a.life || b.life || a.interior || b.interior || a.weather || b.weather)
          ? [
              ...(a.life || b.life ? ['合并后结束孤立恒星演化'] : []),
              ...(a.interior || b.interior ? ['碰撞混合，产物按均质球计算'] : []),
              ...(a.weather || b.weather ? ['碰撞后结束纬带模拟，按全球平均处理表层热量'] : []),
            ]
          : undefined,
      from: [b.id, a.id],
      to: out[0].id,
      loss,
      encounter,
    })
  }
  // A separating contact after a glancing blow must not immediately collide again.
  if (ordinary && angle > 52 && speed > escape * 1.2 && dot(n, dv) < 0) {
    const radial = dot(n, dv),
      distance = norm(sub(a.p, b.p))
    const gap = Math.max(0, (a.r + b.r) * (1 + 1e-10) - distance)
    // The separating offset changes the lever arm. Keep r × v invariant.
    const tangent = sub(dv, mul(n, radial))
    const impulse = sub(mul(n, -1.38 * radial), mul(tangent, gap / (distance + gap)))
    a.p = add(a.p, mul(n, (gap * b.m) / m))
    b.p = sub(b.p, mul(n, (gap * a.m) / m))
    a.v = add(a.v, mul(impulse, b.m / m))
    b.v = sub(b.v, mul(impulse, a.m / m))
    const next = add(dv, impulse)
    const lost = Math.max(0, 0.5 * (a.m / m) * b.m * (dot(dv, dv) - dot(next, next)))
    encounter.kind = '擦碰'
    encounter.heat = depositHeat(a, lost * 5e-7) + depositHeat(b, lost * 5e-7)
    log([b, a], lost)
    return
  }
  const core: Body = {
    ...parent,
    id: bodyId(),
    name: bothDebris
      ? '聚合体 · ' + (w.events.length + 1)
      : a.debris || b.debris
        ? parent.name
        : (b.name + ' · ' + a.name).slice(0, 64),
    m,
    r,
    p: origin,
    v: velocity,
    strain: 0,
    debris: bothDebris,
  }
  delete core.proto
  delete core.life
  delete core.interior
  combineClimate(a, b, core)
  if (ordinary && (!core.crater || core.crater.size < (0.65 * Math.min(a.r, b.r)) / r)) {
    const direction = parent === b ? n : mul(n, -1)
    core.crater = { direction, size: Math.min(0.55, (0.65 * Math.min(a.r, b.r)) / r) }
  }
  let out = [core],
    loss = energy
  if (ordinary && severity >= 1 && !a.debris && !b.debris) {
    const count = Math.min(12, Math.floor(available(w) / 2) * 2)
    if (count >= 4) {
      const { products, ejected } = split(core, n, energy, severity, count)
      if (
        clear(
          products,
          w.bodies.filter((x) => x !== a && x !== b),
        )
      ) {
        out = products
        loss -= ejected
        encounter.kind = '破碎'
      }
    }
    encounter.limited = out.length === 1
  }
  // Visual scar only. The climate model receives its own energy share below.
  if (ordinary && core.crater && core.crater !== parent.crater && core.crater.size > 0.18) {
    const extent = Math.min(1, loss / m / 8e7)
    if (extent > 0.03) core.crater.melt = { formed: w.t, extent }
  }
  if (out.length > 1) partitionHeat(core, out)
  if (!w.simple) transferSpin([a, b], out, origin, velocity)
  if (!w.simple) for (const body of out) encounter.heat += depositHeat(body, loss * 1e-6 * (body.m / m))
  log(out, loss)
  w.bodies.splice(Math.max(i, j), 1)
  w.bodies.splice(Math.min(i, j), 1, ...out)
}
// Fluid Roche radius reduced for small cohesive bodies. The finite exposure
// timescale suppresses instant breakup during a brief encounter.
export function tide(b: Body, host: Body) {
  const d = norm(sub(b.p, host.p))
  const fluid = 2.44 * b.r * Math.cbrt(host.m / b.m)
  const radius = fluid / Math.cbrt(1 + strength(b) / ((G * b.m) / b.r))
  const time = Math.sqrt(b.r ** 3 / (G * b.m))
  return { d, fluid, radius, time, ratio: radius / d }
}
function disrupt(w: World, b: Body, host: Body, count: number) {
  const x = sub(b.p, host.p),
    d = norm(x),
    axis = unit(x)
  const rel = sub(b.v, host.v),
    h = cross(x, rel)
  const tangent = norm(h) ? unit(cross(h, x)) : perpendicular(axis)
  const step = (b.r / Math.cbrt(count)) * 2.36
  const width = (step * (count - 1)) / 2,
    mu = G * host.m
  if (width >= d) return false
  const orbit = Math.sqrt(mu / d)
  const pieces: Body[] = []
  let mean = zero()
  for (let i = 0; i < count; i++) {
    const dx = i * step - width
    const delta = mul(tangent, Math.sqrt(mu / (d + dx)) - orbit)
    const item = shard(b, i + 1, b.m / count, add(b.p, mul(axis, dx)), add(b.v, delta))
    mean = add(mean, mul(delta, 1 / count))
    pieces.push(item)
  }
  for (const p of pieces) p.v = sub(p.v, mean)
  if (
    !clear(
      pieces,
      w.bodies.filter((a) => a !== b),
    )
  )
    return false
  partitionHeat(b, pieces)
  transferSpin([b], pieces, b.p, b.v)
  const stream: Stream | undefined =
    norm(sub(rel, mul(tangent, orbit))) < orbit * 0.18
      ? { host: host.id, axis, tangent, radius: d, width, mu }
      : undefined
  const encounter: Encounter = {
    kind: '潮汐解体',
    parents: [b.name],
    masses: [b.m],
    products: pieces.map((p) => p.id),
    heat: 0,
    speed: norm(rel),
    angle: 0,
    origin: b.p,
    velocity: b.v,
    radius: b.r,
    stream,
  }
  w.events.push({
    t: w.t,
    text: b.name + ' 被 ' + host.name + ' 潮汐撕裂',
    subjects: subjects([b, host, ...pieces]),
    detail:
      b.interior || b.weather
        ? [
            ...(b.interior ? ['解体后碎块按均质球计算'] : []),
            ...(b.weather ? ['解体后结束纬带模拟'] : []),
          ]
        : undefined,
    from: [b.id],
    to: pieces[count / 2].id,
    encounter,
  })
  w.bodies.splice(w.bodies.indexOf(b), 1, ...pieces)
  return true
}
export function applyTides(w: World, dt: number, preview: boolean) {
  for (const b of w.bodies) {
    if (!susceptible(b)) continue
    let host: Body | undefined,
      ratio = 0,
      time = 1
    for (const a of w.bodies) {
      if (a.m < 50 * b.m || a.kind === '黑洞') continue
      const stress = tide(b, a)
      if (stress.ratio > ratio) {
        host = a
        ratio = stress.ratio
        time = stress.time
      }
    }
    if (!host || ratio <= 1) {
      if (b.strain) b.strain = 0
      continue
    }
    b.strain = Math.min(1, (b.strain ?? 0) + (dt * (ratio ** 3 - 1)) / time)
    if (b.strain < 1) continue
    if (preview) return b.name + ' 即将潮汐解体'
    const max = Math.min(16, available(w))
    if (max < 4) return b.name + ' 达到碎块上限，请提高上限或切换合并模式'
    for (let count = max - (max % 2); count >= 4; count -= 2) if (disrupt(w, b, host, count)) return
    return b.name + ' 周围没有足够的分离空间，已暂停'
  }
}
