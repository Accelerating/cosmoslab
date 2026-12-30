// Restricted galaxy encounter. Units: kpc, Myr and 10^11 solar masses.
// Each galaxy is a moving smooth Plummer potential; tracer stars have no mass.
export const G = 0.44985
export const kms = 0.001022712
export const galaxyCounts = [4000, 12000, 24000] as const
export type GalaxyCount = (typeof galaxyCounts)[number]
export type GalaxyRecipe = {
  massRatio: number
  offset: number
  speed: number
  tilt: number
  reverse: boolean
  count: GalaxyCount
  seed: number
}
export const galaxyPresets = {
  双臂交会: {
    massRatio: 1,
    offset: 10,
    speed: 180,
    tilt: 30,
    reverse: false,
    count: 12000,
    seed: 42,
  },
  掠过成尾: {
    massRatio: 0.45,
    offset: 16,
    speed: 280,
    tilt: 48,
    reverse: false,
    count: 12000,
    seed: 42,
  },
  逆向交错: {
    massRatio: 1,
    offset: 5,
    speed: 220,
    tilt: 65,
    reverse: true,
    count: 12000,
    seed: 42,
  },
} satisfies Record<string, GalaxyRecipe>
export const galaxyDefault: GalaxyRecipe = galaxyPresets['双臂交会']
type Center = {
  m: number
  a: number
  radius: number
  p: number[]
  v: number[]
}
export type Galaxy = {
  recipe: GalaxyRecipe
  t: number
  centers: [Center, Center]
  p: Float64Array
  v: Float64Array
  initial: Float32Array
}
export type GalaxyFrame = {
  t: number
  positions: Float32Array
  centers: number[]
  distance: number
  closest: number
  dispersed: [number, number]
  ms: number
}
export const dt = 0.5
export const maxTime = 1500
export function validRecipe(r: GalaxyRecipe) {
  return (
    Number.isFinite(r.massRatio) &&
    r.massRatio >= 0.25 &&
    r.massRatio <= 2 &&
    Number.isFinite(r.offset) &&
    r.offset >= 0 &&
    r.offset <= 30 &&
    Number.isFinite(r.speed) &&
    r.speed >= 100 &&
    r.speed <= 400 &&
    Number.isFinite(r.tilt) &&
    r.tilt >= 0 &&
    r.tilt <= 90 &&
    typeof r.reverse === 'boolean' &&
    galaxyCounts.includes(r.count) &&
    Number.isInteger(r.seed) &&
    r.seed >= 0 &&
    r.seed <= 999999
  )
}
function random(seed: number) {
  let n = seed >>> 0
  return () => {
    n = (n * 1664525 + 1013904223) >>> 0
    return n / 4294967296
  }
}
export function createGalaxy(recipe: GalaxyRecipe): Galaxy {
  if (!validRecipe(recipe)) throw Error('星系初值超出范围')
  const m1 = 5,
    m2 = m1 * recipe.massRatio,
    total = m1 + m2
  // B relative to A at initial impact parameter. Work in the barycentric frame.
  const p = [66, recipe.offset, 0],
    v = [-recipe.speed * kms, 0, 0]
  const centers: [Center, Center] = [
    {
      m: m1,
      a: 5,
      radius: 20,
      p: p.map((x) => (-x * m2) / total),
      v: v.map((x) => (-x * m2) / total),
    },
    {
      m: m2,
      a: 5 * Math.cbrt(recipe.massRatio),
      radius: 20 * Math.cbrt(recipe.massRatio),
      p: p.map((x) => (x * m1) / total),
      v: v.map((x) => (x * m1) / total),
    },
  ]
  const g = {
    recipe: { ...recipe },
    t: 0,
    centers,
    p: new Float64Array(recipe.count * 3),
    v: new Float64Array(recipe.count * 3),
    initial: new Float32Array(recipe.count),
  }
  const rng = random(recipe.seed)
  // An initially cold rotating stellar disk sampled from two arms and a central bulge.
  // The arms are initial spatial structure, not a self-consistent density wave.
  for (let i = 0; i < recipe.count; i++) {
    const side = i < recipe.count / 2 ? 0 : 1,
      c = centers[side]
    const bulge = rng() < 0.16
    const r =
      c.radius * (bulge ? 0.015 + 0.24 * rng() ** 1.35 : 0.08 + 0.92 * Math.sqrt(rng() * rng()))
    const phase = bulge
      ? rng() * Math.PI * 2
      : Math.floor(rng() * 2) * Math.PI +
        (r / c.radius) * 8.5 +
        (rng() + rng() - 1) * (0.48 + (r / c.radius) * 0.7)
    const z = (rng() + rng() - 1) * (bulge ? 2.7 : 0.85)
    const x = r * Math.cos(phase),
      y = r * Math.sin(phase)
    const speed =
      Math.sqrt((G * c.m * r * r) / (r * r + c.a * c.a) ** 1.5) * (side && recipe.reverse ? -1 : 1)
    const vx = -speed * Math.sin(phase),
      vy = speed * Math.cos(phase)
    const angle = ((side ? recipe.tilt : -10) * Math.PI) / 180,
      cs = Math.cos(angle),
      sn = Math.sin(angle)
    const k = i * 3
    g.p.set([c.p[0] + x, c.p[1] + y * cs - z * sn, c.p[2] + y * sn + z * cs], k)
    g.v.set([c.v[0] + vx, c.v[1] + vy * cs, c.v[2] + vy * sn], k)
    g.initial[i] = r / c.radius
  }
  return g
}
function kick(g: Galaxy, h: number) {
  const [a, b] = g.centers
  const dx = b.p[0] - a.p[0],
    dy = b.p[1] - a.p[1],
    dz = b.p[2] - a.p[2]
  const k = (G * h) / (dx * dx + dy * dy + dz * dz + a.a * a.a + b.a * b.a) ** 1.5
  a.v[0] += dx * k * b.m
  a.v[1] += dy * k * b.m
  a.v[2] += dz * k * b.m
  b.v[0] -= dx * k * a.m
  b.v[1] -= dy * k * a.m
  b.v[2] -= dz * k * a.m
  const p = g.p,
    v = g.v,
    a2 = a.a * a.a,
    b2 = b.a * b.a,
    ma = G * h * a.m,
    mb = G * h * b.m
  for (let i = 0; i < p.length; i += 3) {
    const ax = a.p[0] - p[i],
      ay = a.p[1] - p[i + 1],
      az = a.p[2] - p[i + 2]
    const bx = b.p[0] - p[i],
      by = b.p[1] - p[i + 1],
      bz = b.p[2] - p[i + 2]
    const da = ax * ax + ay * ay + az * az + a2,
      db = bx * bx + by * by + bz * bz + b2
    const fa = ma / (da * Math.sqrt(da)),
      fb = mb / (db * Math.sqrt(db))
    v[i] += ax * fa + bx * fb
    v[i + 1] += ay * fa + by * fb
    v[i + 2] += az * fa + bz * fb
  }
}
export function stepGalaxy(g: Galaxy, h = dt) {
  kick(g, h / 2)
  for (const c of g.centers) for (let j = 0; j < 3; j++) c.p[j] += c.v[j] * h
  for (let i = 0; i < g.p.length; i++) g.p[i] += g.v[i] * h
  kick(g, h / 2)
  g.t += h
}
export function separation(g: Galaxy) {
  const [a, b] = g.centers
  return Math.hypot(...a.p.map((x, i) => x - b.p[i]))
}
export function centerEnergy(g: Galaxy) {
  const [a, b] = g.centers
  return (
    (a.m * a.v.reduce((s, x) => s + x * x, 0) + b.m * b.v.reduce((s, x) => s + x * x, 0)) / 2 -
    (G * a.m * b.m) / Math.sqrt(separation(g) ** 2 + a.a * a.a + b.a * b.a)
  )
}
export function galaxyFrame(g: Galaxy, closest: number, ms = 0): GalaxyFrame {
  const count = g.recipe.count,
    dispersed: [number, number] = [0, 0]
  for (let i = 0; i < count; i++) {
    const side = i < count / 2 ? 0 : 1,
      c = g.centers[side],
      j = i * 3
    const r2 = (g.p[j] - c.p[0]) ** 2 + (g.p[j + 1] - c.p[1]) ** 2 + (g.p[j + 2] - c.p[2]) ** 2
    if (r2 > c.radius * c.radius) dispersed[side]++
  }
  return {
    t: g.t,
    positions: Float32Array.from(g.p),
    centers: g.centers.flatMap((c) => c.p),
    distance: separation(g),
    closest,
    dispersed: [(2 * dispersed[0]) / count, (2 * dispersed[1]) / count],
    ms,
  }
}
