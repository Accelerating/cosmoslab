import type { Body } from './physics.ts'
import { DAY, G, unit, dot, sub } from './vectors.ts'
import { layer, MELT, FUSION, VAPORIZATION, SIGMA, irradiance, climateError } from './thermal.ts'

// Equal-area columns ordered south to north. Heat is relative to ice at 0 K
// in J/m². Local water totals never move between columns. Vapor and suspended
// condensate are part of that total, not additional mass.
export const belts = 16
type Column = { heat: number; vapor: number; cloud: number; evap: number; rain: number }
export type Weather = { columns: Column[]; mixing: number; hours: number }
type Skin = ReturnType<typeof layer>
const clip = (x: number) => Math.min(1, Math.max(0, x))
const average = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length
const y = (j: number) => (2 * (j + 0.5)) / belts - 1
export const latitude = (j: number) => (Math.asin(y(j)) * 180) / Math.PI

export function weatherIssue(b: Body) {
  const s = b.surface
  if (!s || s.mix.hydrogen || s.mix.helium || s.mix.water > 0.02 || s.mix.rock < 0.05)
    return '纬带气候需要岩石至少占 5%、水不超过 2%，且不含氢和氦'
  if (!(s.pressure >= 1000)) return '纬带气候需要至少 1 kPa 的外压'
  const g = (G * b.m) / b.r ** 2
  if (!(g >= 0.1 && g <= 100 && layer(b).water <= 1e8))
    return '纬带气候需要重力在 0.1–100 m/s²，水柱不超过 10⁸ kg/m²'
  return climateError(b)
}

// Daily mean cosine of solar zenith, including polar day/night. Normalize
// the midpoint quadrature to exactly intercept πR² of each beam.
export function insolation(b: Body, stars: Body[]) {
  const result = Array<number>(belts).fill(0)
  for (const star of stars) {
    if (star.kind !== '恒星') continue
    const sin = Math.max(-1, Math.min(1, dot(unit(b.axis), unit(sub(star.p, b.p)))))
    const flux = irradiance(b, [star])
    const weights = result.map((_, j) => {
      const a = y(j) * sin,
        c = Math.sqrt((1 - y(j) ** 2) * (1 - sin ** 2))
      if (a >= c) return a
      if (a <= -c) return 0
      const h = Math.acos(-a / c)
      return (a * h + c * Math.sin(h)) / Math.PI
    })
    const k = flux / (4 * average(weights))
    weights.forEach((v, j) => (result[j] += k * v))
  }
  return result
}

// Low-pressure rock interval shared with the V0.8 surface approximation.
// A nominal 2,000 kg/m² active rock layer melts across this interval.
const solid = 1360,
  liquid = 1950,
  latentRock = 8e8
const magma = (t: number) => clip((t - solid) / (liquid - solid))
function energy(l: Skin, t: number, v: number, thaw: number) {
  return l.capacity * t + FUSION * (v + (l.water - v) * thaw) + VAPORIZATION * v + latentRock * magma(t)
}
function vaporFloor(l: Skin, h: number) {
  return Math.min(l.water, Math.max(0, (h - l.capacity * l.boiling - l.water * FUSION) / VAPORIZATION))
}
function temperature(l: Skin, h: number, v: number) {
  const cold = h - v * (VAPORIZATION + FUSION)
  if (cold <= l.capacity * MELT) return Math.max(0, cold / l.capacity)
  const sensible = h - v * VAPORIZATION - l.water * FUSION
  if (sensible <= l.capacity * MELT) return MELT
  if (sensible <= l.capacity * l.boiling || v < l.water)
    return Math.min(l.boiling, sensible / l.capacity)
  if (sensible <= l.capacity * solid) return sensible / l.capacity
  if (sensible >= l.capacity * liquid + latentRock) return (sensible - latentRock) / l.capacity
  return solid + (sensible - l.capacity * solid) / (l.capacity + latentRock / (liquid - solid))
}
// Scale equilibrium vapor pressure to an effective atmospheric column.
// The vertical profile factor, cloud-base offset and rates are tunable proxies.
function saturation(l: Skin, t: number, g: number) {
  const latent = t < MELT ? VAPORIZATION + FUSION : VAPORIZATION
  return Math.min(
    l.water,
    ((0.2 * 611.657) / g) * Math.exp((latent / 461.5) * (1 / 273.16 - 1 / Math.max(1, t))),
  )
}
export function makeWeather(
  b: Body,
  settings?: Weather,
  initial?: (latitude: number) => number,
): Weather {
  const l = layer(b),
    s = b.surface!,
    g = (G * b.m) / b.r ** 2
  const columns = Array.from({ length: belts }, (_, j) => {
    const t = initial ? initial(latitude(j)) : s.temperature
    const v =
      t > l.boiling ? l.water : t === l.boiling ? l.water * s.progress : 0.67 * saturation(l, t, g)
    const thaw = t === MELT ? s.progress : t > MELT ? 1 : 0
    const cloud = Math.min((l.water - v) * 0.01, v * 0.026)
    return { heat: energy(l, t, v, thaw), vapor: v, cloud, evap: 0, rain: 0 }
  })
  return { columns, mixing: settings?.mixing ?? 3.2, hours: settings?.hours ?? 8 }
}

function state(l: Skin, c: Column) {
  const t = temperature(l, c.heat, c.vapor)
  const condensed = Math.max(0, l.water - c.vapor)
  const thaw = condensed
    ? clip((c.heat - l.capacity * MELT - c.vapor * (FUSION + VAPORIZATION)) / (condensed * FUSION))
    : 0
  const ground = Math.max(0, condensed - c.cloud)
  const ice = ground * (1 - thaw),
    ocean = ground * thaw
  return { ...c, t, ice, ocean, magma: magma(t), cover: 1 - Math.exp(-c.cloud / 0.85), thaw }
}
function radiation(b: Body, c: ReturnType<typeof state>, sun: number) {
  const s = b.surface!
  const albedo = 1 - (1 - s.albedo) * (1 - 0.45 * clip(c.ice / 50)) * (1 - 0.22 * c.cover)
  const emissivity = (1 - s.greenhouse) * (1 - 0.12 * c.cover) * (1 - (0.15 * c.vapor) / (c.vapor + 70))
  const absorbed = sun * (1 - albedo),
    emission = emissivity * SIGMA * c.t ** 4
  return { albedo, emissivity, absorbed, emission, net: absorbed - emission }
}

export function weatherReport(b: Body, stars: Body[] = []) {
  const l = layer(b),
    sun = insolation(b, stars)
  const bands = b.weather!.columns.map((c, j) => {
    const a = state(l, c)
    return { ...a, ...radiation(b, a, sun[j]), sun: sun[j], latitude: latitude(j) }
  })
  const mean = (key: keyof (typeof bands)[number]) => average(bands.map((c) => c[key]))
  const absorbed = mean('absorbed'),
    emission = mean('emission'),
    flux = 4 * average(sun)
  const emissivity = mean('emissivity')
  const liquid = mean('ocean') + average(bands.map((c) => c.cloud * c.thaw))
  return {
    l,
    bands,
    temperature: mean('t'),
    ice: l.water ? clip((l.water - liquid - mean('vapor')) / l.water) : 0,
    liquid: l.water ? liquid / l.water : 0,
    vapor: l.water ? mean('vapor') / l.water : 0,
    ocean: mean('ocean'),
    groundIce: mean('ice'),
    steam: mean('vapor'),
    cloud: mean('cloud'),
    rain: mean('rain'),
    evap: mean('evap'),
    magma: mean('magma'),
    cover: mean('cover'),
    flux,
    absorbed,
    emission,
    net: absorbed - emission,
    emissivity,
    albedo: flux ? 1 - (4 * absorbed) / flux : mean('albedo'),
    equilibrium: (absorbed / (SIGMA * emissivity)) ** 0.25,
  }
}
export function meanEnergy(b: Body) {
  return average(b.weather!.columns.map((c) => c.heat))
}

function commit(b: Body, l: Skin, columns: Column[]) {
  b.weather = { ...b.weather!, columns }
  b.surface = {
    ...b.surface!,
    temperature: average(columns.map((c) => temperature(l, c.heat, c.vapor))),
    progress: 0,
  }
}
export function heatWeather(b: Body, amount: number) {
  const l = layer(b)
  commit(
    b,
    l,
    b.weather!.columns.map((c) => {
      const heat = c.heat + amount
      const vapor = Math.max(c.vapor, vaporFloor(l, heat))
      return { ...c, heat, vapor, cloud: Math.min(c.cloud, l.water - vapor) }
    }),
  )
}

// Backward Euler for outgoing radiation. Phase changes exchange sensible
// and latent heat inside the same energy budget, even on a boiling plateau.
function solve(l: Skin, c: Column, source: number, emissivity: number, dt: number) {
  const target = Math.max(0, c.heat + dt * source)
  let lo = 0,
    hi = target
  for (let k = 0; k < 45; k++) {
    const h = (lo + hi) / 2
    const t = temperature(l, h, Math.max(c.vapor, vaporFloor(l, h)))
    if (h + dt * emissivity * SIGMA * t ** 4 < target) lo = h
    else hi = h
  }
  return (lo + hi) / 2
}
export function advanceWeather(b: Body, stars: Body[], dt: number) {
  const l = layer(b),
    w = b.weather!,
    g = (G * b.m) / b.r ** 2
  const sun = insolation(b, stars),
    days = dt / DAY
  // Relax toward the area mean. Every column has the same heat capacity.
  const exchange = (-Math.expm1((-w.mixing * dt) / l.capacity) * l.capacity) / dt
  const columns = w.columns.map((c, j) => {
    const a = state(l, c)
    const { absorbed, emissivity } = radiation(b, a, sun[j])
    const heat = solve(l, c, absorbed + exchange * (b.surface!.temperature - a.t), emissivity, dt)
    const floor = vaporFloor(l, heat)
    const t = temperature(l, heat, Math.max(c.vapor, floor))
    const supply = Math.max(0, l.water - c.cloud - c.vapor)
    const humid = saturation(l, t, g)
    const vaporIn = Math.min(supply, Math.max(0, humid - c.vapor) * -Math.expm1(-days / 4))
    const uplift = clip(1 - (t - 340) / Math.max(1, l.boiling - 340))
    const base = humid + (saturation(l, t - 9, g) - humid) * uplift
    const condensed = Math.max(0, c.vapor + vaporIn - base) * -Math.expm1(-days)
    const vapor = Math.max(
      floor,
      Math.min(heat / (FUSION + VAPORIZATION), l.water, c.vapor + vaporIn - condensed),
    )
    const evap = Math.max(vaporIn, vapor - c.vapor)
    const suspended = Math.max(0, Math.min(l.water - vapor, c.cloud + c.vapor + evap - vapor))
    const fallout = suspended * -Math.expm1((-24 * days) / w.hours)
    return { heat, vapor, cloud: suspended - fallout, evap: evap / days, rain: fallout / days }
  })
  commit(b, l, columns)
}
export function weatherError(b: Body) {
  const w = b.weather
  if (w === undefined) return ''
  const ok = (v: number, max: number) => Number.isFinite(v) && v >= 0 && v <= max
  if (
    !w ||
    !Array.isArray(w.columns) ||
    w.columns.length !== belts ||
    !ok(w.mixing, 12) ||
    !ok(w.hours, 72) ||
    w.hours < 1
  )
    return '纬带气候参数无效'
  const issue = weatherIssue(b)
  if (issue) return issue + '，可在物质与环境中关闭纬带气候'
  const l = layer(b)
  for (const c of w.columns) {
    if (
      !c ||
      !ok(c.heat, energy(l, 1e6, l.water, 1)) ||
      !ok(c.vapor, l.water) ||
      !ok(c.cloud, l.water - c.vapor) ||
      !ok(c.rain, 1e15) ||
      !ok(c.evap, 1e15) ||
      c.vapor + 1e-8 < vaporFloor(l, c.heat) ||
      c.heat + 1e-5 < c.vapor * (FUSION + VAPORIZATION)
    )
      return '纬带热量或水量无效'
  }
  return b.surface!.progress || Math.abs(weatherReport(b).temperature - b.surface!.temperature) > 1e-5
    ? '纬带与表层温度不符'
    : ''
}
