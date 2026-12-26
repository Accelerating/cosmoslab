import type { Body, Kind } from './physics.ts'

// Bulk mass fractions and a single, globally averaged surface layer.
// Pressure is a prescribed boundary condition, not an evolving gas column.
export type Mix = { rock: number; iron: number; water: number; hydrogen: number; helium: number }
export type Surface = {
  mix: Mix
  temperature: number
  progress: number // Fraction converted while at an isothermal transition.
  pressure: number // Pa
  albedo: number // ice-free Bond albedo
  greenhouse: number // effective fraction of outgoing IR retained at this pressure
  terrain: number // deterministic surface seed, 0 preserves the original atlas
}
export const materials = { rock: '岩石', iron: '铁', water: '水', hydrogen: '氢', helium: '氦' } as const
export const keys = Object.keys(materials) as (keyof Mix)[]
export const SIGMA = 5.670374419e-8,
  MELT = 273.15,
  FUSION = 334000,
  VAPORIZATION = 2256000
const TRIPLE_P = 611.657
const clamp = (n: number) => Math.max(0, Math.min(1, n))
export function composition(iron: number, water: number, hydrogen = 0, helium = 0): Mix {
  return { rock: Math.max(0, 1 - (iron + water + hydrogen + helium)), iron, water, hydrogen, helium }
}
export const mixes = {
  类地: composition(0.32, 0.000235),
  干旱: composition(0.28, 0),
  海洋: composition(0.25, 0.002),
  富铁: composition(0.85, 0),
  气态: composition(0.03, 0, 0.71, 0.24),
}
export function initialClimate(kind: Kind, seed: number): Pick<Body, 'surface' | 'stellarK'> {
  if (kind === '黑洞') return {}
  if (kind === '恒星') return { stellarK: 5772 }
  if (kind === '彗星')
    return {
      surface: {
        temperature: 110,
        pressure: 0,
        albedo: 0.08,
        greenhouse: 0,
        terrain: 423,
        progress: 0,
        mix: composition(0.05, 0.6),
      },
    }
  const planet = kind === '行星'
  const key = planet ? seed : 0
  const presets: [number, number, number, number, Mix][] = [
    [
      planet ? 288 : 230,
      planet ? 101325 : 0,
      planet ? 0.3 : 0.12,
      planet ? 0.39 : 0,
      planet ? mixes.类地 : mixes.干旱,
    ],
    [440, 0, 0.09, 0, composition(0.68, 0)],
    [737, 9200000, 0.76, 0.995, mixes.干旱],
    [288, 101325, 0.3, 0.39, mixes.类地],
    [210, 610, 0.25, 0.04, mixes.干旱],
    [125, 100000, 0.5, 0.25, mixes.气态],
    [95, 100000, 0.34, 0.25, mixes.气态],
    [59, 100000, 0.3, 0.25, mixes.气态],
    [59, 100000, 0.29, 0.25, mixes.气态],
  ]
  const [temperature, pressure, albedo, greenhouse, mix] = presets[key] ?? presets[0]
  return {
    surface: { temperature, pressure, albedo, greenhouse, mix: { ...mix }, terrain: 0, progress: 0 },
  }
}
export function climateError(b: Body) {
  const s = b.surface
  if (b.kind === '恒星') {
    if (
      s !== undefined ||
      !Number.isFinite(b.stellarK) ||
      b.stellarK! < 1 ||
      b.stellarK! > (b.life ? 1200000 : 100000)
    )
      return b.life ? '恒星演化温度超出范围' : '恒星有效温度须在 1 到 100000 K 之间'
    return ''
  }
  if (b.stellarK !== undefined) return '只有恒星支持恒星辐射参数'
  if (b.kind === '黑洞') return s !== undefined ? '黑洞不支持地表参数' : ''
  if (!s || !s.mix) return '缺少物质与环境数据'
  const within = (x: number, max: number) => Number.isFinite(x) && x >= 0 && x <= max
  if (
    !keys.every((k) => within(s.mix[k], 1)) ||
    Math.abs(keys.reduce((sum, k) => sum + s.mix[k], 0) - 1) > 1e-10
  )
    return '各材料占比须在 0–100% 之间，合计为 100%'
  if (!Number.isFinite(((b.m * s.mix.water) / (4 * Math.PI * b.r * b.r)) * 3e6))
    return '水层质量超出可计算范围'
  if (!within(s.temperature, 1000000) || !within(s.progress, 1)) return '温度或相变进度无效'
  if (!within(s.pressure, 1e7) || !within(s.greenhouse, 0.999) || !within(s.albedo, 1))
    return '请检查气压、反照率与温室参数'
  if (!Number.isInteger(s.terrain) || !within(s.terrain, 999999))
    return '地形种子须为 0 到 999999 的整数'
  if (
    s.progress > 0 &&
    (!s.mix.water ||
      (s.temperature !== transition(s.pressure) && !(s.temperature === MELT && s.pressure >= TRIPLE_P)))
  )
    return '相变进度与温度不符'
  return ''
}
export function luminosity(b: Body) {
  return b.kind === '恒星' ? 4 * Math.PI * b.r ** 2 * SIGMA * b.stellarK! ** 4 : 0
}
export function irradiance(b: Body, stars: Body[]) {
  let f = 0
  for (const a of stars) {
    if (a === b || a.kind !== '恒星') continue
    const d2 = (a.p[0] - b.p[0]) ** 2 + (a.p[1] - b.p[1]) ** 2 + (a.p[2] - b.p[2]) ** 2
    f += luminosity(a) / (4 * Math.PI * Math.max(a.r ** 2, d2))
  }
  return f
}
// Invert IAPWS supplementary saturation equation (1) for prescribed pressure.
// Below the triple point use a constant-latent-heat sublimation approximation.
const boilingPoints = new Map<number, number>()
export function transition(p: number) {
  if (p === 0) return 0
  if (p < TRIPLE_P) return 1 / (1 / 273.16 - (461.5 / (FUSION + VAPORIZATION)) * Math.log(p / TRIPLE_P))
  const cached = boilingPoints.get(p)
  if (cached !== undefined) return cached
  let low = 273.16,
    high = 647.096
  for (let i = 0; i < 40; i++) {
    const t = (low + high) / 2,
      u = 1 - t / 647.096
    const exponent =
      (647.096 / t) *
      (-7.85951783 * u +
        1.84408259 * u ** 1.5 -
        11.7866497 * u ** 3 +
        22.6807411 * u ** 3.5 -
        15.9618719 * u ** 4 +
        1.80122502 * u ** 7.5)
    if (22064000 * Math.exp(exponent) < p) low = t
    else high = t
  }
  // Round consistently across engines so phase plateaus survive JSON transport.
  const result = Math.round((low + high) * 500000) / 1e6
  if (boilingPoints.size >= 512) boilingPoints.clear()
  boilingPoints.set(p, result)
  return result
}
export function layer(b: Body) {
  const s = b.surface!,
    m = s.mix,
    area = 4 * Math.PI * b.r * b.r
  const water = (b.m * m.water) / area,
    thin = s.pressure < TRIPLE_P
  const boiling = transition(s.pressure)
  // Effective heat capacity of the thermal skin, including up to 10 m of mixed water.
  const capacity =
    2e6 * (1 - 0.4 * m.iron) + 4184 * Math.min(10000, water) + 100 * Math.min(1e6, s.pressure)
  const fusion = thin ? 0 : water * FUSION
  const vaporization = water * (thin ? VAPORIZATION + FUSION : VAPORIZATION)
  // A small share can evaporate before boiling. This is a humidity proxy.
  const humidity = thin || !water ? 0 : Math.min(0.12, 180 / water)
  const start = capacity * (thin ? boiling : MELT),
    melted = start + fusion
  const hot = capacity * boiling + fusion + humidity * vaporization
  const gas = capacity * boiling + fusion + vaporization
  return { water, thin, capacity, boiling, fusion, vaporization, humidity, start, melted, hot, gas }
}
type Layer = ReturnType<typeof layer>
export function enthalpy(l: Layer, t: number, progress: number) {
  if (t === l.boiling) return l.hot + (l.gas - l.hot) * progress
  if (t > l.boiling) return l.gas + l.capacity * (t - l.boiling)
  if (l.thin || t < MELT) return l.capacity * t
  if (t === MELT) return l.start + l.fusion * progress
  return l.melted + ((l.hot - l.melted) * (t - MELT)) / (l.boiling - MELT)
}
export function decode(l: Layer, h: number) {
  if (h < l.start) return { temperature: h / l.capacity, progress: 0 }
  if (h < l.melted) return { temperature: MELT, progress: (h - l.start) / l.fusion }
  if (h < l.hot)
    return {
      temperature: MELT + ((l.boiling - MELT) * (h - l.melted)) / (l.hot - l.melted),
      progress: 0,
    }
  if (h < l.gas) return { temperature: l.boiling, progress: (h - l.hot) / (l.gas - l.hot) }
  return {
    temperature: l.boiling + (h - l.gas) / l.capacity,
    progress: h === l.gas && l.water > 0 ? 1 : 0,
  }
}
