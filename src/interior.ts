import type { Body } from './physics.ts'
import { G, volume } from './vectors.ts'
import { climateError } from './climate.ts'

// Mass fractions come from the bulk mixture. The additional parameters are
// dimensionless density ratios, the share of rock in the crust and three K values.
export type Interior = {
  crust: number
  coreDensity: number
  crustDensity: number
  centerK: number
  mantleK: number
  crustK: number
}
export const temperatures = {
  冷却: { centerK: 1200, mantleK: 900, crustK: 500 },
  类地: { centerK: 5500, mantleK: 4150, crustK: 1100 },
  岩浆海: { centerK: 8000, mantleK: 6000, crustK: 2800 },
}
export const standardInterior: Interior = {
  crust: 0.015,
  coreDensity: 2.5,
  crustDensity: 0.65,
  ...temperatures.类地,
}
export function layerIssue(b: Body) {
  const m = b.surface?.mix
  if (!m || m.hydrogen || m.helium || m.water > 0.02 || m.iron < 0.01 || m.iron > 0.9)
    return '岩质分层要求铁占 1–90%，水不超过 2%，不含氢、氦'
  const density = b.m / volume(b.r)
  if (
    !(
      density > 0 &&
      Number.isFinite(density * 4) &&
      b.r > 0 &&
      b.m > 0 &&
      Number.isFinite(((G * b.m) / b.r) * density * 10)
    )
  )
    return '质量或半径超出分层计算范围'
  return climateError(b)
}
export function interiorError(b: Body) {
  const i = b.interior
  if (i === undefined) return ''
  const within = (x: number, min: number, max: number) => Number.isFinite(x) && x >= min && x <= max
  if (
    !i ||
    !within(i.crust, 0.005, 0.35) ||
    !within(i.coreDensity, 1, 4) ||
    !within(i.crustDensity, 0.4, 1) ||
    ![i.centerK, i.mantleK, i.crustK].every((t) => within(t, 0, 12000))
  )
    return '内部结构参数无效'
  const issue = layerIssue(b)
  return issue && issue + '，可在内部结构中取消分层'
}

export type Shell = {
  name: string
  lo: number // radii in units of body radius
  hi: number
  fraction: number
  enclosed: number // fraction of total mass inside lo
  density: number
  innerK: number
  outerK: number
  outerPa: number
}
function shells(b: Body, i: Interior) {
  const s = b.surface!
  const core = s.mix.iron,
    mantle = s.mix.rock * (1 - i.crust)
  const fractions = [core, mantle, 1 - core - mantle]
  const ratios = [i.coreDensity, 1, i.crustDensity]
  const temperatures = [i.centerK, i.mantleK, i.crustK, s.temperature]
  const sum = fractions.reduce((v, f, j) => v + f / ratios[j], 0)
  let enclosed = 0,
    v = 0
  return fractions.map((fraction, j) => {
    const lo = Math.cbrt(v)
    v += fraction / ratios[j] / sum
    const layer: Shell = {
      name: ['内核', '地幔', '外壳'][j],
      lo,
      hi: j === 2 ? 1 : Math.cbrt(v),
      fraction,
      enclosed,
      density: (b.m / volume(b.r)) * sum * ratios[j],
      innerK: temperatures[j],
      outerK: temperatures[j + 1],
      outerPa: 0,
    }
    enclosed += fraction
    return layer
  })
}
export function inertia(b: Body) {
  const uniform = 0.4 * b.m * b.r ** 2
  if (!b.interior) return uniform
  return (
    uniform *
    shells(b, b.interior).reduce(
      (sum, { fraction, lo, hi }) => sum + (fraction * (hi ** 5 - lo ** 5)) / (hi ** 3 - lo ** 3),
      0,
    )
  )
}

// M(<x)/M = a + c x³. Integrate dP/dx = -G M ρ (a/x² + c x) / R
// from the outside in. In the innermost shell a vanishes identically.
function coefficients(l: Shell) {
  const c = l.fraction / (l.hi ** 3 - l.lo ** 3)
  return { c, a: l.enclosed - c * l.lo ** 3 }
}
function pressure(b: Body, l: Shell, x: number) {
  const { a, c } = coefficients(l)
  return (
    l.outerPa +
    ((G * b.m) / b.r) * l.density * (l.hi - x) * ((x ? a / (x * l.hi) : 0) + (c * (l.hi + x)) / 2)
  )
}
// Illustrative pressure-dependent interval, anchored at high pressure to
// Stixrude (2014). Interpolation and low-pressure endpoints are game choices.
function melting(iron: boolean, pa: number, temperature: number) {
  const t = pa / 1e9 / (iron ? 340 : 140)
  const curve = (low: number, high: number) => Math.sqrt(low ** 2 + (high ** 2 - low ** 2) * t)
  const solidus = iron ? curve(1600, 5820) : curve(1360, 4100)
  const liquidus = iron ? curve(1811, 6500) : curve(1950, 5400)
  return {
    solidus,
    liquidus,
    melt: Math.min(1, Math.max(0, (temperature - solidus) / (liquidus - solidus))),
  }
}
export function profile(b: Body, i: Interior) {
  const layers = shells(b, i)
  let centerPa = b.surface!.pressure
  for (let j = 2; j >= 0; j--) {
    const l = layers[j]
    l.outerPa = centerPa
    centerPa = pressure(b, l, l.lo)
  }
  function probe(radius: number) {
    const x = Math.max(0, Math.min(1, radius))
    const j = x < layers[0].hi ? 0 : x < layers[1].hi ? 1 : 2
    const l = layers[j],
      { a, c } = coefficients(l)
    const f = (x - l.lo) / (l.hi - l.lo)
    const temperature = l.innerK + (l.outerK - l.innerK) * (j === 0 ? f * f : f)
    const pa = pressure(b, l, x)
    const mass = b.m * (a + c * x ** 3)
    return {
      layer: l,
      index: j,
      temperature,
      pa,
      mass,
      gravity: x ? (G * mass) / (x * b.r) ** 2 : 0,
      ...melting(j === 0, pa, temperature),
    }
  }
  // Equal-volume midpoint quadrature within each constant-density shell.
  const melts = layers.map((l) => {
    let sum = 0
    for (let n = 0; n < 128; n++)
      sum += probe(Math.cbrt(l.lo ** 3 + ((l.hi ** 3 - l.lo ** 3) * (n + 0.5)) / 128)).melt
    return sum / 128
  })
  // The surface climate tracks the phase of water separately.
  const water = b.surface!.mix.water
  const melt =
    layers.reduce((sum, l, j) => sum + (l.fraction - (j === 2 ? water : 0)) * melts[j], 0) / (1 - water)
  return {
    layers,
    centerPa,
    probe,
    melts,
    melt,
    extrapolated: centerPa > 340e9 || layers[0].outerPa > 140e9,
  }
}
export type Profile = ReturnType<typeof profile>
