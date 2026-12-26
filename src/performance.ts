export const qualities = ['省电', '均衡', '高清'] as const
export type Level = (typeof qualities)[number]
export type Picture = Level | '自动'
export const detail = {
  省电: { resolution: 0.8, segments: 64, belt: 550, fluid: 5, cloud: 5, strands: 2 },
  均衡: { resolution: 1.25, segments: 120, belt: 1200, fluid: 10, cloud: 12, strands: 4 },
  高清: { resolution: 2, segments: 200, belt: 1900, fluid: 18, cloud: 24, strands: 8 },
}
export type Preferences = {
  quality: Picture
  enhanced: boolean
  monitor: boolean
  muted: boolean
  volume: number
  cues: boolean
  eventsAudio: boolean
}
export const defaults: Preferences = {
  quality: '高清',
  enhanced: true,
  monitor: false,
  muted: true,
  volume: 45,
  cues: true,
  eventsAudio: true,
}
export const prefKey = 'star-orbit.device.v1'
export function preferences(raw: string | null): Preferences {
  const clean = { ...defaults }
  try {
    const data = JSON.parse(raw ?? '{}')
    if (data.quality === '自动' || qualities.includes(data.quality)) clean.quality = data.quality
    if (Number.isInteger(data.volume) && data.volume >= 0 && data.volume <= 100)
      clean.volume = data.volume
    for (const key of ['enhanced', 'muted', 'monitor', 'cues', 'eventsAudio'] as const)
      if (typeof data[key] === 'boolean') clean[key] = data[key]
  } catch {
    /* Storage may contain an incomplete or obsolete entry. */
  }
  return clean
}
export function loadPreferences() {
  try {
    return preferences(window.localStorage.getItem(prefKey))
  } catch {
    return { ...defaults }
  }
}
export function savePreferences(p: Preferences) {
  try {
    window.localStorage.setItem(prefKey, JSON.stringify(p))
  } catch {
    /* Private mode keeps settings in memory. */
  }
}
export function picture(p: Preferences, automatic: Level) {
  return p.quality === '自动' ? automatic : p.quality
}
// Use sustained delivered updates, never alter the integrator to hit a frame target.
export function governor() {
  let score = 0
  return (level: Level, fps: number) => {
    if (fps < 32) score = Math.min(0, score) - 1
    else if (fps >= 52) score = Math.max(0, score) + 1
    else score = 0
    const delta = score <= -2 ? -1 : score >= 6 ? 1 : 0
    if (!delta) return level
    score = 0
    return qualities[Math.max(0, Math.min(2, qualities.indexOf(level) + delta))]
  }
}
// Mutated only by the display and worker reply handlers. The HUD polls these
// counters so measuring a paused scene does not itself schedule more frames.
export const stats = { fps: 0, workerMs: 0, substeps: 0, batched: 0, calls: 0, visual: 0, ratio: 1 }
