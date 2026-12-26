import { bodyId } from './identity.ts'
import { guardRadius, compact, growth } from './lifecycle.ts'
import type { Body } from './physics.ts'
import { G, AU, SUN, add, mul, dot, norm, sub, zero, type Vec } from './vectors.ts'

export const JUPITER = 1.89813e27
export const counts = [128, 256, 512]
export type Recipe = {
  formation?: boolean
  mass: number // Solar masses for the protostar experiment, Jupiter masses otherwise
  radius: number // AU per sphere
  temperature: number
  spin: number // signed equatorial speed / circular speed
  dust: number // mass %
  count: number
  twin: boolean
  center: Vec
}
export const cold: Recipe = {
  mass: 6,
  radius: 10,
  temperature: 12,
  spin: 0.65,
  dust: 10,
  count: 256,
  twin: false,
  center: zero(),
}
export const nursery: Recipe = {
  ...cold,
  formation: true,
  mass: 1,
  radius: 50,
  temperature: 35,
  dust: 5,
  spin: 0.68,
}
export type Particle = { p: Vec; v: Vec; tag?: number }
export type Cloud = {
  recipe: Recipe
  particles: Particle[]
  starId?: string
  taken?: { gas: number; dust: number; initial: number; last: number; diskAt?: number }
}
export function parameters(r: Recipe) {
  const mass = r.mass * (r.formation ? SUN : JUPITER),
    radius = r.radius * AU
  const dust = r.dust ? r.count / 4 : 0,
    gas = r.count - dust
  const speed = Math.sqrt((G * mass) / (r.twin ? 2 : 1) / radius)
  const h = 1.15 * radius * Math.cbrt((4 * Math.PI * (r.twin ? 2 : 1)) / (3 * gas))
  return {
    gas,
    dust,
    mass,
    radius,
    speed,
    h,
    eps2: ((r.formation ? 0.25 : 0.5) * h) ** 2,
    gasMass: (mass * (1 - r.dust / 100)) / gas,
    dustMass: dust ? (mass * r.dust) / 100 / dust : 0,
    sound: Math.sqrt((1.380649e-23 * r.temperature) / (2.33 * 1.6605390666e-27)),
    stoppingTime: (0.35 * radius) / speed,
  }
}

// Mirrored pairs give both phases the same centre and zero net momentum.
// A deterministic low-discrepancy sample keeps experiments comparable.
export function makeCloud(recipe: Recipe): Cloud {
  const { gas, radius, speed } = parameters(recipe)
  const particles: Particle[] = []
  for (let i = 0; i < recipe.count; i += 2) {
    const j = i < gas ? i / 2 : (i - gas) / 2
    const n = (i < gas ? gas : recipe.count - gas) / 2
    const z = (j + 0.5) / n
    const theta = j * 2.39996323 + (i < gas ? 0 : 1.71)
    const d = Math.cbrt(((j + 1) * 0.754877666 + (i < gas ? 0 : 0.31)) % 1)
    const x = d * Math.sqrt(1 - z * z) * Math.cos(theta),
      y = d * Math.sqrt(1 - z * z) * Math.sin(theta)
    const side = recipe.twin ? (j % 2 ? 1 : -1) : 0
    const offset: Vec = [x + side * 1.18, y + side * 0.24, z * d]
    const v: Vec = [-recipe.spin * y - side * 0.78, recipe.spin * x, 0]
    for (const sign of [1, -1])
      particles.push({
        p: add(recipe.center, mul(offset, sign * radius)),
        v: mul(v, sign * speed),
      })
  }
  if (recipe.formation) {
    particles.forEach((p, i) => (p.tag = i))
    return { recipe, particles, starId: bodyId() }
  }
  return { recipe, particles }
}

// Resolution and per-particle masses stay fixed as the sink consumes particles.
export function remaining(c: Cloud) {
  const p = parameters(c.recipe)
  const gas = p.gas - (c.taken?.gas ?? 0),
    dust = p.dust - (c.taken?.dust ?? 0)
  return { ...p, gas, dust, mass: gas * p.gasMass + dust * p.dustMass }
}
export function cloudStats(c: Cloud) {
  const { gas, gasMass, dustMass, mass } = remaining(c)
  let center = zero(),
    velocity = zero()
  c.particles.forEach(({ p, v }, i) => {
    const f = (i < gas ? gasMass : dustMass) / mass
    center = add(center, mul(p, f))
    velocity = add(velocity, mul(v, f))
  })
  let radial = 0,
    square = 0
  c.particles.forEach(({ p, v }, i) => {
    const f = (i < gas ? gasMass : dustMass) / mass,
      d = sub(p, center)
    square += dot(d, d) * f
    radial += dot(d, sub(v, velocity)) * f
  })
  const rms = Math.sqrt(square)
  return { center, rms, radial: radial / (rms || 1) }
}

// 3D cubic spline W = kernel(r/h)/(pi h³), compact support 2h.
export function kernel(q: number) {
  return q < 1 ? 1 - 1.5 * q * q + 0.75 * q * q * q : q < 2 ? 0.25 * (2 - q) ** 3 : 0
}
export function slope(q: number) {
  return q < 1 ? -3 * q + 2.25 * q * q : -0.75 * (2 - q) ** 2
}

export function cloudField(c: Cloud, bodies: Body[], bodyAcc: Vec[]) {
  const { gas, gasMass, dustMass, h, eps2, sound, stoppingTime } = remaining(c)
  const list = c.particles,
    n = list.length
  const acc = list.map(zero)
  const rho = new Float64Array(gas)
  const normW = 1 / (Math.PI * h ** 3),
    support = 4 * h * h
  rho.fill(gasMass * normW)
  for (let i = 0; i < gas; i++) {
    const a = list[i].p
    for (let j = 0; j < i; j++) {
      const b = list[j].p
      const d2 = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
      if (d2 >= support) continue
      const w = gasMass * normW * kernel(Math.sqrt(d2) / h)
      rho[i] += w
      rho[j] += w
    }
  }

  // All forces are central, with equal and opposite pair impulses.
  const damping = new Float64Array(n)
  let signal = sound,
    maxA = 0,
    orbital = Infinity
  for (let i = 0; i < n; i++) {
    const a = list[i],
      mi = i < gas ? gasMass : dustMass
    for (let j = 0; j < i; j++) {
      const b = list[j],
        mj = j < gas ? gasMass : dustMass
      const x = a.p[0] - b.p[0],
        y = a.p[1] - b.p[1],
        z = a.p[2] - b.p[2],
        r2 = x * x + y * y + z * z
      const softened = r2 + eps2
      let f = -G / (softened * Math.sqrt(softened))
      if (j < gas && r2 < support && r2 > 0) {
        const r = Math.sqrt(r2),
          q = r / h
        const approach = (x * (a.v[0] - b.v[0]) + y * (a.v[1] - b.v[1]) + z * (a.v[2] - b.v[2])) / r
        signal = Math.max(signal, sound + Math.abs(approach))
        if (i < gas) {
          // Isothermal pressure P = rho c² and artificial viscosity for converging flow.
          const mu = (Math.min(0, approach) * q) / (q * q + 0.01)
          const viscosity = ((-0.6 * sound * mu + 1.2 * mu * mu) * 2) / (rho[i] + rho[j])
          f -= ((sound * sound * (1 / rho[i] + 1 / rho[j]) + viscosity) * normW * slope(q)) / (h * r)
        } else {
          // Project linear drag along the separation. 3 corrects for the
          // isotropic average of the direction dyad in three dimensions.
          const drag = (3 * normW * kernel(q)) / (rho[j] * stoppingTime)
          f -= (drag * approach) / r
          damping[i] += drag * mj
          damping[j] += drag * mi
        }
      }
      const a1 = f * mj,
        a2 = f * mi
      acc[i][0] += a1 * x
      acc[i][1] += a1 * y
      acc[i][2] += a1 * z
      acc[j][0] -= a2 * x
      acc[j][1] -= a2 * y
      acc[j][2] -= a2 * z
    }
    for (let k = 0; k < bodies.length; k++) {
      const b = bodies[k],
        d = sub(a.p, b.p),
        s = dot(d, d) + eps2
      if (b.proto) orbital = Math.min(orbital, 0.12 * Math.sqrt((s * Math.sqrt(s)) / (G * b.m)))
      const force = mul(d, G / (s * Math.sqrt(s)))
      acc[i] = sub(acc[i], mul(force, b.m))
      bodyAcc[k] = add(bodyAcc[k], mul(force, mi))
      if (s < support) signal = Math.max(signal, norm(sub(a.v, b.v)))
    }
  }
  for (const v of acc) maxA = Math.max(maxA, norm(v))
  const dt = Math.min(
    orbital,
    (0.16 * h) / signal,
    0.16 * Math.sqrt(h / maxA),
    0.25 / Math.max(0, ...damping),
  )
  return { acc, dt, rho }
}

export function cloudBoundary(c: Cloud, bodies: Body[], moved = bodies, next = c, end?: number) {
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i]
    if (next !== c && c.taken && b.id === c.starId && b.proto && !b.fixed) continue
    const r = guardRadius(b) + (end !== undefined ? growth(b, end) : 0)
    for (let j = 0; j < c.particles.length; j++) {
      const x = sub(c.particles[j].p, b.p),
        d = sub(sub(next.particles[j].p, moved[i].p), x)
      const t = Math.max(0, Math.min(1, -dot(x, d) / (dot(d, d) || 1)))
      if (norm(add(x, mul(d, t))) <= r)
        return (
          '物质粒子触及' + b.name + (compact(b) ? '的远场边界' : '表面') + '，暂不支持吸收，请调整位置'
        )
    }
  }
  return ''
}
