// Schwarzschild null geodesic in its orbital plane, u = Rs / r.
// Incoming parallel rays start at infinity with du/dφ = Rs / b.
// The table stores inverse radius until capture or escape, and final angle.
// Quadratic sampling on either side of the shadow resolves higher images.
import { critical } from './stellar.ts'
export const columns = 241,
  rows = 1536,
  extent = 42
export const angleStep = Math.PI / 80
export function impactAt(row: number) {
  const q = (2 * row) / (rows - 1) - 1
  return critical + q * Math.abs(q) * (q < 0 ? critical : extent - critical)
}
export function traceRay(b: number, values?: Float32Array, offset = 0) {
  if (b <= 0) return 0
  let u = 0,
    v = 1 / b
  const h = angleStep
  const acc = (x: number) => x * (1.5 * x - 1)
  for (let j = 1; j < columns; j++) {
    const a1 = acc(u),
      v2 = v + (h * a1) / 2,
      a2 = acc(u + (h * v) / 2),
      v3 = v + (h * a2) / 2,
      a3 = acc(u + (h * v2) / 2)
    const v4 = v + h * a3,
      a4 = acc(u + h * v3)
    const next = u + (h * (v + 2 * v2 + 2 * v3 + v4)) / 6
    v += (h * (a1 + 2 * a2 + 2 * a3 + a4)) / 6
    if (next >= 1) return 0
    if (next <= 0) return h * (j - 1 + u / (u - next))
    if (values) values[offset + j] = next
    u = next
  }
  return 0
}
export function rayTable() {
  const data = new Float32Array(columns * rows)
  for (let i = 0; i < rows; i++) {
    const offset = i * columns
    data[offset] = traceRay(impactAt(i), data, offset)
  }
  return data
}
