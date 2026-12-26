import type { Body } from './physics'
import { luminosity } from './thermal'
import { fieldAt, limits, probePoint, type FieldModel, type FieldOptions } from './gravity'
import { norm, sub, type Vec } from './vectors'

const stops = [
  [10, 18, 49],
  [25, 56, 129],
  [18, 142, 177],
  [68, 222, 197],
  [254, 184, 75],
  [240, 80, 49],
]
function color(t: number) {
  const p = Math.max(0, Math.min(1, t)) * (stops.length - 1),
    i = Math.min(stops.length - 2, Math.floor(p))
  return stops[i].map((x, j) => x + (stops[i + 1][j] - x) * (p - i))
}
const palette = Array.from({ length: 256 }, (_, i) => color(i / 255))
function arrow(c: CanvasRenderingContext2D, x: number, y: number, u: number, v: number, length: number) {
  const k = length / Math.hypot(u, v)
  if (!Number.isFinite(k)) return
  const dx = u * k,
    dy = v * k
  c.moveTo(x, y)
  c.lineTo(x + dx, y + dy)
  c.lineTo(x + 0.7 * dx + 0.19 * dy, y + 0.7 * dy - 0.19 * dx)
  c.moveTo(x + dx, y + dy)
  c.lineTo(x + 0.7 * dx - 0.19 * dy, y + 0.7 * dy + 0.19 * dx)
}
type View = { width: number; height: number; scale: number; project: (v: Vec) => number[] }
// Cache the raster and contours separately from the moving probe.
export function fieldRenderer() {
  const grid = document.createElement('canvas'),
    layer = document.createElement('canvas')
  let lastModel: FieldModel | undefined,
    lastKey = ''
  return (target: CanvasRenderingContext2D, m: FieldModel, s: FieldOptions, view: View) => {
    const { width, height, scale, project } = view
    const [x, y] = project(m.center)
    const dpr = target.getTransform().a
    const key = [width, height, dpr, x, y, scale, s.layer, s.contours, s.arrows].join('/')
    if (lastModel !== m || key !== lastKey) {
      if (layer.width !== target.canvas.width || layer.height !== target.canvas.height) {
        layer.width = target.canvas.width
        layer.height = target.canvas.height
      }
      const ctx = layer.getContext('2d')!
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)
      drawField(ctx, grid, m, s, view)
      lastModel = m
      lastKey = key
    }
    target.drawImage(layer, 0, 0, width, height)
  }
}
function drawField(
  c: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  m: FieldModel,
  s: FieldOptions,
  { width, height, scale, project }: View,
) {
  if (!m.mass) return
  const [ox, oy] = project(m.center)
  const [low, high] = limits(m, s.layer)
  const log = Math.log(high / low)
  const spacing = Math.max(5, Math.sqrt((width * height * Math.max(1, m.sources.length)) / 2400000))
  const nx = Math.ceil(width / spacing) + 1,
    ny = Math.ceil(height / spacing) + 1
  if (canvas.width !== nx || canvas.height !== ny) {
    canvas.width = nx
    canvas.height = ny
  }
  const ctx = canvas.getContext('2d')!,
    image = ctx.createImageData(nx, ny)
  const grid = new Float32Array(nx * ny)
  const at = (x: number, y: number) =>
    fieldAt(m, m.center[0] + (x - ox) / scale, m.center[1] + (oy - y) / scale, 0)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const g = at(i * spacing, j * spacing),
        ix = j * nx + i
      const value = s.layer === '加速度' ? g.strength : -g.potential
      const t = Math.log(Math.max(1e-8, value / low)) / log
      grid[ix] = g.excluded ? NaN : t
      if (g.excluded) continue
      const [red, green, blue] = palette[Math.round(255 * Math.min(1, Math.max(0, t)))]
      image.data.set([red, green, blue, Math.min(198, 90 + Math.max(0, t) * 113)], 4 * ix)
    }
  ctx.putImageData(image, 0, 0)
  c.save()
  c.drawImage(canvas, -spacing / 2, -spacing / 2, nx * spacing, ny * spacing)
  // Interpolate level crossings instead of drawing rings around individual masses.
  if (s.contours) {
    c.lineWidth = 0.9
    c.strokeStyle = '#beefff6e'
    c.beginPath()
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const k = j * nx + i,
          a = grid[k],
          b = grid[k + 1],
          d = grid[k + nx],
          e = grid[k + nx + 1]
        const start = Math.max(1, Math.floor(Math.min(a, b, d, e) * 12) + 1)
        const end = Math.min(11, Math.floor(Math.max(a, b, d, e) * 12))
        for (let l = start; l <= end; l++) {
          const t = l / 12,
            x = i * spacing,
            y = j * spacing
          const pts: number[][] = []
          if (a < t !== b < t) pts.push([x + (spacing * (t - a)) / (b - a), y])
          if (b < t !== e < t) pts.push([x + spacing, y + (spacing * (t - b)) / (e - b)])
          if (e < t !== d < t) pts.push([x + (spacing * (t - d)) / (e - d), y + spacing])
          if (d < t !== a < t) pts.push([x, y + (spacing * (t - a)) / (d - a)])
          if (pts.length === 4 && a + b + d + e < 4 * t === a < t) pts.push(pts.shift()!)
          for (let r = 0; r < pts.length; r += 2) {
            c.moveTo(pts[r][0], pts[r][1])
            c.lineTo(pts[r + 1][0], pts[r + 1][1])
          }
        }
      }
    c.stroke()
  }
  if (s.arrows) {
    c.lineWidth = 1.25
    c.lineJoin = 'round'
    c.strokeStyle = '#defaffaf'
    c.beginPath()
    const pitch = width < 760 ? 38 : 47
    for (let y = 20; y < height; y += pitch)
      for (let x = 21; x < width; x += pitch) {
        const g = at(x, y)
        if (!g.excluded)
          arrow(
            c,
            x,
            y,
            g.ax,
            -g.ay,
            Math.min(22, 6 + 4 * Math.log1p(Math.hypot(g.ax, g.ay) / m.base.加速度)),
          )
      }
    c.stroke()
  }
  c.restore()
}

export function drawMarkers(
  c: CanvasRenderingContext2D,
  m: FieldModel,
  opt: FieldOptions,
  { project }: View,
  bodyCount: number,
) {
  if (!m.mass) return
  c.save()
  if (opt.velocities) {
    let max = 0
    const bodies = m.sources.slice(0, bodyCount)
    for (const b of bodies) max = Math.max(max, norm(sub(b.v, m.velocity)))
    c.beginPath()
    c.strokeStyle = '#ffce78'
    c.lineWidth = 2
    for (const b of bodies) {
      const [x, y] = project(b.p),
        [u, v] = sub(b.v, m.velocity)
      if (max) arrow(c, x, y, u, -v, (78 * Math.hypot(u, v)) / max)
    }
    c.stroke()
  }
  function mark(p: Vec, label: string, color: string, r: number) {
    const [x, y] = project(p)
    c.beginPath()
    c.strokeStyle = color
    c.lineWidth = 1.6
    c.arc(x, y, r, 0, Math.PI * 2)
    c.moveTo(x - r - 5, y)
    c.lineTo(x + r + 5, y)
    c.moveTo(x, y - r - 5)
    c.lineTo(x, y + r + 5)
    c.shadowColor = '#00142b'
    c.shadowBlur = 4
    c.stroke()
    c.font = 'bold 12px system-ui'
    c.textAlign = 'left'
    c.fillStyle = color
    c.fillText(label, x + r + 6, y - 8)
  }
  if (opt.barycenter) mark(m.center, '质心', '#fff2b3', 7)
  mark(probePoint(m, opt), opt.pinned ? '已固定' : '探针', '#f5feff', 11)
  c.restore()
}

// The anti-stellar tail is only an annotation of incident flux.
export function cometTail(
  c: CanvasRenderingContext2D,
  b: Body,
  bodies: Body[],
  x: number,
  y: number,
  r: number,
  project: View['project'],
) {
  let flux = 0,
    star: Body | undefined
  for (const s of bodies) {
    if (s.kind !== '恒星') continue
    const f = luminosity(s) / (4 * Math.PI * norm(sub(b.p, s.p)) ** 2)
    if (f > flux) {
      flux = f
      star = s
    }
  }
  if (!star || flux < 1) return
  const [sx, sy] = project(star.p)
  const power = Math.min(1, Math.sqrt(flux / 1000))
  const length = 36 + power * 104
  c.save()
  c.translate(x, y)
  c.rotate(Math.atan2(y - sy, x - sx))
  c.globalCompositeOperation = 'lighter'
  for (const [spread, hue] of [
    [0.13, '104,210,255'],
    [0.038, '190,245,255'],
  ] as const) {
    const light = c.createLinearGradient(0, 0, length, 0)
    light.addColorStop(0, 'rgba(' + hue + ',.75)')
    light.addColorStop(0.32, 'rgba(' + hue + ',.21)')
    light.addColorStop(1, 'rgba(' + hue + ',0)')
    c.fillStyle = light
    c.globalAlpha = 0.25 + 0.75 * power
    c.beginPath()
    c.moveTo(0, -r * 0.55)
    c.lineTo(length, -length * spread)
    c.lineTo(length, length * spread)
    c.lineTo(0, r * 0.55)
    c.fill()
  }
  c.restore()
}
