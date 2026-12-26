import type { World } from './physics.ts'
import { G, add, mul, sub, norm, zero, type Vec } from './vectors.ts'
import { guardRadius } from './lifecycle.ts'
import { remaining } from './matter.ts'
import { eps2, sampleMass } from './hydro.ts'

export type FieldOptions = {
  layer: '加速度' | '引力势'
  arrows: boolean
  contours: boolean
  barycenter: boolean
  velocities: boolean
  probe?: Vec
  pinned: boolean
}
export const initialField: FieldOptions = {
  layer: '加速度',
  arrows: true,
  contours: true,
  barycenter: true,
  velocities: false,
  pinned: false,
}
type Source = { p: Vec; v: Vec; m: number; soft: number; cutoff: number; name: string }
export function fieldModel(w: World) {
  const sources: Source[] = w.bodies.map((b) => ({
    p: b.p,
    v: b.v,
    m: b.m,
    soft: 0,
    cutoff: Math.max(guardRadius(b), b.kind === '黑洞' && w.hydro ? w.hydro.sink : 0),
    name: b.name,
  }))
  if (w.cloud) {
    const params = remaining(w.cloud)
    w.cloud.particles.forEach(({ p, v }, i) =>
      sources.push({
        p,
        v,
        m: i < params.gas ? params.gasMass : params.dustMass,
        soft: params.eps2,
        cutoff: 0,
        name: i < params.gas ? '气体粒子' : '尘埃粒子',
      }),
    )
  }
  if (w.hydro) {
    const c = w.hydro
    for (const { p, v } of c.particles)
      sources.push({ p, v, m: sampleMass(c), soft: eps2(c), cutoff: 0, name: '流体粒子' })
  }
  const mass = sources.reduce((sum, s) => sum + s.m, 0)
  let center = zero(),
    velocity = zero()
  for (const b of sources) {
    center = add(center, mul(b.p, b.m / mass))
    velocity = add(velocity, mul(b.v, b.m / mass))
  }
  let extent = 1
  for (const b of sources)
    extent = Math.max(extent, norm(sub(b.p, center)), b.cutoff * 5, Math.sqrt(b.soft))
  // A common reference for all pixels prevents a near-singularity setting the palette.
  const unit = (G * mass) / extent
  const base = { 加速度: unit / extent, 引力势: unit }
  return { sources, mass, center, velocity, extent, base }
}
export type FieldModel = ReturnType<typeof fieldModel>
export function probePoint(m: FieldModel, s: FieldOptions): Vec {
  return s.probe ?? [m.center[0] + m.extent * 0.35, m.center[1], 0]
}
export function fieldAt({ sources }: FieldModel, x: number, y: number, z: number) {
  let ax = 0,
    ay = 0,
    az = 0,
    potential = 0,
    max = 0,
    primary = ''
  for (const b of sources) {
    const dx = b.p[0] - x,
      dy = b.p[1] - y,
      dz = b.p[2] - z
    const r2 = dx * dx + dy * dy + dz * dz
    if (b.cutoff && r2 <= b.cutoff * b.cutoff) {
      return { ax: 0, ay: 0, az: 0, potential: 0, strength: 0, primary: '', excluded: b.name }
    }
    const d2 = r2 + b.soft
    const phi = (G * b.m) / Math.sqrt(d2),
      k = phi / d2
    ax += dx * k
    ay += dy * k
    az += dz * k
    potential -= phi
    const force2 = k * k * r2
    if (force2 > max) {
      max = force2
      primary = b.name
    }
  }
  return {
    ax,
    ay,
    az,
    potential,
    strength: Math.sqrt(ax * ax + ay * ay + az * az),
    primary,
    excluded: '',
  }
}
export function limits(m: FieldModel, layer: FieldOptions['layer']) {
  const base = m.base[layer] || 1
  return layer === '加速度' ? [base * 0.1, base * 100] : [base * 0.32, base * 10]
}
