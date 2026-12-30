import {
  createGalaxy,
  dt,
  galaxyFrame,
  maxTime,
  separation,
  stepGalaxy,
  type Galaxy,
  type GalaxyRecipe,
} from './galaxy.ts'
let galaxy: Galaxy | undefined,
  closest = Infinity
type Command =
  | { type: 'init'; recipe: GalaxyRecipe; generation: number }
  | { type: 'advance'; steps: number; generation: number }
let generation = 0
self.onmessage = ({ data }: MessageEvent<Command>) => {
  const started = performance.now()
  if (data.type === 'init') {
    galaxy = createGalaxy(data.recipe)
    generation = data.generation
    closest = separation(galaxy)
  } else {
    if (!galaxy || data.generation !== generation) return
    const n = Math.max(0, Math.min(24, Math.floor(data.steps)))
    for (let i = 0; i < n && galaxy.t < maxTime; i++) {
      stepGalaxy(galaxy, dt)
      closest = Math.min(closest, separation(galaxy))
    }
  }
  const frame = galaxyFrame(galaxy, closest, performance.now() - started)
  self.postMessage({ generation, frame }, { transfer: [frame.positions.buffer as ArrayBuffer] })
}
