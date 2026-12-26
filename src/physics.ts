import { steps, precision, type Precision } from './precision.ts'
import { fluidStep, fluidField, type Hydro } from './hydro.ts'
import {
  type Life,
  type Ejection,
  compact,
  guardRadius,
  growth,
  evolveStars,
  stellarStep,
} from './lifecycle.ts'
import type { Weather } from './weather.ts'
import type { Interior } from './interior.ts'
import { formStar } from './formation.ts'
import { cloudField, cloudBoundary, type Cloud } from './matter.ts'
import { transfer, type Disk } from './accretion.ts'
import { evolve, type Surface } from './climate.ts'
import { G, zero, add, mul, sub, norm, dot, cross, unit, type Vec } from './vectors.ts'
import { resolveImpact, applyTides, type Encounter } from './encounters.ts'
export * from './vectors.ts'
export const kinds = ['恒星', '行星', '卫星', '小行星', '黑洞', '彗星'] as const
export type Kind = (typeof kinds)[number]
export type Body = {
  id: string
  name: string
  kind: Kind
  m: number
  r: number
  p: Vec
  v: Vec
  color: string
  glow: boolean
  spin: number
  axis: Vec
  fixed: boolean
  seed: number
  proto?: { born: number; angular: Vec }
  stellarK?: number
  life?: Life
  surface?: Surface
  interior?: Interior
  weather?: Weather
  debris?: boolean
  strain?: number
  shed?: number
  disk?: Disk
  crater?: { direction: Vec; size: number; melt?: { formed: number; extent: number } }
}
export type Entry = {
  t: number
  text: string
  subjects?: { id: string; name: string }[]
  detail?: string[]
  intervention?: boolean
  from?: string[]
  to?: string
  loss?: number
  encounter?: Encounter
  fluid?: boolean
  stage?: string
  ejection?: Ejection
}
export type World = {
  hydro?: Hydro
  cloud?: Cloud
  bodies: Body[]
  t: number
  events: Entry[]
  high: boolean
  precision?: Precision
  god: boolean
  simple?: boolean
  limit?: number
  experiment?: {
    speed: number
    angle: number
    distance: number
    ids: string[]
    resolution?: number
    donor?: '恒星' | '气态行星'
  }
}
export type Track = { t: number; temp?: Record<string, number>; points: Record<string, Vec> }
export const snapshot = (w: World, thermal = false): Track => ({
  ...(thermal
    ? {
        temp: Object.fromEntries(
          w.bodies.filter((b) => b.surface).map((b) => [b.id, b.surface!.temperature]),
        ),
      }
    : {}),
  t: w.t,
  points: Object.fromEntries(w.bodies.map((b) => [b.id, b.p])),
})
// With a fixed reference the secondary cannot accelerate the primary.
export const orbitalMu = (b: Body, ref: Body) => G * (ref.m + (ref.fixed ? 0 : b.m))
export function orbitVelocity(b: Body, ref: Body, tilt = 0, sign = 1) {
  const dp = sub(b.p, ref.p),
    n = unit(dp)
  let tangent = unit(cross([0, 0, 1], n))
  if (!norm(tangent)) tangent = [1, 0, 0]
  const d = add(mul(tangent, Math.cos(tilt)), mul(cross(n, tangent), Math.sin(tilt)))
  return add(ref.v, mul(d, sign * Math.sqrt(orbitalMu(b, ref) / norm(dp))))
}
export const limit = (a: Body, b: Body) => Math.max(guardRadius(a) + b.r, guardRadius(b) + a.r)
export function acceleration(bs: Body[]) {
  const result = bs.map(zero)
  for (let i = 0; i < bs.length; i++)
    for (let j = 0; j < i; j++) {
      const a = bs[i],
        b = bs[j],
        x = a.p[0] - b.p[0],
        y = a.p[1] - b.p[1],
        z = a.p[2] - b.p[2]
      const r2 = x * x + y * y + z * z
      if (!r2) continue
      const f = G / (r2 * Math.sqrt(r2)),
        fx = x * f,
        fy = y * f,
        fz = z * f
      const left = result[i],
        right = result[j]
      left[0] -= fx * b.m
      left[1] -= fy * b.m
      left[2] -= fz * b.m
      right[0] += fx * a.m
      right[1] += fy * a.m
      right[2] += fz * a.m
    }
  return result
}
// Limit each kick by the shortest local orbital and crossing timescales.
function forces(w: World) {
  const acc = acceleration(w.bodies)
  const fluid = w.cloud && cloudField(w.cloud, w.bodies, acc)
  return { acc, fluid }
}
export function stepSize(w: World, fluid = w.cloud ? forces(w).fluid : undefined) {
  const profile = steps[precision(w)]
  if (w.hydro) return fluidField(w.hydro, w.bodies[0]).dt * profile.fluid
  let orbit2 = Infinity,
    crossing2 = Infinity
  const bs = w.bodies
  for (let i = 0; i < bs.length; i++)
    for (let j = 0; j < i; j++) {
      const a = bs[i],
        b = bs[j],
        offset = sub(a.p, b.p),
        dv = sub(a.v, b.v),
        r2 = dot(offset, offset),
        v2 = dot(dv, dv)
      // Compare squared timescales before taking the two final square roots.
      orbit2 = Math.min(orbit2, (r2 * Math.sqrt(r2)) / (G * (a.m + b.m)))
      if (v2 > 0) crossing2 = Math.min(crossing2, r2 / v2)
    }
  return Math.min(
    fluid ? fluid.dt * profile.fluid : Infinity,
    Math.sqrt(orbit2) * profile.orbit,
    Math.sqrt(crossing2) * profile.crossing,
  )
}
// Earliest contact on the drift segment, including transits with both endpoints outside.
function contact(bs: Body[], drifts: Vec[], tEnd: number) {
  const swell = bs.map((b) => growth(b, tEnd))
  const guards = bs.map(guardRadius)
  // Each swept sphere fits inside this interval along X. Reject only disjoint
  // intervals. The full quadratic below still tests crossing and growing bodies.
  const reach = bs.map((b, i) => Math.max(guards[i], b.r) + swell[i] + Math.abs(drifts[i][0]))
  let fraction = Infinity,
    pair: [number, number] | undefined
  for (let i = 0; i < bs.length; i++)
    for (let j = 0; j < i; j++) {
      const a = bs[i],
        b = bs[j]
      if (Math.abs(a.p[0] - b.p[0]) > reach[i] + reach[j]) continue
      const x = sub(a.p, b.p),
        d = sub(drifts[i], drifts[j])
      const radius = Math.max(guards[i] + b.r, guards[j] + a.r),
        grow = swell[i] + swell[j],
        q = dot(d, d) - grow ** 2,
        c = dot(x, x) - radius ** 2,
        l = -dot(x, d) + radius * grow,
        disc = l * l - q * c
      const t = c <= 0 ? 0 : (l > 0 || q < 0) && disc >= 0 ? c / (l + Math.sqrt(disc)) : Infinity
      if (t <= 1 && t < fraction) {
        fraction = t
        pair = [i, j]
      }
    }
  return { fraction, pair }
}
// Velocity Verlet. The end kick is computed before any inelastic merge.
export function step(w: World, dt: number, preview = false, field = forces(w)): string | undefined {
  if (w.hydro) return fluidStep(w, dt, preview)
  // A direct single-step request stops at a stage change, as it does for contact.
  dt = Math.min(dt, stellarStep(w))
  if (dt > 0 && w.t + dt === w.t) return '当前步长已达数值精度极限'
  const bs = w.bodies,
    { acc, fluid } = field
  const drift = (h: number) =>
    bs.map((b, i) => (b.fixed ? zero() : mul(add(b.v, mul(acc[i], h / 2)), h)))
  let ds = drift(dt),
    hit = contact(bs, ds, w.t + dt)
  if (hit.pair) {
    const [i, j] = hit.pair,
      a = bs[i],
      b = bs[j]
    const names = a.name + ' / ' + b.name
    if (compact(a) || compact(b))
      return (
        names +
        (a.kind === '黑洞' || b.kind === '黑洞'
          ? ' 达到黑洞远场模型边界，已暂停'
          : ' 达到中子星远场模型边界，已暂停')
      )
    if (a.fixed || b.fixed) return names + ' 即将接触，请先解除固定'
    if (preview) return names + ' 即将接触'
    // Refit the short drift to its contact time to retain second-order accuracy.
    let low = 0,
      high = dt
    for (let k = 0; k < 34; k++) {
      const mid = (low + high) / 2
      if (contact(bs, drift(mid), w.t + mid).pair) high = mid
      else low = mid
    }
    dt = high
    ds = drift(dt)
    hit = contact(bs, ds, w.t + dt)
  }
  const moved = bs.map((b, i) => ({ ...b, p: add(b.p, ds[i]) }))
  const end = acceleration(moved)
  let evolved = w.cloud
  if (fluid && w.cloud) {
    const next = {
      ...w.cloud,
      particles: w.cloud.particles.map(({ p, v, tag }, i) => ({
        ...(tag !== undefined ? { tag } : {}),
        p: add(p, mul(add(v, mul(fluid.acc[i], dt / 2)), dt)),
        // Predict velocities for the dissipative terms before the corrector.
        v: add(v, mul(fluid.acc[i], dt)),
      })),
    }
    const issue = cloudBoundary(w.cloud, bs, moved, next, w.t + dt)
    if (issue) return issue
    const corrected = cloudField(next, moved, end)
    const start = w.cloud.particles
    for (const [i, b] of next.particles.entries()) {
      b.v = add(start[i].v, mul(add(fluid.acc[i], corrected.acc[i]), dt / 2))
      if (![...b.p, ...b.v].every((x) => Number.isFinite(x) && Math.abs(x) < 1e40))
        return '物质云超出数值范围，已暂停'
    }
    evolved = next
  }
  moved.forEach((b, i) => {
    if (!b.fixed) b.v = add(b.v, mul(add(acc[i], end[i]), dt / 2))
  })
  if (moved.some((b) => ![...b.p, ...b.v].every(Number.isFinite)) || !Number.isFinite(w.t + dt))
    return '超出数值范围，已暂停'
  if (!preview) {
    const stars = moved.filter((b) => b.kind === '恒星')
    for (const b of moved) if (b.surface) evolve(b, stars, dt)
  }
  if (evolved) w.cloud = evolved
  w.bodies = moved
  const previous = w.t
  w.t += dt
  evolveStars(w, previous, preview)
  if (hit.pair) resolveImpact(w, ...hit.pair)
  if (w.cloud?.recipe.formation) formStar(w, w.cloud, preview)
  if (!w.simple) return transfer(w, dt, preview) ?? applyTides(w, dt, preview)
  return undefined
}
export function advance(w: World, duration: number, one = false, preview = false, budget = 2000) {
  const target = w.t + duration
  const climateStep =
    !preview && w.bodies.some((b) => b.weather) ? steps[precision(w)].weather : Infinity
  let count = 0,
    stop: string | undefined
  while (w.t < target && count < budget) {
    const field = forces(w)
    const h = w.hydro ? target - w.t : Math.min(target - w.t, climateStep, stepSize(w, field.fluid))
    if (!(h > 0) || w.t + h === w.t) {
      stop = '当前步长已达数值精度极限'
      break
    }
    stop = step(w, h, preview, field)
    count++
    if (one || stop) break
  }
  return { count, stop }
}
export function predict(input: World, horizon: number, budget = 10000) {
  const w = structuredClone(input),
    frames = [snapshot(w)]
  let reason = ''
  for (let i = 1; i <= 320; i++) {
    const { count, stop } = advance(w, input.t + (horizon * i) / 320 - w.t, false, true, budget)
    budget -= count
    frames.push(snapshot(w))
    if (stop || budget <= 0) {
      reason = stop || '计算预算'
      break
    }
  }
  return { frames, reason }
}
