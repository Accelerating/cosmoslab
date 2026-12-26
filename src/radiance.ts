import { scaleSpeed, type Hydro } from './hydro.ts'
import { smooth, type Burst } from './impactMotion.ts'
import { add, mul, zero, type Vec } from './vectors.ts'

// Reconstruct the luminous contact sheet from the saved SPH state alone.
// No renderer history or wall clock: scrubbing and loading a snapshot agree.
export function fluidFlash(h: Hydro, time: number): Burst | undefined {
  if (h.mode !== '行星碰撞' || h.mixed === undefined || time <= h.mixed) return
  const speed = scaleSpeed(h)
  const age = time - h.mixed
  const phase = (age * speed) / (3.25 * h.radius)
  if (phase >= 1) return
  const heat = h.dissipated / (h.mass * speed * speed)
  const strength = Math.sqrt(smooth(0.008, 0.34, heat))
  if (!strength) return
  let center = zero(),
    weight = 0,
    xx = 0,
    xy = 0,
    yy = 0
  for (const s of h.particles) {
    // Heat weighting locates the interface even on a grazing impact.
    const k = Math.min(1, s.heat / (speed * speed))
    center = add(center, mul(s.p, k))
    weight += k
    xx += s.p[0] * s.p[0] * k
    xy += s.p[0] * s.p[1] * k
    yy += s.p[1] * s.p[1] * k
  }
  if (!weight) return
  center = mul(center, 1 / weight)
  // The impact laboratory starts in the XY plane. Use the long axis of
  // the hot column as the tangent, with a soft bias for round distributions.
  xx = xx / weight - center[0] ** 2
  xy = xy / weight - center[0] * center[1]
  yy = yy / weight - center[1] ** 2
  const theta = 0.5 * Math.atan2(-2 * xy, yy - xx + 0.065 * h.radius ** 2)
  const normal: Vec = [Math.cos(theta), Math.sin(theta), 0]
  const tangent: Vec = [-normal[1], normal[0], 0]
  return {
    point: center,
    normal,
    tangent,
    phase,
    strength,
    radius: h.radius,
    seed: 321,
    obliquity: 0,
    fragments: [],
  }
}

// Local optical scatter, in screen space. Keep the sky and UI outside the
// luminous region untouched, even when the camera is very close.
export function scatter(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  light: number,
  blue = false,
  mask = 0,
) {
  const ratio = c.getTransform().a
  const r = Math.min(size, (Math.min(c.canvas.width, c.canvas.height) * 0.61) / ratio)
  if (
    light < 0.003 ||
    r < 6 ||
    mask >= r ||
    x < -1.46 * r ||
    y < -r ||
    x > c.canvas.width / ratio + 1.46 * r ||
    y > c.canvas.height / ratio + r
  )
    return
  c.save()
  c.translate(x, y)
  c.globalCompositeOperation = 'lighter'
  c.globalAlpha = Math.min(0.85, light)
  const bloom = c.createRadialGradient(0, 0, 0, 0, 0, r)
  if (mask) {
    bloom.addColorStop((mask * 0.96) / r, '#00000000')
    bloom.addColorStop(mask / r, '#fff2cdaf')
  } else bloom.addColorStop(0, '#fffde4')
  const stop = (a: number) => a + ((1 - a) * mask) / r
  bloom.addColorStop(stop(0.09), blue ? '#cef3ffb0' : '#ffdc93ba')
  bloom.addColorStop(stop(0.25), blue ? '#559aff74' : '#ff903b64')
  bloom.addColorStop(stop(0.55), blue ? '#274eff27' : '#e937191e')
  bloom.addColorStop(1, '#00000000')
  c.fillStyle = bloom
  c.fillRect(-r, -r, 2 * r, 2 * r)
  // Narrow lens response. Clip against the opaque centre of a black hole.
  if (mask) {
    c.beginPath()
    c.rect(-2 * r, -r, 4 * r, 2 * r)
    c.moveTo(mask, 0)
    c.arc(0, 0, mask, 0, Math.PI * 2)
    c.clip('evenodd')
  }
  c.scale(1.46, 0.04)
  const streak = c.createRadialGradient(0, 0, 0, 0, 0, r)
  streak.addColorStop(0, '#fffde9')
  streak.addColorStop(0.18, blue ? '#c8edffa2' : '#ffe7ad98')
  streak.addColorStop(0.47, blue ? '#71cbff43' : '#ff99323f')
  streak.addColorStop(1, '#00000000')
  c.fillStyle = streak
  c.fillRect(-r, -r, 2 * r, 2 * r)
  c.restore()
}
