import type { World } from './physics.ts'

export const levels = ['性能', '标准', '高精度', '科学实验'] as const
export type Precision = (typeof levels)[number]
// The last two constraints apply to SPH stability limits and weather respectively.
// Never exceed the fluid solver's own stability bound even in performance mode.
export const steps = {
  性能: { orbit: 0.018, crossing: 0.04, fluid: 1, weather: 21600 },
  标准: { orbit: 0.009, crossing: 0.04, fluid: 1, weather: 21600 },
  高精度: { orbit: 0.0025, crossing: 0.04, fluid: 0.4, weather: 5400 },
  科学实验: { orbit: 0.00125, crossing: 0.01, fluid: 0.2, weather: 2700 },
}
// Older saves use only the high bit. Write it as a fallback for the nearest legacy mode.
export function precision(w: World): Precision {
  return w.precision ?? (w.high ? '高精度' : '标准')
}
export function settings(level: Precision) {
  return { high: level === '高精度' || level === '科学实验', precision: level }
}
export const validPrecision = (w: World) =>
  typeof w.high === 'boolean' &&
  (w.precision === undefined || (levels.includes(w.precision) && settings(w.precision).high === w.high))
