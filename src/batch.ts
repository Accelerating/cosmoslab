import {
  AU,
  DAY,
  orbitalMu,
  add,
  mul,
  sub,
  zero,
  volume,
  limit,
  type Body,
  type World,
  type Vec,
} from './physics.ts'
import { template } from './scenes.ts'
import { problem } from './save.ts'
import { cloudBoundary } from './matter.ts'
import { composition } from './thermal.ts'

export const presets = ['行星系', '卫星群', '小行星带', '彗星群'] as const
export type Family = (typeof presets)[number]
export type Recipe = {
  family: Family
  host: string
  count: number
  inner: number
  outer: number
  ecc: number
  inclination: number
  reverse: boolean
  seed: number
}
export type Batch = {
  recipe: Recipe
  center: Body
  members: Body[]
  added: Body[]
  error: string
  span: number
  resume: boolean
}
export const distanceUnit = (family: Family) => (family === '卫星群' ? 1000 : AU)
export function preset(w: World, family: Family, selected = ''): Recipe {
  const moon = family === '卫星群'
  const biggest = [...w.bodies].sort((a, b) => b.m - a.m)
  const anchor =
    biggest.find((b) => b.id === selected) ??
    (moon ? biggest.find((b) => b.kind === '行星') : undefined) ??
    biggest[0]
  const [count, inner, outer, ecc, inclination] = [
    [6, 0.45, 4, 0.04, 4],
    [5, 95000, 720000, 0.02, 6],
    [36, 2.18, 3.25, 0.055, 8],
    [16, 1.2, 4.6, 0.76, 32],
  ][presets.indexOf(family)]
  return {
    family,
    host: anchor?.id ?? '',
    count,
    inner,
    outer,
    ecc,
    inclination,
    seed: 42,
    reverse: false,
  }
}

// Uniform mean anomaly. Solve Kepler's equation before applying the
// argument of periapsis, inclination and ascending node in that order.
export function ellipse(
  mu: number,
  a: number,
  e: number,
  mean: number,
  peri: number,
  tilt: number,
  node: number,
  reverse: boolean,
) {
  let E = mean
  for (let j = 0; j < 14; j++) E -= (E - e * Math.sin(E) - mean) / (1 - e * Math.cos(E))
  const q = Math.sqrt(1 - e * e),
    d = (Math.sqrt(mu / a) / (1 - e * Math.cos(E))) * (reverse ? -1 : 1)
  function orient(x: number, y: number): Vec {
    const u = x * Math.cos(peri) - y * Math.sin(peri),
      v = x * Math.sin(peri) + y * Math.cos(peri)
    return [
      u * Math.cos(node) - v * Math.cos(tilt) * Math.sin(node),
      u * Math.sin(node) + v * Math.cos(tilt) * Math.cos(node),
      v * Math.sin(tilt),
    ]
  }
  return {
    p: orient(a * (Math.cos(E) - e), a * q * Math.sin(E)),
    v: orient(-d * Math.sin(E), d * q * Math.cos(E)),
  }
}
function member(family: Family, i: number, random: () => number) {
  const planet = family === '行星系',
    moon = family === '卫星群',
    comet = family === '彗星群'
  const b = template(
    planet ? '行星' : moon ? '卫星' : comet ? '彗星' : '小行星',
    planet ? [4, 3, 2, 8, 5, 6, 7, 1][i % 8] : 0,
  )
  const gas = planet && b.seed >= 5
  b.r = planet
    ? (gas ? 2.5e7 : 3.2e6) * (1 + random())
    : moon
      ? 1.5e5 * (1 + 3 * random())
      : (comet ? 1800 : 6000) * (1 + 3 * random())
  const density =
    (gas ? 1200 : planet ? 5100 : moon ? 2800 : comet ? 570 : 2450) * (0.85 + 0.3 * random())
  b.m = density * volume(b.r)
  b.name =
    ['行星', '卫星', '岩块', '冰彗'][presets.indexOf(family)] + ' ' + String(i + 1).padStart(2, '0')
  b.spin = DAY * (0.2 + random() * 1.8)
  if (moon) b.surface = { ...b.surface!, mix: composition(0.14, 0.2), temperature: 140 }
  return b
}
export function generate(w: World, recipe: Recipe, resume = false): Batch {
  const { family, host, count, inner, outer, ecc, inclination, seed, reverse } = recipe
  const center = w.bodies.find((b) => b.id === host) ?? {
    ...template(family === '卫星群' ? '行星' : '恒星', family === '卫星群' ? 3 : 0),
    name: family === '卫星群' ? '母星' : '中央恒星',
  }
  const members: Body[] = [],
    added: Body[] = []
  const batch: Batch = { recipe, center, members, added, error: '', span: 0, resume }
  function fail(error: string) {
    return { ...batch, error, added: [], members: [] }
  }
  if (w.hydro) return fail('流体实验仅支持预设初值')
  if (host && host !== center.id) return fail('请选择在场的中心天体')
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 64 ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 999999
  )
    return fail('数量须为 1–64 的整数，种子须为 0–999999 的整数')
  if (!(inner > 0 && outer >= inner && Number.isFinite(outer) && outer * distanceUnit(family) < 1e25))
    return fail('请检查半长轴范围，外侧应不小于内侧')
  if (!(ecc >= 0 && ecc <= 0.9 && inclination >= 0 && inclination <= 90))
    return fail('请检查偏心率和倾角')
  if (!host) added.push(center)
  let state = seed
  const random = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296
  const start = random() * 2 * Math.PI
  for (let i = 0; i < count; i++) {
    const b = member(family, i, random)
    const a = inner * (outer / inner) ** ((i + 0.5) / count) * distanceUnit(family)
    if (a * (1 - ecc) <= limit(b, center))
      return fail('近心点进入中心天体或远场边界，请增大内侧半长轴或降低偏心率')
    const initial = ellipse(
      orbitalMu(b, center),
      a,
      ecc,
      (start + i * 2.39996323) % (2 * Math.PI),
      random() * Math.PI * 2,
      (inclination * random() * Math.PI) / 180,
      random() * Math.PI * 2,
      reverse,
    )
    b.p = add(center.p, initial.p)
    b.v = add(center.v, initial.v)
    members.push(b)
    added.push(b)
    batch.span = Math.max(batch.span, a * (1 + ecc))
  }
  // For a new isolated system place the barycentre at rest at the origin.
  // A user-selected host keeps its existing position and velocity.
  if (!host) {
    const mass = added.reduce((m, b) => m + b.m, 0)
    for (const key of ['p', 'v'] as const) {
      const bary = added.reduce((sum, b) => add(sum, mul(b[key], b.m / mass)), zero())
      for (const b of added) b[key] = sub(b[key], bary)
    }
  }
  const checked = [...w.bodies]
  for (const b of added) {
    const err = problem(b, checked, w.t) || (w.cloud && cloudBoundary(w.cloud, [b]))
    if (err) return fail(b.name + ' · ' + err)
    checked.push(b)
  }
  return batch
}
