// Fixed-h 3D SPH for the three short encounter experiments. K = P/rho²
// is advected with the particle. Compression is reversible, shocks increase K.
import { steps, precision } from './precision.ts'
import type { Body, World } from './physics.ts'
import { kernel, slope } from './matter.ts'
import { G, add, sub, cross, dot, mul, norm, zero, unit, schwarz, type Vec } from './vectors.ts'

export type Sample = { p: Vec; v: Vec; tag: number; k: number; heat: number }
export type Hydro = {
  mode: '行星碰撞' | '潮汐解体' | '黑洞吸积'
  count: number
  first: number
  mass: number
  radius: number
  h: number
  gap: number
  sink: number
  particles: Sample[]
  dissipated: number
  mixed?: number
  stretched?: number
}
export const eps2 = (c: Hydro) => (0.3 * c.h) ** 2
export const sampleMass = (c: Hydro) => c.mass / c.count
export const taken = (c: Hydro) => (c.count - c.particles.length) * sampleMass(c)
export const scaleSpeed = (c: Hydro) => Math.sqrt((G * c.mass) / c.radius)
export const labSpeed = (mode: Hydro['mode']) =>
  mode === '行星碰撞' ? 180 : mode === '潮汐解体' ? 1800 : 900

// Inverse mass CDF for an n=1 polytrope. Mirrored pairs cancel both
// displacement and bulk spin velocity without recentering the orbit.
function sample(b: Body, n: number, tag: number, omega: Vec) {
  const list: Sample[] = []
  for (let i = 0; i < n / 2; i++) {
    let lo = 0,
      hi = Math.PI
    const f = (2 * i + 1) / n
    for (let j = 0; j < 25; j++) {
      const u = (lo + hi) / 2
      if (Math.sin(u) - u * Math.cos(u) < Math.PI * f) lo = u
      else hi = u
    }
    const r = (b.r * (lo + hi)) / (2 * Math.PI),
      z = ((i + 0.5) * 0.754877666) % 1,
      xy = Math.sqrt(1 - z * z),
      a = i * 2 * Math.PI * 0.569840291 + tag
    const p = mul([xy * Math.cos(a), xy * Math.sin(a), z], r)
    for (const sign of [1, -1])
      list.push({
        p: add(b.p, mul(p, sign)),
        v: add(b.v, mul(cross(omega, p), sign)),
        tag: tag + list.length,
        k: (2 * G * b.r ** 2) / Math.PI,
        heat: 0,
      })
  }
  return list
}
export function resolveFluid(w: World, mode: Hydro['mode'], count: number) {
  const [a, b] = w.bodies,
    impact = mode === '行星碰撞'
  const gap = norm(sub(a.p, b.p))
  const mass = b.m + (impact ? a.m : 0)
  const first = impact ? 2 * Math.round((count * a.m) / mass / 2) : 0
  const radius = impact ? a.r : b.r
  const omega = (s: Body) => mul(unit(s.axis), (2 * Math.PI) / s.spin)
  const spin = mode === '潮汐解体' ? mul(cross(sub(b.p, a.p), sub(b.v, a.v)), 1 / gap ** 2) : omega(b)
  const particles = [...sample(a, first, 0, omega(a)), ...sample(b, count - first, first, spin)]
  w.hydro = {
    mode,
    count,
    first,
    mass,
    radius,
    gap,
    h: (radius * 1.65) / Math.cbrt(first || count),
    particles,
    dissipated: 0,
    sink: impact ? 0 : mode === '黑洞吸积' ? Math.max(100 * schwarz(a.m + mass), gap * 0.29) : a.r,
  }
  w.bodies = impact ? [] : [a]
}

export function fluidStats(c: Hydro) {
  const n = c.particles.length
  let center = zero(),
    hot = 0,
    rms = 0
  for (const s of c.particles) {
    center = add(center, mul(s.p, 1 / n))
    hot = Math.max(hot, s.heat)
  }
  for (const s of c.particles) {
    const x = sub(s.p, center)
    rms += dot(x, x) / n
  }
  return { center, hot, rms: Math.sqrt(rms), captured: taken(c) }
}

export function fluidField(c: Hydro, host?: Body) {
  const list = c.particles,
    n = list.length,
    m = sampleMass(c),
    h = c.h,
    soft = eps2(c),
    support = 4 * h * h
  const rho = new Float64Array(n),
    cs = new Float64Array(n),
    heating = new Float64Array(n)
  const W = 1 / (Math.PI * h ** 3)
  rho.fill(m * W)
  let mixed = false
  for (let i = 0; i < n; i++) {
    const x = list[i].p
    for (let j = 0; j < i; j++) {
      const y = list[j].p,
        d2 = (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2
      if (d2 >= support) continue
      const w = m * W * kernel(Math.sqrt(d2) / h)
      rho[i] += w
      rho[j] += w
      if (j < c.first && i >= c.first && d2 < h * h) mixed = true
    }
  }
  const acc = list.map(zero),
    reaction = zero()
  let signal = 0,
    maxA = 0,
    orbital = Infinity
  for (let i = 0; i < n; i++) {
    const a = list[i]
    cs[i] = Math.sqrt(2 * a.k * rho[i])
    signal = Math.max(signal, cs[i])
    for (let j = 0; j < i; j++) {
      const b = list[j],
        x = a.p[0] - b.p[0],
        y = a.p[1] - b.p[1],
        z = a.p[2] - b.p[2],
        r2 = x * x + y * y + z * z
      const d2 = r2 + soft
      let force = (-G * m) / (d2 * Math.sqrt(d2))
      if (r2 > 0 && r2 < support) {
        const r = Math.sqrt(r2),
          q = r / h,
          grad = (W * slope(q)) / h
        const approach = Math.min(
          0,
          (x * (a.v[0] - b.v[0]) + y * (a.v[1] - b.v[1]) + z * (a.v[2] - b.v[2])) / r,
        )
        const mu = (approach * q) / (q * q + 0.01)
        const viscosity = (-(cs[i] + cs[j]) * mu + 4 * mu * mu) / (rho[i] + rho[j])
        force -= (m * (a.k + b.k + viscosity) * grad) / r
        const qdot = 0.5 * m * viscosity * approach * grad
        heating[i] += qdot
        heating[j] += qdot
        signal = Math.max(signal, cs[i] + cs[j] - 3 * mu)
      }
      acc[i][0] += x * force
      acc[i][1] += y * force
      acc[i][2] += z * force
      acc[j][0] -= x * force
      acc[j][1] -= y * force
      acc[j][2] -= z * force
    }
    if (host) {
      const offset = sub(a.p, host.p),
        r = Math.max(norm(offset), c.sink)
      const f = G / r ** 3
      for (let k = 0; k < 3; k++) {
        acc[i][k] -= offset[k] * host.m * f
        reaction[k] += offset[k] * m * f
      }
      orbital = Math.min(
        orbital,
        0.08 * Math.sqrt(1 / (host.m * f)),
        (0.15 * r) / norm(sub(a.v, host.v)),
      )
    }
    maxA = Math.max(maxA, norm(acc[i]))
  }
  return {
    acc,
    reaction,
    rho,
    heating,
    mixed,
    dt: Math.min(orbital, (0.22 * h) / signal, 0.16 * Math.sqrt(h / maxA)),
  }
}

// Collapse a captured sample and the host to their common centre of mass.
// Keep the unresolved relative angular momentum as spin or inner disc.
function collect(host: Body, s: Sample, m: number, c: Hydro, time: number) {
  const total = host.m + m,
    d = sub(s.p, host.p),
    v = sub(s.v, host.v)
  const angular = mul(cross(d, v), (m * host.m) / total)
  host.p = add(host.p, mul(d, m / total))
  host.v = add(host.v, mul(v, m / total))
  if (host.kind === '黑洞') {
    const spin = add(host.disk?.angular ?? zero(), angular)
    host.disk = {
      angular: spin,
      normal: norm(spin) ? unit(spin) : unit(host.axis),
      time,
      radius: c.sink,
      strength: Math.min(1, 0.36 + (host.disk?.strength ?? 0)),
      lifetime: Math.sqrt(c.gap ** 3 / (G * total)),
    }
    host.r = schwarz(total)
  } else {
    const spin = add(mul(unit(host.axis), (0.8 * Math.PI * host.m * host.r ** 2) / host.spin), angular)
    if (norm(spin)) {
      host.axis = unit(spin)
      host.spin = (0.8 * Math.PI * total * host.r ** 2) / norm(spin)
    }
  }
  host.m = total
}

function crossesSink(from: Vec, to: Vec, r: number) {
  const delta = sub(to, from)
  const t = Math.max(0, Math.min(1, -dot(from, delta) / (dot(delta, delta) || 1)))
  return norm(add(from, mul(delta, t))) <= r
}

export function fluidStep(w: World, requested: number, preview: boolean) {
  const c = w.hydro!,
    host = w.bodies[0],
    start = fluidField(c, host)
  const dt = Math.min(requested, start.dt * steps[precision(w)].fluid),
    time = w.t + dt
  if (!(time > w.t) || !Number.isFinite(time)) return '流体步长超出数值范围，已暂停'
  const drift = (p: Vec, v: Vec, a: Vec) => add(p, mul(add(v, mul(a, dt / 2)), dt))
  const next = host && { ...host, p: drift(host.p, host.v, start.reaction) }
  const particles = c.particles.map((s, i) => ({
    ...s,
    p: drift(s.p, s.v, start.acc[i]),
    v: add(s.v, mul(start.acc[i], dt)),
    k: s.k + (dt * start.heating[i]) / start.rho[i],
  }))
  const end = fluidField({ ...c, particles }, next)
  if (next) next.v = add(host.v, mul(add(start.reaction, end.reaction), dt / 2))
  const m = sampleMass(c),
    kept: Sample[] = []
  let heat = 0
  for (const [i, s] of particles.entries()) {
    const a = c.particles[i]
    s.v = add(a.v, mul(add(start.acc[i], end.acc[i]), dt / 2))
    s.k = a.k + (dt / 2) * (start.heating[i] / start.rho[i] + end.heating[i] / end.rho[i])
    const dq = (dt / 2) * (start.heating[i] + end.heating[i])
    s.heat += dq
    heat += m * dq
    if (![...s.p, ...s.v, s.k, s.heat].every(Number.isFinite)) return '流体超出数值范围，已暂停'
    // Test the entire relative drift against the sink before updating its mass.
    if (next && crossesSink(sub(a.p, host.p), sub(s.p, next.p), c.sink)) collect(next, s, m, c, time)
    else kept.push(s)
  }
  const data: Hydro = { ...c, particles: kept, dissipated: c.dissipated + heat }
  const log = (text: string, detail: string[]) => {
    if (!preview)
      w.events.push({
        t: time,
        text,
        detail,
        fluid: true,
        ...(host ? { subjects: [{ id: host.id, name: host.name }] } : {}),
      })
  }
  if (!c.mixed && (start.mixed || end.mixed)) {
    data.mixed = time
    log('两股行星物质相遇', ['不同来源粒子的间距小于平滑长度'])
  }
  if (!c.first && !c.stretched && fluidStats(data).rms > 1.5 * c.radius) {
    data.stretched = time
    log('潮汐物质流展开', ['在场流体均方根半径超过初始天体半径的 1.5 倍'])
  }
  if (next && kept.length < c.particles.length) {
    if (c.particles.length === c.count)
      log(next.name + '首次捕获流体', ['捕获半径 ' + (c.sink / 1e3).toPrecision(4) + ' km'])
    if (kept.length === 0 || (kept.length <= c.count / 2 && c.particles.length > c.count / 2))
      log(next.name + (kept.length ? ' 已捕获一半流体' : ' 已捕获全部流体'), [
        '累计 ' + taken(data).toExponential(5) + ' kg',
      ])
  }
  w.hydro = data
  if (next) w.bodies = [next]
  w.t = time
}
