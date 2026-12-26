import { projectImpact } from './projection'
import type { Disc } from './sky'
import { scatter } from './radiance'
import { stats } from './performance'
import { smooth, type Burst, scarRadiance } from './impactMotion'
import type { Plume } from './ejecta'
import { add, mul, cross, type Vec, type World, type Body } from './physics'
import { random } from './sky'
type Context = CanvasRenderingContext2D

export function effects(
  w: World,
  back: Context,
  front: Context,
  project: (p: Vec) => number[],
  scale: number,
  quality: boolean,
  bursts: Burst[],
  enhanced: boolean,
  fluid: boolean,
  discs: Disc[],
  rotate: (v: Vec) => Vec,
  markers: boolean,
) {
  back.save()
  front.save()
  const events = w.events
  let streams = 0
  for (let k = events.length - 1; k >= 0; k--) {
    const { encounter: c, t } = events[k]
    if (!c) continue
    const age = w.t - t,
      ring = c.stream
    if (ring && streams++ < 4) {
      const host = w.bodies.find((b) => b.id === ring.host)
      if (!host) continue
      const z0 = project(host.p)[2],
        normal = cross(ring.axis, ring.tangent)
      const rand = random(9137 + k)
      // Analytic circular tracers. Repeated samples from the same narrow bands
      // follow different mean motions and shear without affecting the solver.
      const size = Math.max(0.55, Math.min(1.6, (ring.radius * scale) / 195))
      stats.visual += quality ? 5200 : 1600
      for (let i = 0; i < (quality ? 5200 : 1600); i++) {
        const band = ((i % 13) - 6) / 6
        const dr = i % 3 ? band * 0.88 + (rand() - 0.5) * 0.088 : 2 * rand() - 1
        const r = ring.radius + dr * ring.width
        const theta = age * Math.sqrt(ring.mu / r ** 3) + (rand() - 0.5) * 0.022
        const pos = add(
          host.p,
          add(mul(ring.axis, r * Math.cos(theta)), mul(ring.tangent, r * Math.sin(theta))),
        )
        const [x, y, z] = project(add(pos, mul(normal, (rand() - 0.5) * ring.width * 0.065)))
        const ctx = z > z0 ? front : back
        const grain = (0.45 + rand() ** 3 * 1.4) * size
        ctx.fillStyle = i % 5 ? '#b4dfff8a' : '#effcffd9'
        ctx.fillRect(x, y, grain, grain)
      }
    }
  }
  const plumes: Plume[] = []
  for (const burst of bursts) {
    const { x, y, z, pixels } = projectImpact(burst, discs, scale, project, rotate, markers)
    if (pixels < 0.8 || burst.strength <= 0) continue
    const extent = pixels * 12
    if (
      x < -extent ||
      x > front.canvas.width + extent ||
      y < -extent ||
      y > front.canvas.height + extent
    )
      continue
    const plume = { ...burst, x, y, z, pixels, enhanced, fluid }
    plumes.push(plume)
    if (!fluid) illuminate(plume, back, front)
    if (enhanced) {
      const { phase: t, strength } = plume
      const pulse = smooth(0, 0.042, t) * (1 - smooth(0.068, 0.38, t))
      scatter(
        front,
        x,
        y,
        pixels * (1.3 + 2.3 * smooth(0, 0.32, t)),
        pulse * strength * (fluid ? 0.69 : 0.54),
      )
    }
  }
  back.restore()
  front.restore()
  return plumes
}

// Soft scattering around the incandescent sheet, with a brief white core.
// The mesh depth buffer handles the plume and individual rock particles.
function illuminate({ x, y, pixels: r, phase: t, strength }: Plume, back: Context, front: Context) {
  const rise = smooth(0, 0.033, t)
  const flash = rise * (1 - smooth(0.046, 0.24, t))
  const glow = rise * (1 - smooth(0.19, 0.84, t))
  for (const c of [back, front]) {
    c.globalCompositeOperation = 'lighter'
    const behind = c === back
    const width = r * (behind ? 2.3 + 4 * smooth(0, 0.55, t) : 0.27 + 3.45 * smooth(0, 0.29, t))
    c.globalAlpha = Math.min(1, strength * (behind ? glow : 0.82 * flash + 0.25 * glow))
    const g = c.createRadialGradient(x, y, 0, x, y, width)
    g.addColorStop(0, '#fffad8')
    g.addColorStop(0.11, '#ffe9a8ef')
    g.addColorStop(0.24, '#ffa043b5')
    g.addColorStop(0.5, '#fc4a1442')
    g.addColorStop(0.78, '#e0230b0d')
    g.addColorStop(1, '#dd190500')
    c.fillStyle = g
    c.fillRect(x - width, y - width, width * 2, width * 2)
  }
  if (flash > 0) {
    front.globalAlpha = Math.min(1, flash * strength)
    const w = r * (0.1 + 0.87 * smooth(0, 0.14, t))
    const core = front.createRadialGradient(x, y, 0, x, y, w)
    core.addColorStop(0, '#ffffff')
    core.addColorStop(0.25, '#fff8db')
    core.addColorStop(0.65, '#ff9f3650')
    core.addColorStop(1, '#ff621100')
    front.fillStyle = core
    front.fillRect(x - w, y - w, 2 * w, 2 * w)
  }
}

export function glowCrust(
  ctx: Context,
  b: Body,
  time: number,
  x: number,
  y: number,
  r: number,
  heat: number,
) {
  const strength = Math.min(1, heat * 0.75 + scarRadiance(b, time) * 0.64)
  if (strength < 0.02) return
  const reach = r * 1.85
  const g = ctx.createRadialGradient(x, y, 0.93 * r, x, y, reach)
  g.addColorStop(0, '#ffa041d9')
  g.addColorStop(0.1, '#ff6e2366')
  g.addColorStop(0.34, '#f84b161f')
  g.addColorStop(1, '#e31d0500')
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = strength
  ctx.fillStyle = g
  ctx.fillRect(x - reach, y - reach, 2 * reach, 2 * reach)
  ctx.restore()
}
