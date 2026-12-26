import type { World } from './physics.ts'
import type { Preferences } from './performance.ts'

export const sounds = ['撞击', '撕裂', '吸积', '超新星'] as const
type Effect = (typeof sounds)[number]
type Sound = Effect | '播放' | '暂停'
type Cue = { kind: Effect; power: number }
// Only compare two successive live integration states, never replay a journal.
export function eventCue(before: World, after: World): Cue | undefined {
  const events = after.events.slice(before.events.length)
  if (events.some((e) => e.ejection && (e.stage === '中子星' || e.stage === '黑洞')))
    return { kind: '超新星', power: 1 }
  let power = 0,
    tear = !!after.hydro?.stretched && !before.hydro?.stretched
  for (const e of events) {
    const hit = e.encounter
    if (!hit || hit.kind === '再聚集') continue
    if (hit.kind === '潮汐解体') tear = true
    else power = Math.max(power, Math.min(1, 0.22 + 0.14 * Math.log1p(hit.speed / 1000)))
  }
  if (power || (!before.hydro?.mixed && after.hydro?.mixed))
    return { kind: '撞击', power: power || 0.82 }
  if (tear) return { kind: '撕裂', power: 0.85 }
  if (
    (before.hydro && after.hydro && after.hydro.particles.length < before.hydro.particles.length) ||
    (!before.cloud?.taken && after.cloud?.taken) ||
    (events.length &&
      after.bodies.some((b) => b.disk && !before.bodies.find((a) => a.id === b.id)?.disk))
  )
    return { kind: '吸积', power: 0.75 }
}

// Non-musical sonification. Short synthesized transients share a single
// gain bus, with an immediate fade on mute and a limiter for overlapping hits.
export function soundEngine() {
  let ctx: AudioContext | undefined, master: GainNode | undefined, noise: AudioBuffer | undefined
  let last = -Infinity
  const active = new Set<AudioScheduledSourceNode>()
  function stop() {
    for (const node of active) node.stop()
    active.clear()
    last = -Infinity
  }
  function prepare(device: Preferences) {
    try {
      return connect(device)
    } catch {
      // Audio can be unavailable even when the browser exposes the constructor.
      return false
    }
  }
  function connect(device: Preferences) {
    if (device.muted || !device.volume || document.hidden) {
      if (master) master.gain.value = 0
      stop()
      return false
    }
    if (!window.AudioContext) return false
    if (!ctx || !master || !noise) {
      ctx = new window.AudioContext()
      master = ctx.createGain()
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.value = -12
      limiter.ratio.value = 8
      master.connect(limiter).connect(ctx.destination)
      noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 2.5), ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    }
    master.gain.value = device.volume / 100
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    return true
  }
  function play(device: Preferences, kind: Sound, power = 1, preview = false) {
    const ui = kind === '播放' || kind === '暂停'
    if (ui ? !device.cues : !device.eventsAudio) return false
    if (!prepare(device) || !ctx || !master) return false
    const audio = ctx,
      bus = master,
      now = audio.currentTime
    if (!ui && !preview && now - last < (kind === '吸积' ? 0.8 : 0.16)) return false
    if (!ui && !preview) last = now
    if (preview) stop()
    const layer = (
      random: boolean,
      from: number,
      to: number,
      amplitude: number,
      duration: number,
      attack: number,
      delay = 0,
    ) => {
      const gain = audio.createGain(),
        start = now + delay
      const src = random ? audio.createBufferSource() : audio.createOscillator()
      let frequency: AudioParam
      if ('buffer' in src) {
        src.buffer = noise!
        const filter = audio.createBiquadFilter()
        filter.type = 'bandpass'
        filter.Q.value = 0.8
        frequency = filter.frequency
        src.connect(filter).connect(gain)
      } else {
        frequency = src.frequency
        src.connect(gain)
      }
      frequency.setValueAtTime(from, start)
      frequency.exponentialRampToValueAtTime(to, start + duration * 0.78)
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(amplitude * power, start + attack)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
      gain.connect(bus)
      active.add(src)
      src.onended = () => {
        active.delete(src)
        src.disconnect()
        gain.disconnect()
      }
      src.start(start)
      src.stop(start + duration + 0.01)
    }
    if (ui) layer(false, kind === '播放' ? 390 : 480, kind === '播放' ? 680 : 240, 0.11, 0.14, 0.008)
    else if (kind === '撕裂') {
      layer(true, 180, 3200, 0.7, 1.3, 0.29)
      layer(true, 2800, 160, 0.44, 1, 0.03, 0.24)
      layer(false, 116, 48, 0.14, 0.92, 0.19)
    } else if (kind === '吸积') {
      layer(true, 1700, 90, 0.62, 1.55, 0.32)
      layer(false, 55, 235, 0.17, 1.1, 0.34)
    } else {
      const nova = kind === '超新星',
        duration = nova ? 2.45 : 1.15
      layer(true, 3900, 360, 0.54, duration * 0.29, 0.004)
      layer(true, 490, 48, 0.95, duration, 0.04, 0.02)
      layer(false, 158, 31, 0.42, duration * 0.7, 0.009)
      if (nova) layer(true, 1550, 85, 0.75, 2, 0.13, 0.26)
    }
    return true
  }
  return {
    play,
    prepare,
    stop,
    close() {
      stop()
      void ctx?.close()
      ctx = undefined
      master = undefined
      noise = undefined
      last = -Infinity
    },
  }
}
export const sound = soundEngine()
