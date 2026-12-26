import { guardRadius, isNeutron } from './lifecycle.ts'
import { subjects } from './journal.ts'
import type { Body, World } from './physics.ts'
import { G, add, cross, mul, norm, schwarz, sub, unit, zero, type Vec } from './vectors.ts'

export type Disk = {
  time: number
  normal: Vec
  angular: Vec
  radius: number
  strength: number
  lifetime: number
}
export function fluid(b: Body) {
  const mix = b.surface?.mix
  return (
    !b.fixed &&
    !isNeutron(b) &&
    (b.kind === '恒星' || (b.kind === '行星' && !!mix && mix.hydrogen + mix.helium > 0.5))
  )
}

// Eggleton volume-equivalent Roche radius divided by instantaneous separation.
// The eccentric-orbit extension and dynamical overflow rate are approximations.
export function lobeFraction(b: Body, hole: Body) {
  const q = Math.cbrt(b.m / hole.m)
  return (0.49 * q * q) / (0.6 * q * q + Math.log1p(q))
}
export function overflow(b: Body, holes: Body[]) {
  if (!fluid(b)) return
  let fill = 0,
    host: Body | undefined
  for (const h of holes) {
    if (h.kind !== '黑洞') continue
    const d = norm(sub(b.p, h.p))
    if (d <= b.r + h.r * 100) continue
    const ratio = b.r / (d * lobeFraction(b, h))
    if (ratio > fill) {
      fill = ratio
      host = h
    }
  }
  if (!host) return
  const dyn = Math.sqrt(b.r ** 3 / (G * b.m))
  const rate = (2.5 * Math.max(0, fill - 1) ** 1.5) / dyn
  return { host, fill, dyn, rate }
}
export function diskLight(d: Disk, t: number) {
  return d.strength * Math.exp(-Math.max(0, t - d.time) / d.lifetime)
}

// Treat the hole and bound stream as one unresolved mass. Recentre this
// component with the transferred mass and momentum, never advance inside 100 Rs.
export function transfer(w: World, dt: number, preview: boolean) {
  const holes = w.bodies.filter((b) => b.kind === '黑洞')
  if (!holes.length) return
  for (const b of [...w.bodies]) {
    const flow = overflow(b, holes)
    if (!flow || !flow.rate) continue
    const { host: h, dyn, rate } = flow
    const fraction = -Math.expm1(-dt * rate)
    const finish = b.m * (1 - fraction) < 0.0001 * (b.m + (b.shed ?? 0))
    const dm = finish ? b.m : b.m * fraction
    const m = h.m + dm
    if (m === h.m || b.m - dm === b.m) continue
    const offset = sub(b.p, h.p),
      relative = sub(b.v, h.v)
    const p = h.fixed ? h.p : add(h.p, mul(offset, dm / m))
    const r = schwarz(m)
    const radius = b.r * Math.cbrt(1 - fraction)
    // Reject an update that would move the unresolved sink into another body.
    if (
      m > 1e50 ||
      w.bodies.some((other) => {
        if (other === h || (other === b && finish)) return false
        const size = other === b ? radius : other.r
        return norm(sub(p, other.p)) <= Math.max(100 * r + size, guardRadius(other) + r)
      })
    )
      return h.name + ' 吸积达到远场模型边界，已暂停'
    if (!preview) {
      if (!b.shed)
        w.events.push({
          t: w.t,
          subjects: subjects([b, h]),
          ...(b.life || h.life ? { detail: ['物质转移后结束孤立恒星演化'] } : {}),
          text: b.name + ' 的外层开始流向 ' + h.name,
        })
      const prev = h.disk
      // Internal angular momentum of the unresolved gas includes the lost
      // orbital motion and the donor shell's spin. The hole itself is nonrotating.
      const orbital = mul(cross(offset, relative), dm * (h.m / m))
      const shell = b.m * b.r ** 2 - (b.m - dm) * radius ** 2
      const spin = mul(unit(b.axis), (0.8 * Math.PI * shell) / b.spin)
      const unresolved = mul(b.proto?.angular ?? zero(), dm / b.m)
      if (b.proto) b.proto = { ...b.proto, angular: sub(b.proto.angular, unresolved) }
      const angular = add(prev?.angular ?? zero(), add(unresolved, add(orbital, spin)))
      const normal = unit(angular)

      const strength = Math.max(Math.min(1, Math.sqrt(rate * dyn * 2)), prev ? diskLight(prev, w.t) : 0)
      h.disk = {
        time: w.t,
        angular,
        normal: norm(normal) ? normal : unit(h.axis),
        radius: norm(offset) * 0.29,
        strength,
        lifetime: dyn * 3,
      }
    }
    delete b.life
    delete h.life
    h.m = m
    h.r = r
    h.p = p
    if (!h.fixed) h.v = add(h.v, mul(relative, dm / m))
    if (finish) {
      w.bodies.splice(w.bodies.indexOf(b), 1)
      if (!preview)
        w.events.push({
          t: w.t,
          text: b.name + ' 完全瓦解，剩余物质并入 ' + h.name + ' 的吸积区',
          subjects: subjects([b, h]),
          from: [b.id],
          to: h.id,
        })
    } else {
      b.shed = (b.shed ?? 0) + dm
      b.m -= dm
      b.r = radius
    }
  }
}
