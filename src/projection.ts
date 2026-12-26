import type { Disc } from './sky'
import type { Burst } from './impactMotion.ts'
import { norm, sub, type Vec } from './vectors.ts'

// Only the magnified part of a marker may contract on a transit. For a
// compressed map the local separation can be much smaller than scale*d.
// Budget from the original radii so each pair is independent of draw order.
export function fitMarkers(discs: Disc[], scale: number) {
  const caps = discs.map((d) => d.r)
  for (let i = 0; i < discs.length; i++) {
    const a = discs[i]
    if (a.target || a.b.debris) continue
    for (let j = i + 1; j < discs.length; j++) {
      const b = discs[j]
      if (b.target || b.b.debris || a.pull?.host === b || b.pull?.host === a) continue
      const dx = a.x - b.x,
        dy = a.y - b.y
      const sum = a.r + b.r
      if (Math.abs(dx) > sum * 1.2 || Math.abs(dy) > sum * 1.2) continue
      const projected = Math.hypot(dx, dy)
      if (projected >= sum * 1.2) continue
      const gap = Math.hypot(projected, a.z - b.z)
      const distance = norm(sub(a.b.p, b.b.p))
      if (!(distance > 0)) continue
      const local = Math.min(scale, gap / distance)
      const ra = Math.min(a.r, a.b.r * local),
        rb = Math.min(b.r, b.b.r * local)
      const extra = sum - ra - rb
      if (extra <= 0) continue
      // Leave some breathing room at overview scale. When aligned along the
      // line of sight, retain small, depth-separated silhouettes for transits.
      const room = Math.max(projected * 0.92, Math.min(gap * 0.88, Math.min(sum * 0.21, 11)))
      const t = Math.max(0, Math.min(1, (room - ra - rb) / extra))
      caps[i] = Math.min(caps[i], ra + (a.r - ra) * t)
      caps[j] = Math.min(caps[j], rb + (b.r - rb) * t)
    }
  }
  discs.forEach((d, i) => {
    d.r = caps[i]
  })
}

// A real contact can be much smaller than one pixel. Anchor the spray to
// the rendered limb of the surviving body, never to a projected overlap.
export function projectImpact(
  burst: Burst,
  discs: Disc[],
  scale: number,
  project: (p: Vec) => number[],
  rotate: (v: Vec) => Vec,
  markers: boolean,
) {
  let [x, y, z] = project(burst.point)
  let pixels = Math.min(430, burst.radius * scale)
  if (markers && burst.contact) {
    const { host, face } = burst.contact
    const target = discs.find((d) => d.b.id === host)
    const size = Math.min(1, Math.cbrt(burst.radius / 6.371e6))
    const minimum = (4 + size * 24) * (burst.stellar ? 1.45 : 1)
    if (target && face) {
      const [nx, ny, nz] = rotate(face)
      x = target.x + nx * target.r
      y = target.y - ny * target.r
      z = target.z + nz * target.r
    }
    pixels = Math.max(pixels, minimum)
  }
  return { x, y, z, pixels }
}

// One pixels-per-metre value for all spheres, including edited and newly
// added bodies. The limiting distance is three-dimensional, so rotating
// through an eclipse does not resize the whole system.
export function fitRelative(discs: Disc[], scale: number, target: number, minimumRadius = 0) {
  const largest = discs.reduce((r, d) => Math.max(r, d.b.r), minimumRadius)
  if (!largest) return
  let multiplier = Math.max(scale, target / largest)
  for (let i = 0; i < discs.length; i++) {
    const a = discs[i]
    if (a.target) continue
    for (let j = 0; j < i; j++) {
      const b = discs[j]
      if (b.target) continue
      const size = a.b.r + b.b.r
      const dx = a.x - b.x,
        dy = a.y - b.y
      if (Math.abs(dx) > size * multiplier * 1.15 || Math.abs(dy) > size * multiplier * 1.15) continue
      const distance = norm(sub(a.b.p, b.b.p))
      if (distance <= 0) continue
      const separation = Math.hypot(dx, dy, a.z - b.z)
      // At contact remove only the extra magnification, preserving real
      // silhouettes in a close-up and the local map scale under compression.
      multiplier = Math.min(
        multiplier,
        Math.max((0.9 * separation) / size, Math.min(scale, separation / distance)),
      )
    }
  }
  for (const d of discs) {
    const physical = Math.min(scale, multiplier) * d.b.r
    const visual = physical + (multiplier * d.b.r - physical) * (d.marker ?? 1)
    d.r = Math.min(30000, visual * (d.size ?? 1))
  }
  return multiplier
}
