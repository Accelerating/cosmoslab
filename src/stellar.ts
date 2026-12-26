import { G, SUN, schwarz } from './vectors.ts'
export const solarRadius = 696340000
export type Mode = '恒星演化' | '黑洞观测'
export type Study = {
  masses: [number, number]
  progress: number
  mass: number
  inclination: number
  feed: number
  lens: boolean
  disk: boolean
  doppler: boolean
  zoom: number
}
export const defaultStudy: Study = {
  masses: [1, 12],
  progress: 0.23,
  mass: 10,
  inclination: 76,
  feed: 0.18,
  lens: true,
  disk: true,
  doppler: true,
  zoom: 1,
}
const within = (v: number, a: number, b: number) => Number.isFinite(v) && v >= a && v <= b
export function validStudy(s: Study) {
  return (
    s &&
    Array.isArray(s.masses) &&
    s.masses.length === 2 &&
    s.masses.every((m) => within(m, 0.8, 35)) &&
    within(s.progress, 0, 1) &&
    within(s.mass, 0.01, 1e11) &&
    within(s.inclination, 0, 89) &&
    within(s.feed, 0, 1) &&
    within(s.zoom, 0.6, 2.4) &&
    [s.lens, s.disk, s.doppler].every((v) => typeof v === 'boolean')
  )
}
// Illustrative isolated, non-rotating tracks. Ages are in years, mass and
// luminosity in solar units. The upper branch flattens for massive stars.
export const lifetime = (m: number) => 1e10 / (Math.min(m, 10) ** 2.5 * Math.max(1, m / 10) ** 1.35)
export const fate = (m: number) => (m < 8 ? '白矮星' : m < 25 ? '中子星' : '黑洞')
export const endMass = (m: number) =>
  m < 8 ? 0.46 + 0.095 * m : m < 25 ? 1.4 + 0.02 * (m - 8) : 0.32 * m
export const stages = [0, 0.5, 1, 1.08, 1.1, 1.117, 1.24]
const ramp = (v: number) => {
  const t = Math.min(1, Math.max(0, v))
  return t * t * (3 - 2 * t)
}
const logMix = (a: number, b: number, f: number) => a * (b / a) ** f
// Equal screen time per interval keeps rapid transitions inspectable on a
// shared clock, even when the two lifetimes differ by thousands of times.
export function milestones(masses: number[]) {
  return [...new Set(masses.flatMap((m) => stages.map((f) => lifetime(m) * f)))].sort((a, b) => a - b)
}
export function ageAt(masses: number[], progress: number) {
  const knots = milestones(masses),
    x = progress * (knots.length - 1),
    i = Math.min(knots.length - 2, Math.floor(x))
  return knots[i] + (x - i) * (knots[i + 1] - knots[i])
}
export function progressAt(masses: number[], age: number) {
  const knots = milestones(masses),
    i = knots.findIndex((a) => a >= age)
  if (i <= 0) return i === 0 ? 0 : 1
  return (i - 1 + (age - knots[i - 1]) / (knots[i] - knots[i - 1])) / (knots.length - 1)
}
export function starAt(initial: number, age: number) {
  const life = lifetime(initial),
    raw = age / life,
    f = [1, 1.08, 1.1].find((x) => Math.abs(x - raw) <= 3 * Number.EPSILON) ?? raw,
    remnant = f >= 1.1
  const massive = initial >= 8,
    ending = fate(initial)
  const giant = ramp((f - 1) / 0.08)
  const stage = remnant
    ? ending
    : f >= 1.08
      ? massive
        ? '核心坍缩'
        : '外层抛射'
      : f >= 1
        ? massive
          ? '红超巨星'
          : '红巨星'
        : '主序星'
  const mass = remnant ? endMass(initial) : initial
  const mainL = ((initial * 1e10) / life) * (0.7 + 0.65 * Math.min(1, f))
  const mainR = initial ** 0.73 * (0.88 + 0.26 * Math.min(1, f))
  let lum = logMix(mainL, Math.max(mainL * 4, 1600 * initial ** 1.45), giant)
  let temp = logMix(5772 * (mainL / mainR ** 2) ** 0.25, massive ? 3450 : 3780, giant)
  let radius = solarRadius * Math.sqrt(lum) * (5772 / temp) ** 2
  const since = Math.max(0, age - 1.1 * life)
  if (remnant) {
    radius =
      ending === '黑洞'
        ? schwarz(mass * SUN)
        : ending === '中子星'
          ? 12000
          : solarRadius * 0.012 * (0.6 / mass) ** (1 / 3)
    temp =
      ending === '黑洞'
        ? 0
        : ending === '中子星'
          ? 1.2e6 / (1 + since / 1e5) ** 0.3
          : 70000 / (1 + since / 2e6) ** 0.29
    lum = (radius / solarRadius) ** 2 * (temp / 5772) ** 4
  }
  const burst = remnant ? Math.min(1, since / (life * 0.09)) : 0
  return { stage, life, age, initial, mass, radius, temp, lum, giant, remnant, ending, burst, ratio: f }
}
export type Star = ReturnType<typeof starAt>
export function tint(k: number) {
  return k < 4000
    ? '#ff6534'
    : k < 5100
      ? '#ff9744'
      : k < 6350
        ? '#ffca70'
        : k < 8300
          ? '#fff3df'
          : k < 13000
            ? '#b5daff'
            : '#7cbaff'
}
export const critical = 1.5 * Math.sqrt(3)
export function diskStats(mass: number, feed: number) {
  const rs = schwarz(mass * SUN)
  const efficiency = 1 - Math.sqrt(8 / 9)
  const luminosity = feed * mass * 1.26e31
  const rate = luminosity / (efficiency * 299792458 ** 2)
  const period = 2 * Math.PI * Math.sqrt((3 * rs) ** 3 / (G * mass * SUN))
  return { rs, shadow: critical * rs, inner: 3 * rs, rate, luminosity, period }
}
