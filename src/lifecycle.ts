import type { Body, World } from './physics.ts'
import { starAt, lifetime, tint, type Star } from './stellar.ts'
import { DAY, SUN, schwarz, add, sub, norm, cross, mul, unit, zero, type Vec } from './vectors.ts'
import { depositHeat } from './climate.ts'

export const YEAR = 365 * DAY
export type Life = { initial: number; born: number }
export type Ejection = { mass: number; momentum: Vec; angular: Vec }
export const trackAt = (track: Life, t: number) =>
  starAt(track.initial, Math.max(0, (t - track.born) / YEAR))
export const lifeSpeed = (mass: number) => (lifetime(mass) * YEAR) / 60
export const isNeutron = (b: Body) => !!b.life && b.kind === '恒星' && b.r === 12000
export const compact = (b: Body) => b.kind === '黑洞' || isNeutron(b)
export const guardRadius = (b: Body) => (compact(b) ? 100 * schwarz(b.m) : b.r)
export const yearLabel = (age: number) =>
  age > 0 && age < 1
    ? Number((age * 365).toPrecision(4)) + ' 天'
    : Number((age >= 1e8 ? age / 1e8 : age >= 1e4 ? age / 1e4 : age).toPrecision(5)) +
      (age >= 1e8 ? ' 亿年' : age >= 1e4 ? ' 万年' : ' 年')

function fields(star: Star): Partial<Body> {
  const hole = star.stage === '黑洞'
  return {
    kind: hole ? '黑洞' : '恒星',
    m: star.mass * SUN,
    r: star.radius,
    stellarK: hole ? undefined : star.temp,
    glow: !hole,
    color: hole ? '#fa9544' : tint(star.temp),
  }
}
export function stellarBody(b: Body, initial: number, age: number, t: number): Body {
  const life = { initial, born: t - age * YEAR }
  const star = trackAt(life, t)
  return {
    ...b,
    life,
    ...fields(star),
    spin: star.stage === '中子星' ? 0.1 : star.stage === '白矮星' ? DAY : 25 * DAY,
  }
}
export function lifeError(b: Body, t: number) {
  const life = b.life
  if (life === undefined) return ''
  if (
    !life ||
    !Number.isFinite(life.initial) ||
    life.initial < 0.8 ||
    life.initial > 35 ||
    !Number.isFinite(life.born) ||
    life.born > t ||
    b.proto ||
    b.disk ||
    b.shed
  )
    return '恒星演化初始条件无效'
  const expected = fields(trackAt(life, t))
  const match = (x: number | undefined, y: number | undefined) =>
    x === y || !!(x && y && Math.abs(x - y) <= 1e-9 * y)
  if (
    b.kind !== expected.kind ||
    !match(b.m, expected.m) ||
    !match(b.r, expected.r) ||
    !match(b.stellarK, expected.stellarK)
  )
    return '质量、半径或温度与恒星演化阶段不符'
  return ''
}
// End a step on the next stage boundary. The impulse then leaves positions
// and velocities continuous and subsequent forces use the remnant mass.
export function stellarStep(w: World) {
  let cap = Infinity
  for (const { life } of w.bodies) {
    if (!life) continue
    const star = trackAt(life, w.t)
    if (star.remnant) continue
    const f = star.ratio < 1 ? 1 : star.ratio < 1.08 ? 1.08 : 1.1
    const remaining = life.born + f * star.life * YEAR - w.t
    if (remaining > 0) cap = Math.min(cap, remaining)
  }
  return cap
}
// Growing photospheres can hit a companion even with no relative drift.
export function growth(b: Body, t: number) {
  if (!b.life || b.kind !== '恒星') return 0
  const star = trackAt(b.life, t)
  return star.remnant ? 0 : Math.max(0, star.radius - b.r)
}
const spin = (b: Body) =>
  b.kind === '黑洞' ? zero() : mul(unit(b.axis), (0.8 * Math.PI * b.m * b.r ** 2) / b.spin)

function eject(old: Body, b: Body): Ejection {
  const mass = old.m - b.m,
    momentum = mul(b.v, mass)
  return { mass, momentum, angular: add(cross(b.p, momentum), sub(spin(old), spin(b))) }
}
// Isotropic, instantaneous bolometric pulse. This is an illustrative
// incident energy budget, with the usual thermal skin cap, not shock dynamics.
function illuminate(star: Body, bodies: Body[]) {
  const heated: { id: string; name: string; heat: number }[] = []
  for (const b of bodies) {
    if (!b.surface) continue
    const intercepted = 0.25 * (b.r / Math.max(b.r, norm(sub(b.p, star.p)))) ** 2
    const heat = depositHeat(b, 1e42 * intercepted * (1 - b.surface.albedo))
    if (heat > 0) heated.push({ id: b.id, name: b.name, heat })
  }
  return heated
}
export function evolveStars(w: World, previous: number, preview: boolean) {
  for (const b of w.bodies) {
    if (!b.life) continue
    const before = trackAt(b.life, previous),
      star = trackAt(b.life, w.t)
    if (before.stage === '黑洞') continue
    const old = { ...b }
    Object.assign(b, fields(star), { glow: star.stage === '黑洞' ? false : b.glow })
    if (b.kind === '黑洞') delete b.stellarK
    const final = star.remnant && !before.remnant
    if (old.r !== b.r) b.spin = old.spin * (b.r / old.r) ** 2
    if (final) b.spin = Math.max(star.stage === '中子星' ? 0.01 : 100, b.spin)
    if (preview || star.stage === before.stage) continue
    const explosion = final && star.initial >= 8
    const ejection = final ? eject(old, b) : undefined
    const detail = ['星龄 ' + yearLabel(star.age), before.stage + ' → ' + star.stage]
    if (ejection)
      detail.push('抛出 ' + Number((ejection.mass / SUN).toPrecision(5)) + ' M☉，已计入守恒账目')
    const subjects = [{ id: b.id, name: b.name }]
    if (explosion) {
      for (const { id, name, heat } of illuminate(b, w.bodies)) {
        subjects.push({ id, name })
        detail.push(name + '表层吸收 ' + heat.toExponential(4) + ' J')
      }
    }
    w.events.push({
      t: w.t,
      text:
        b.name + (explosion ? ' 超新星爆发，形成' : final ? ' 抛射外层，形成' : ' 进入') + star.stage,
      stage: star.stage,
      subjects,
      detail,
      ...(ejection ? { ejection } : {}),
    })
  }
}
