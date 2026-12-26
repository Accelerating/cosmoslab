import { useEffect, useRef, type PointerEvent } from 'react'
import type { Profile } from './interior'
import { random } from './sky'

// Orthographic projection of the equirectangular atlas on the uncut hemisphere.
function globe(canvas: HTMLCanvasElement, name: string) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  let closed = false
  function atlas(file: string) {
    return new Promise<Uint8ClampedArray | undefined>((resolve) => {
      const image = new Image()
      image.onerror = () => resolve(undefined)
      image.onload = () => {
        if (closed) return resolve(undefined)
        const temp = document.createElement('canvas')
        temp.width = 2048
        temp.height = 1024
        const c = temp.getContext('2d')!
        c.drawImage(image, 0, 0, 2048, 1024)
        resolve(c.getImageData(0, 0, 2048, 1024).data)
      }
      image.src = './maps/' + file + '.jpg'
    })
  }
  Promise.all([atlas(name), name === 'earth_daymap' ? atlas('earth_clouds') : undefined]).then(
    ([map, cloud]) => {
      if (!map || closed) return
      const size = canvas.width
      const pixels = ctx.createImageData(size, size)
      for (let row = 0; row < size; row++)
        for (let col = 0; col < size / 2; col++) {
          const x = ((col + 0.5) * 2) / size - 1,
            y = 1 - ((row + 0.5) * 2) / size
          if (x * x + y * y > 1) continue
          const z = Math.sqrt(1 - x * x - y * y)
          const lat = Math.asin(y * Math.cos(0.2) + z * Math.sin(0.2))
          const lon = Math.atan2(x, z * Math.cos(0.2) - y * Math.sin(0.2)) + 1.24
          const offset =
            4 *
            (Math.floor(1024 * (0.5 - lat / Math.PI)) * 2048 +
              (Math.floor(2048 * (0.5 + lon / (2 * Math.PI))) % 2048))
          const light = 0.14 + 1.03 * Math.max(0, 0.46 * z + 0.72 * y - 0.52 * x) ** 0.7
          const air = (1 - z) ** 3
          const index = 4 * (row * size + col)
          for (let k = 0; k < 3; k++) {
            const haze = cloud ? [60, 150, 245][k] : [55, 55, 56][k]
            const cover = (cloud?.[offset] ?? 0) / 270
            pixels.data[index + k] = (map[offset + k] * (1 - cover) + 255 * cover) * light + haze * air
          }
          pixels.data[index + 3] = 255
        }
      ctx.putImageData(pixels, 0, 0)
    },
  )
  return () => {
    closed = true
  }
}

// A fixed field of warped noise gives each rock band a mineral texture.
// It is generated once, independently of the physical radial colour scale.
function grain(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const rand = random(215)
  const grid = Float32Array.from({ length: 65536 }, () => rand() - 0.5)
  function noise(x: number, y: number) {
    const i = Math.floor(x),
      j = Math.floor(y)
    const at = (a: number, b: number) => grid[(a & 255) + ((b & 255) << 8)]
    const u = x - i,
      v = y - j
    return (
      (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) +
      (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
    )
  }
  const size = canvas.width
  const pixels = ctx.createImageData(size, size)
  for (let row = 0; row < size; row++)
    for (let col = size / 2; col < size; col++) {
      const x = ((col + 0.5) * 2) / size - 1,
        y = ((row + 0.5) * 2) / size - 1
      const r = Math.hypot(x, y)
      if (r > 1) continue
      const u = Math.atan2(y, x) * 3,
        v = r * 19
      const warp = 3 * noise(2 * u, v / 3) + 2 * noise(u * 4, v / 1.5)
      let n = 0
      for (let f = 1; f <= 32; f *= 2) n += noise((u + warp * 0.4) * f, (v + warp) * f) / Math.sqrt(f)
      const value = 128 + 110 * n + 34 * (rand() - 0.5)
      const idx = 4 * (row * size + col)
      pixels.data[idx] = pixels.data[idx + 1] = pixels.data[idx + 2] = value
      pixels.data[idx + 3] = 255
    }
  ctx.putImageData(pixels, 0, 0)
}
function section(canvas: HTMLCanvasElement, p: Profile) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const r = canvas.width / 2
  const gradient = ctx.createRadialGradient(r, r, 0, r, r, r)
  const cold = [
    [156, 104, 70],
    [87, 50, 48],
    [68, 79, 99],
  ]
  const hot = [
    [255, 237, 149],
    [254, 121, 42],
    [214, 92, 44],
  ]
  for (const [j, l] of p.layers.entries()) {
    const count = Math.ceil((l.hi - l.lo) * 160)
    for (let k = 0; k <= count; k++) {
      const x = l.lo + ((l.hi - l.lo) * k) / count
      const { melt, temperature } = p.probe(Math.max(l.lo, x - 1e-9))
      const t = Math.min(1, temperature / (j === 0 ? 5850 : 4600))
      const shade = cold[j].map((v, c) =>
        Math.round(
          v + (hot[j][c] - v) * t + melt * [92, 57, 16][c] + (j === 0 ? 25 * (1 - k / count) : 0),
        ),
      )
      gradient.addColorStop(Math.min(1, x), 'rgb(' + shade.join(',') + ')')
    }
  }
  ctx.fillStyle = gradient
  ctx.fillRect(r, 0, r, 2 * r)
  for (const [j, l] of p.layers.entries()) {
    ctx.beginPath()
    ctx.arc(r, r, l.hi * r, -Math.PI / 2, Math.PI / 2)
    ctx.lineWidth = j === 0 ? 3 : 1.5
    ctx.strokeStyle = j === 0 ? '#ffe7a5aa' : '#f3cfaa99'
    ctx.stroke()
  }
}
export function Cutaway({
  name,
  p,
  x,
  move,
}: {
  name: string
  p: Profile
  x: number
  move: (x: number) => void
}) {
  const skin = useRef<HTMLCanvasElement>(null)
  const rocks = useRef<HTMLCanvasElement>(null)
  const material = useRef<HTMLCanvasElement>(null)
  useEffect(() => globe(skin.current!, name), [name])
  useEffect(() => grain(rocks.current!), [])
  useEffect(() => section(material.current!, p), [p])
  function point(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    move(
      Math.min(
        1,
        Math.hypot(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          ((e.clientY - rect.top) / rect.height) * 2 - 1,
        ),
      ),
    )
  }
  return (
    <div
      className="slice-disc"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        point(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e)
      }}
      role="img"
      aria-label="天体剖面，点击或拖动定位深度"
    >
      <canvas ref={skin} width="1024" height="1024" />
      <canvas ref={material} width="1024" height="1024" />
      <canvas ref={rocks} width="768" height="768" />
      <svg viewBox="-105 -105 210 210" fill="none">
        <circle r="104" stroke="#bde2ff66" strokeWidth=".9" strokeDasharray=".32 2.95" />
        <path d="M0 -100V100" stroke="#ffe1aa70" strokeWidth=".45" />
        <path d="M0 0H100" stroke="#241002aa" strokeWidth="1.1" />
        <path d="M0 0H100" stroke="#fff8eb" strokeWidth=".42" strokeDasharray="1.5 1.5" />
        <circle r={x * 100} stroke="#fff" strokeWidth=".5" opacity=".5" />
        <circle cx={x * 100} r="4.6" stroke="#fff" strokeWidth=".8" fill="#151b2a" />
        <circle cx={x * 100} r="2.1" fill="#fff" />
      </svg>
    </div>
  )
}
