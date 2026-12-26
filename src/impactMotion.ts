import {
  DAY,
  add,
  mul,
  sub,
  norm,
  unit,
  dot,
  cross,
  type Body,
  type Vec,
  type World,
} from './physics.ts'
import type { Encounter } from './encounters.ts'

export type Pose = {
  b: Body
  p: Vec
  size: number
  heat: number
  wave?: number
  marker?: number
  face?: Vec
  stretch?: number
  spinOffset?: number
  // Retiring surfaces share the live remnant's pick target.
  target?: string
  label: number
}
type Collision = {
  encounter: Encounter
  time: number
  duration: number
  parents: string[]
  sources: (Body | undefined)[]
  seed: number
}
export type Burst = {
  point: Vec
  normal: Vec
  tangent: Vec
  obliquity: number
  contact?: { host: string; face?: Vec }
  stellar?: boolean
  fragments: string[]
  radius: number
  phase: number
  strength: number
  seed: number
}
export const smooth = (start: number, end: number, t: number) => {
  const u = Math.max(0, Math.min(1, (t - start) / (end - start)))
  return u * u * (3 - 2 * u)
}
const mix = (a: Vec, b: Vec, u: number) => add(a, mul(sub(b, a), u))
const pose = (b: Body): Pose => ({ b, p: b.p, size: 1, heat: 0, label: 1 })

// Keep retiring meshes only in the renderer. At the end of each transition
// positions and velocities meet the live solution (zero derivative of smoothstep).
export function impactPlayer() {
  let previous: World | undefined
  let active: Collision[] = []
  return (w: World, rate: number, cinematic: boolean) => {
    const bodies = w.bodies.map(pose)
    const bursts: Burst[] = []
    const last = previous
    previous = w
    if (
      !last ||
      !cinematic ||
      last.t > w.t ||
      last.events.length > w.events.length ||
      (last !== w && last.t === w.t)
    ) {
      active = []
      return { bodies, bursts }
    }
    for (let i = last.events.length; i < w.events.length; i++) {
      const e = w.events[i],
        c = e.encounter
      if (!c?.contact || !e.from || e.t < last.t) continue
      const sources = e.from.map((id) => last.bodies.find((b) => b.id === id))
      // Two intermediate products may collide within a single worker update.
      if (
        !sources.some(Boolean) &&
        !active.some((a) => a.encounter.products.some((id) => e.from!.includes(id)))
      )
        continue
      const local = c.kind === '再聚集' || c.kind === '擦碰'
      const crossing = c.contact.size / Math.max(1, c.speed)
      // Short local flashes for accretion. Avoid a very long afterglow at 1×.
      const duration = Math.min(
        rate * (local ? 1.2 : 2.6),
        Math.max(rate * (local ? 0.74 : 2.25), crossing * 7),
      )
      active.push({ encounter: c, parents: e.from, sources, time: e.t, duration, seed: i + 71 })
    }
    active = active.filter((a) => w.t - a.time < a.duration).slice(-20)
    if (!active.length) return { bodies, bursts }
    const live = new Map(bodies.map((o) => [o.b.id, o]))
    const successors = new Map<string, string>()
    for (const { encounter: c, parents } of active) {
      if (c.kind === '擦碰') continue
      for (const id of parents) successors.set(id, c.products[0])
    }
    for (const { encounter: c, sources, time, duration, seed } of active) {
      const age = w.t - time,
        t = age / duration
      const { point, normal, size } = c.contact!
      const centre = add(c.origin, mul(c.velocity, age))
      const hit = add(point, mul(c.velocity, age))
      const grazing = c.kind === '擦碰',
        accreting = c.kind === '再聚集'
      const small = accreting || size < c.radius * 0.48
      const strength =
        (c.kind === '破碎' ? 1 : grazing ? 0.64 : accreting ? 0.34 : 0.78) *
        Math.min(1.15, Math.sqrt(c.speed / (accreting ? 12000 : 23000)))
      // Resolve the in-plane component of the approach velocity, then orient
      // both the expanding sheet and its downstream bias in world space.
      const dv = sources[0] && sources[1] ? sub(sources[1].v, sources[0].v) : normal
      const slip = sub(dv, mul(normal, dot(dv, normal)))
      const tangent =
        norm(slip) > 1e-5
          ? unit(slip)
          : unit(cross(normal, Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]))
      const main = live.get(c.products[0])
      const dominant = c.masses[0] >= c.masses[1] ? 0 : 1
      const face = mul(normal, dominant ? -1 : 1)
      const stellar = main?.b.kind === '恒星'
      bursts.push({
        stellar,
        contact: accreting
          ? undefined
          : { host: c.products[0], face: small && !grazing ? face : undefined },
        point: hit,
        normal,
        tangent,
        obliquity: Math.sin((c.angle * Math.PI) / 180),
        fragments: c.kind === '破碎' ? c.products.slice(1) : [],
        radius: size,
        phase: t,
        strength,
        seed,
      })
      const hot = strength * smooth(0, 0.075, t) * (1 - smooth(0.29, 1, t))
      if (grazing) {
        c.products.forEach((id, j) => {
          const o = live.get(id)
          if (!o) return
          o.face = mul(normal, j ? -1 : 1)
          o.heat = hot
          o.stretch = 1 - 0.11 * Math.sin(Math.PI * smooth(0, 0.42, t))
        })
        continue
      }
      const collapse = smooth(0, small ? 0.65 : 0.43, t)
      const fullPair = !small && sources.every(Boolean) && !!main
      for (const [j, b] of sources.entries()) {
        if (!b || t > 0.66 || (!fullPair && j === dominant && (main || !b.debris))) continue
        const face = mul(normal, j ? -1 : 1)
        const start = sub(hit, mul(face, b.r))
        const size = fullPair ? 1 - smooth(0.045, 0.46, t) : 1 - collapse
        if (size < 0.001) continue
        const p = mix(start, centre, collapse)
        let target = c.products[0]
        for (let n = 0; n < active.length && successors.has(target); n++)
          target = successors.get(target)!
        bodies.push({
          ...pose(b),
          p,
          size,
          face,
          heat: strength * smooth(0, 0.15, t),
          target,
          marker: 0,
          stretch: 1 - 0.32 * Math.sin(Math.PI * collapse),
          label: 1 - smooth(0, 0.12, t),
        })
      }
      if (main) {
        main.heat = hot * (stellar ? Math.min(1, Math.sqrt((size / c.radius) * 12)) : 1)
        if (!accreting) main.marker = smooth(0, 0.22, t)
        main.face = face
        if (stellar) main.wave = t
        if (fullPair) {
          main.size = smooth(0.01, 0.3, t) * (1 + 0.055 * Math.sin(Math.PI * smooth(0.26, 0.47, t)))
          main.stretch =
            1 +
            0.26 * Math.sin(Math.PI * smooth(0.09, 0.33, t)) -
            0.11 * Math.sin(Math.PI * smooth(0.33, 0.57, t))
          main.label = smooth(0.59, 0.77, t)
        } else {
          const big = sources[dominant]
          if (big) {
            main.p = mix(add(hit, mul(normal, dominant ? big.r : -big.r)), main.p, collapse)
            main.size = 1 + (big.r / main.b.r - 1) * (1 - collapse)
            // A change of spin period otherwise changes the texture phase instantly.
            const delta =
              2 * Math.PI * ((time % big.spin) / big.spin - (time % main.b.spin) / main.b.spin)
            main.spinOffset = Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - collapse)
          }
        }
      }
      if (c.kind === '破碎') {
        c.products.slice(1).forEach((id, j) => {
          const o = live.get(id)
          if (!o) return
          const lag = 0.054 + (0.092 * ((j * 7) % 11)) / 10
          const release = 1 - (1 - smooth(lag, lag + 0.63, t)) ** 1.6
          o.size = smooth(lag, lag + 0.32, t)
          o.p = mix(hit, o.p, release)
          o.face = unit(sub(hit, o.p))
          o.heat = hot * (1.15 - 0.15 * (j % 3))
        })
      }
    }
    return { bodies: bodies.filter((o) => o.size > 0.001), bursts }
  }
}

// Cinematic radiation from exposed melt fades independently of the atmospheric layer.
export function scarRadiance(b: Body, time: number) {
  const scar = b.crater?.melt
  return scar
    ? scar.extent * Math.exp(-Math.max(0, time - scar.formed) / (DAY * (0.32 + 2.2 * scar.extent)))
    : 0
}
