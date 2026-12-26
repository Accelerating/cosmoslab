import { inertia } from './interior.ts'
import type { Body, World } from './physics.ts'
import { parameters, remaining, type Cloud } from './matter.ts'
import { G, SUN, DAY, add, cross, dot, mul, norm, sub, unit, zero, type Vec } from './vectors.ts'

export function centralGas(c: Cloud) {
  const { gas, gasMass, h } = remaining(c)
  let center = zero()
  for (let i = 0; i < gas; i++) center = add(center, mul(c.particles[i].p, 1 / gas))
  const indices: number[] = []
  for (let i = 0; i < gas; i++) if (norm(sub(c.particles[i].p, center)) < 0.6 * h) indices.push(i)
  return { indices, mass: indices.length * gasMass, threshold: Math.ceil(0.12 * gas) * gasMass }
}

// Only represent a single, contracting, self-bound gas core below the SPH
// resolution. Bulk translation is removed before evaluating the binding energy.
function boundCore(c: Cloud) {
  const { indices, mass, threshold } = centralGas(c)
  if (mass < threshold || indices.length < 8) return []
  const { gasMass, eps2, sound } = parameters(c.recipe)
  const list = indices.map((i) => c.particles[i])
  let center = zero(),
    velocity = zero()
  for (const b of list) {
    center = add(center, mul(b.p, 1 / list.length))
    velocity = add(velocity, mul(b.v, 1 / list.length))
  }
  let convergence = 0,
    energy = 1.5 * sound ** 2 * list.length
  for (const [i, b] of list.entries()) {
    const v = sub(b.v, velocity)
    convergence += dot(sub(b.p, center), v)
    energy += 0.5 * dot(v, v)
    for (let j = 0; j < i; j++) {
      const d = sub(b.p, list[j].p)
      energy -= (G * gasMass) / Math.sqrt(dot(d, d) + eps2)
    }
  }
  return convergence < 0 && energy < 0 ? indices : []
}

export function diskStats(c: Cloud, star: Body) {
  const { gas, gasMass, dustMass, eps2, h } = remaining(c)
  let angular = zero(),
    mass = 0
  const bound: { p: Vec; v: Vec; m: number; index: number }[] = []
  for (const [i, b] of c.particles.entries()) {
    const p = sub(b.p, star.p),
      v = sub(b.v, star.v),
      m = i < gas ? gasMass : dustMass
    if (norm(p) < 0.4 * h || dot(v, v) / 2 >= (G * star.m) / Math.sqrt(dot(p, p) + eps2)) continue
    angular = add(angular, mul(cross(p, v), m))
    bound.push({ p, v, m, index: i })
  }
  const axis = norm(angular) ? unit(angular) : star.axis
  const members = new Set<number>()
  let extent = 0,
    dust = 0
  for (const { p, v, m, index } of bound) {
    const z = dot(p, axis),
      r = norm(sub(p, mul(axis, z)))
    if (r === 0 || Math.abs(z) > 0.35 * r) continue
    const azimuthal = dot(cross(p, v), axis) / r
    const circular = Math.sqrt((G * star.m * r * r) / (dot(p, p) + eps2) ** 1.5)
    if (azimuthal < 0.6 * circular || azimuthal ** 2 < 0.6 * dot(v, v)) continue
    mass += m
    if (index >= gas) dust += m
    extent += m * r * r
    members.add(index)
  }
  return { axis, mass, dust, members, radius: mass ? Math.sqrt(extent / mass) : 0 }
}

function infall(c: Cloud, star: Body) {
  const { h, eps2 } = parameters(c.recipe)
  const selected: number[] = []
  const radius = 0.4 * h
  for (const [i, b] of c.particles.entries()) {
    const p = sub(b.p, star.p),
      v = sub(b.v, star.v),
      d = norm(p)
    if (d >= radius || dot(p, v) > 0) continue
    const mu = G * star.m
    if (dot(v, v) / 2 >= mu / Math.sqrt(d * d + eps2)) continue
    if (norm(cross(p, v)) ** 2 > (mu * radius ** 4) / (radius ** 2 + eps2) ** 1.5) continue
    selected.push(i)
  }
  return selected
}

function collect(w: World, c: Cloud, indices: number[], star?: Body) {
  const { gas, gasMass, dustMass } = remaining(c)
  let m = star?.m ?? 0,
    p = star?.p ?? zero(),
    v = star?.v ?? zero()
  let angular = star?.proto?.angular ?? zero()
  const spin = (b: Body) => mul(unit(b.axis), (2 * Math.PI * inertia(b)) / b.spin)
  if (star) angular = add(angular, spin(star))
  let ng = 0
  for (const i of indices) {
    const b = c.particles[i],
      dm = i < gas ? gasMass : dustMass
    if (i < gas) ng++
    const dp = sub(b.p, p),
      dv = sub(b.v, v)
    angular = add(angular, mul(cross(dp, dv), dm * (m / (m + dm))))
    m += dm
    p = add(p, mul(dp, dm / m))
    v = add(v, mul(dv, dm / m))
  }
  // The photospheric parameters are illustrative. Account for the unresolved
  // angular momentum separately instead of spinning a stellar surface supersonically.
  const next: Body = star
    ? { ...star, m, p, v }
    : {
        id: c.starId!,
        kind: '恒星',
        name: '原恒星',
        m,
        p,
        v,
        r: 3 * 696340000,
        stellarK: 3600,
        spin: 5 * DAY,
        axis: norm(angular) ? unit(angular) : [0, 0, 1],
        fixed: false,
        seed: 0,
        color: '#ffc27d',
        glow: true,
      }
  if (
    !Number.isFinite(m) ||
    m > 1e50 ||
    ![...p, ...v, ...angular].every(Number.isFinite) ||
    w.bodies.some(
      (b) =>
        b !== star &&
        (b.id === next.id || norm(sub(b.p, p)) <= next.r + b.r * (b.kind === '黑洞' ? 100 : 1)),
    )
  )
    return
  next.proto = { born: star?.proto?.born ?? w.t, angular: sub(angular, spin(next)) }
  const before = c.taken ?? { gas: 0, dust: 0, initial: m }
  c.taken = { ...before, gas: before.gas + ng, dust: before.dust + indices.length - ng, last: w.t }
  const removed = new Set(indices)
  c.particles = c.particles.filter((_, i) => !removed.has(i))
  if (star) w.bodies[w.bodies.indexOf(star)] = next
  else w.bodies.push(next)
  return next
}

export function formStar(w: World, c: Cloud, preview = false) {
  let star = w.bodies.find((b) => b.id === c.starId)
  const start = !c.taken
  if (!c.starId || (start ? !!star : !star?.proto || star.fixed)) return
  const indices = star ? infall(c, star) : boundCore(c)
  const milestone = (mass: number) => Math.floor((4 * mass) / parameters(c.recipe).mass)
  const old = star?.m ?? 0
  if (indices.length) {
    star = collect(w, c, indices, star)
    if (!preview && star && (start || milestone(star.m) > milestone(old)))
      w.events.push({
        t: w.t,
        text:
          (start ? '中心气体坍缩，原恒星形成' : '原恒星吸积增长') +
          ' · ' +
          (star.m / SUN).toFixed(3) +
          ' M☉',
        subjects: [{ id: star.id, name: star.name }],
        detail: [
          start ? '中心气体汇聚且总能量为负，合并为吸积核心' : '束缚且低角动量的内落粒子进入吸积区',
          '累计并入 ' + c.taken!.gas + ' 个气体粒子、' + c.taken!.dust + ' 个尘埃粒子',
        ],
      })
  }
  if (!preview && star && c.taken && c.taken.diskAt === undefined) {
    const disk = diskStats(c, star)
    if (disk.members.size >= 12 && disk.mass > 0.05 * parameters(c.recipe).mass) {
      c.taken.diskAt = w.t
      w.events.push({
        t: w.t,
        text: '检测到旋转支撑的原行星盘候选区',
        subjects: [{ id: star.id, name: star.name }],
      })
    }
  }
}
