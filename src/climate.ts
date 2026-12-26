import type { Body } from './physics.ts'
import { luminosity, layer, MELT, SIGMA, irradiance, enthalpy, decode, keys } from './thermal.ts'
import { weatherReport, advanceWeather, heatWeather, meanEnergy } from './weather.ts'
export * from './thermal.ts'
const clamp = (n: number) => Math.max(0, Math.min(1, n))
export function phases(b: Body, l = layer(b)) {
  if (b.weather) {
    const { ice, liquid, vapor } = weatherReport(b)
    return { ice, liquid, vapor }
  }
  const { temperature: t, progress } = b.surface!
  if (!l.water) return { ice: 0, liquid: 0, vapor: 0 }
  const vapor =
    t > l.boiling
      ? 1
      : t === l.boiling
        ? l.humidity + (1 - l.humidity) * progress
        : l.thin
          ? 0
          : l.humidity * clamp((t - MELT) / (l.boiling - MELT))
  const ice = l.thin ? 1 - vapor : t < MELT ? 1 : t === MELT ? 1 - progress : 0
  return { ice, liquid: Math.max(0, 1 - ice - vapor), vapor }
}
export function climate(b: Body, stars: Body[]) {
  if (b.weather) return weatherReport(b, stars)
  const s = b.surface!,
    l = layer(b),
    fractions = phases(b, l)
  const flux = irradiance(b, stars)
  const icy = fractions.ice * clamp(l.water / 50)
  const albedo = s.albedo + (1 - s.albedo) * 0.45 * icy
  const absorbed = (flux * (1 - albedo)) / 4
  const emissivity = s.pressure > 0 ? 1 - s.greenhouse : 1
  const emission = emissivity * SIGMA * s.temperature ** 4
  const equilibrium = (absorbed / (emissivity * SIGMA)) ** 0.25
  return {
    l,
    ...fractions,
    flux,
    albedo,
    absorbed,
    emission,
    equilibrium,
    emissivity,
    net: absorbed - emission,
  }
}
export function appearance(b: Body) {
  const s = b.surface!,
    l = layer(b)
  const weather = b.weather ? weatherReport(b) : undefined
  const { ice, liquid, vapor } = weather ?? phases(b, l)
  const condensed = l.water * (ice + liquid)
  const ocean = clamp(Math.log1p(condensed) / 20.8)
  const atmosphere = clamp(Math.log1p(s.pressure / 500) / 5.31)
  const clouds = atmosphere * clamp(Math.sqrt((vapor * l.water) / 30) + 0.18 * liquid * (ocean / 0.72))
  return { ice, liquid, vapor, ocean, clouds: weather?.cover ?? clouds, atmosphere, weather }
}
// Backward Euler with monotone enthalpy inversion. Reflectivity and irradiance
// are held for one orbital substep. Bracketing prevents overshooting equilibrium.
export function evolve(b: Body, stars: Body[], dt: number) {
  if (dt <= 0) return
  if (b.weather) return advanceWeather(b, stars, dt)
  const s = b.surface!
  const { l, absorbed, emissivity, equilibrium, net } = climate(b, stars)
  if (net === 0 || dt === 0) return
  const h = enthalpy(l, s.temperature, s.progress)
  const goal = enthalpy(l, equilibrium, net > 0 ? 0 : 1)
  const explicit = h + net * dt
  let lo = net > 0 ? h : Math.max(goal, explicit),
    hi = net > 0 ? Math.min(goal, explicit) : h
  for (let k = 0; k < 34 && hi - lo > Math.max(1e-7, h * 1e-14); k++) {
    const mid = (lo + hi) / 2,
      t = decode(l, mid).temperature
    if (mid - h < dt * (absorbed - emissivity * SIGMA * t ** 4)) lo = mid
    else hi = mid
  }
  b.surface = { ...s, ...decode(l, (lo + hi) / 2) }
}
export function surfaceEnergy(b: Body) {
  return b.weather ? meanEnergy(b) : enthalpy(layer(b), b.surface!.temperature, b.surface!.progress)
}
export function combineClimate(a: Body, b: Body, next: Body) {
  delete next.weather
  if (next.kind === '恒星') {
    next.stellarK = Math.min(
      1e5,
      ((luminosity(a) + luminosity(b)) / (4 * Math.PI * SIGMA * next.r ** 2)) ** 0.25,
    )
    return
  }
  if (!a.surface || !b.surface || !next.surface) return
  const x = a.surface,
    y = b.surface
  const mix = { ...x.mix }
  for (const k of keys) mix[k] = (a.m * x.mix[k] + b.m * y.mix[k]) / next.m
  next.surface = { ...next.surface, mix }
  const total = (surfaceEnergy(a) * a.r ** 2 + surfaceEnergy(b) * b.r ** 2) / next.r ** 2
  next.surface = { ...next.surface, ...decode(layer(next), total) }
}

// Only the coupled surface share heats this layer. Deeper deposition and
// unresolved processes remain outside the surface energy balance.
export function depositHeat(body: Body, available: number) {
  if (!body.surface || !(available > 0)) return 0
  const s = body.surface,
    l = layer(body),
    area = 4 * Math.PI * body.r ** 2
  const initial = surfaceEnergy(body)
  const delta = Math.min(available / area, Math.max(0, enthalpy(l, 6000, 0) - initial))
  if (delta > 0 && body.weather) heatWeather(body, delta)
  else if (delta > 0) body.surface = { ...s, ...decode(l, initial + delta) }
  return delta * area
}

// Fragment surfaces have a different total area. Recompute their layer
// states from the parent's specific enthalpy instead of cloning its temperature.
export function partitionHeat(parent: Body, pieces: Body[]) {
  const specific = (surfaceEnergy(parent) * parent.r ** 2) / parent.m
  for (const b of pieces) {
    delete b.weather
    b.surface = { ...b.surface!, ...decode(layer(b), (specific * b.m) / b.r ** 2) }
  }
}
