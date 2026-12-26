export type Vec = [number, number, number]
export const G = 6.6743e-11,
  AU = 149597870700,
  DAY = 86400,
  SUN = 1.98847e30,
  EARTH = 5.9722e24
export const zero = (): Vec => [0, 0, 0]
export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k]
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
export const norm = (a: Vec) => Math.sqrt(dot(a, a))
export const unit = (a: Vec) => mul(a, 1 / (norm(a) || 1))
export const schwarz = (m: number) => (2 * G * m) / 299792458 ** 2
export const volume = (r: number) => (4 * Math.PI * r ** 3) / 3
