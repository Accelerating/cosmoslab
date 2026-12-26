import { eps2 as fluidSoftening, sampleMass } from './hydro.ts'
import { inertia } from './interior.ts'
import { remaining } from './matter.ts'
import type { Body, Entry, World } from './physics.ts'
import { G, add, cross, dot, mul, norm, sub, unit, zero, type Vec } from './vectors.ts'

export type Reading = {
  t: number
  positions: Record<string, Vec>
  mass: number
  momentum: Vec
  angular: Vec
  energy: number
  scale: [number, number, number]
  fixed: boolean
  feeding: boolean
}
export type Frame = { world: World; speed: number }
export type Mark = Frame & { label: string }
export type Branch = {
  name: string
  origin: string
  points: Reading[]
  start: Frame
  prior?: Frame
  marks: Mark[]
}
export type Archived = Branch & { head: Frame }
export type Journal = { current: Branch; others: Archived[] }
export const maxPoints = 640,
  maxMarks = 12,
  maxBranches = 8
export const measures = ['总质量', '线动量', '角动量', '轨道机械能'] as const
export const units = ['kg', 'kg·m/s', 'kg·m²/s', 'J']

// Use sums of magnitudes for normalization. The barycentric total can be zero.
export function reading(w: World): Reading {
  let mass = 0,
    momentum = zero(),
    angular = zero(),
    kinetic = 0,
    potential = 0,
    pScale = 0,
    lScale = 0
  for (const [i, b] of w.bodies.entries()) {
    mass += b.m
    const p = mul(b.v, b.m)
    momentum = add(momentum, p)
    pScale += norm(p)
    const orbital = cross(b.p, p)
    const internal =
      b.kind === '黑洞'
        ? (b.disk?.angular ?? zero())
        : add(b.proto?.angular ?? zero(), mul(unit(b.axis), (2 * Math.PI * inertia(b)) / b.spin))
    angular = add(angular, add(orbital, internal))
    lScale += norm(orbital) + norm(internal)
    kinetic += 0.5 * dot(p, b.v)
    for (let j = 0; j < i; j++) {
      const other = w.bodies[j]
      potential -= (G * b.m * other.m) / norm(sub(b.p, other.p))
    }
  }
  // Escaped mass retains its centre-of-mass momentum and the angular
  // momentum shed at collapse. It no longer exerts a resolved force.
  for (const { ejection: e } of w.events)
    if (e) {
      mass += e.mass
      momentum = add(momentum, e.momentum)
      angular = add(angular, e.angular)
      pScale += norm(e.momentum)
      lScale += norm(e.angular)
    }
  if (w.cloud || w.hydro) {
    const { gas, gasMass, dustMass, eps2 } = w.hydro
      ? { gas: w.hydro.count, gasMass: sampleMass(w.hydro), dustMass: 0, eps2: fluidSoftening(w.hydro) }
      : remaining(w.cloud!)
    const particles = (w.hydro ?? w.cloud!).particles
    const particleMass = (i: number) => (i < gas ? gasMass : dustMass)
    for (const [i, b] of particles.entries()) {
      const m = particleMass(i),
        p = mul(b.v, m),
        orbital = cross(b.p, p)
      mass += m
      momentum = add(momentum, p)
      angular = add(angular, orbital)
      pScale += norm(p)
      lScale += norm(orbital)
      kinetic += 0.5 * dot(p, b.v)
      for (let j = 0; j < i; j++) {
        const d = sub(b.p, particles[j].p)
        potential -= (G * m * particleMass(j)) / Math.sqrt(dot(d, d) + eps2)
      }
      for (const other of w.bodies) {
        const d = sub(b.p, other.p)
        potential -= (G * m * other.m) / Math.sqrt(dot(d, d) + (w.hydro ? 0 : eps2))
      }
    }
  }
  return {
    t: w.t,
    positions: Object.fromEntries(w.bodies.map((b) => [b.id, [...b.p] as Vec])),
    mass,
    momentum,
    angular,
    energy: kinetic + potential,
    scale: [pScale, lScale, kinetic - potential],
    fixed: w.bodies.some((b) => b.fixed),
    feeding: w.bodies.some((b) => b.disk?.time === w.t),
  }
}
export function values(r: Reading) {
  return [r.mass, norm(r.momentum), norm(r.angular), r.energy]
}
export function differences(a: Reading, b: Reading) {
  return [
    b.mass - a.mass,
    norm(sub(b.momentum, a.momentum)),
    norm(sub(b.angular, a.angular)),
    b.energy - a.energy,
  ]
}
export function begin(w: World, speed: number, name = '主线', origin = '场景起点'): Journal {
  return {
    current: {
      name,
      origin,
      start: { world: structuredClone(w), speed },
      points: [reading(w)],
      marks: [],
    },
    others: [],
  }
}
export function record(book: Journal, w: World, interval: number, prior?: Frame): Journal {
  const { current } = book
  let points = current.points
  const prev = points.at(-1)!
  if (!prior && w.t - prev.t < interval) return book
  // Reduce old samples, retaining the original baseline and a dense recent tail.
  if (points.length >= maxPoints) points = points.filter((_, i) => i >= maxPoints / 2 || i % 2 === 0)
  if (prior && prev.t < prior.world.t) {
    points = [...points, reading(prior.world)]
    if (points.length === maxPoints) points.splice(1, 1)
  }
  return {
    ...book,
    current: {
      ...current,
      points: [...points, reading(w)],
      ...(prior ? { prior: structuredClone(prior) } : {}),
    },
  }
}
export function pin(book: Journal, frame: Frame, label: string): Journal {
  const { current } = book.current.points.at(-1)!.t < frame.world.t ? record(book, frame.world, 0) : book
  if (current.marks.length >= maxMarks) throw Error('快照已满')
  return {
    ...book,
    current: { ...current, marks: [{ ...structuredClone(frame), label }, ...current.marks] },
  }
}
export function fork(book: Journal, head: Frame, source: Mark, name: string): Journal {
  if (
    book.others.length + 1 >= maxBranches ||
    !name.trim() ||
    name.length > 32 ||
    [book.current, ...book.others].some((b) => b.name === name)
  )
    throw Error('分支名称重复或已达上限')
  const next = begin(source.world, source.speed, name, book.current.name + ' · ' + source.label)
  return { ...next, others: [{ ...book.current, head: structuredClone(head) }, ...book.others] }
}
export function swap(book: Journal, frame: Frame, branch: Archived) {
  const { head, ...current } = branch
  return {
    frame: structuredClone(head),
    book: {
      current,
      others: [
        { ...book.current, head: structuredClone(frame) },
        ...book.others.filter((o) => o !== branch),
      ],
    },
  }
}

const num = (n: number) => Number(n.toPrecision(7)).toString()
export function edits(a: Body | undefined, b: Body) {
  const result: string[] = []
  const item = (key: string, before: unknown, after: unknown, unit = '') => {
    if (before === after) return
    const print = (x: unknown) =>
      typeof x === 'number' ? num(x) : typeof x === 'boolean' ? (x ? '是' : '否') : String(x)
    result.push(key + '　' + (a ? print(before) + ' → ' : '') + print(after) + unit)
  }
  if (a) item('名称', a.name, b.name)
  item('质量', a?.m, b.m, ' kg')
  item('半径', a?.r, b.r, ' m')
  for (const [k, label, u] of [
    ['p', '位置', ' m'],
    ['v', '速度', ' m/s'],
    ['axis', '自转轴', ''],
  ] as const)
    item(label, a?.[k].map(num).join(', '), b[k].map(num).join(', '), u)
  item('周期', a?.spin, b.spin, ' s')
  item('固定', a?.fixed, b.fixed)
  item('发光', a?.glow, b.glow)
  item('颜色', a?.color, b.color)
  item('温度', a?.stellarK ?? a?.surface?.temperature, b.stellarK ?? b.surface?.temperature, ' K')
  if (a?.life || b.life) {
    item('恒星演化', !!a?.life, !!b.life)
    item('初始质量', a?.life?.initial ?? '—', b.life?.initial ?? '—', ' M☉')
    item('诞生时刻', a?.life?.born ?? '—', b.life?.born ?? '—', ' s')
  }
  if (a?.weather || b.weather) {
    item('纬带气候', !!a?.weather, !!b.weather)
    item('热交换', a?.weather?.mixing ?? '—', b.weather?.mixing ?? '—', ' W/(m²·K)')
    item('降水时间尺度', a?.weather?.hours ?? '—', b.weather?.hours ?? '—', ' h')
  }
  if (a?.interior || b.interior) {
    item('内部结构', a?.interior ? '三层' : '均质', b.interior ? '三层' : '均质')
    const describe = (body?: Body) => {
      const i = body?.interior
      return i
        ? [i.crust * 100, i.coreDensity, i.crustDensity, i.centerK, i.mantleK, i.crustK]
            .map(num)
            .join(' / ')
        : '—'
    }
    item('外壳岩石份额 (%) / 核幔、壳幔密度比 / 中心、核幔、壳底温度 (K)', describe(a), describe(b))
  }
  if (b.surface) {
    item('气压', a?.surface?.pressure, b.surface.pressure, ' Pa')
    item('反照率', a?.surface?.albedo, b.surface.albedo)
    item('温室系数', a?.surface?.greenhouse, b.surface.greenhouse)
    item('地形', a?.surface?.terrain, b.surface.terrain)
    const mix = (body?: Body) => body?.surface?.mix
    const pct = (body?: Body) => {
      const m = mix(body)
      return m && [m.rock, m.iron, m.water, m.hydrogen, m.helium].map((f) => num(100 * f)).join(' / ')
    }
    item('岩石 / 铁 / 水 / 氢 / 氦', pct(a), pct(b), ' %')
  }
  return result
}
export function subjects(bs: Body[]) {
  return bs.map(({ id, name }) => ({ id, name }))
}
export function catalog(w: World, start: World) {
  const names = new Map<string, string>()
  for (const b of start.bodies) names.set(b.id, b.name)
  for (const e of w.events) {
    e.subjects?.forEach(({ id, name }) => names.set(id, name))
    e.from?.forEach((id, i) => {
      if (e.encounter?.parents[i]) names.set(id, e.encounter.parents[i])
    })
  }
  for (const b of w.bodies) names.set(b.id, b.name)
  return names
}
// Trace product ancestry backwards, without treating a fly-by as a merger.
export function lineage(events: Entry[], id: string) {
  const ids = new Set([id])
  return [...events].reverse().filter((e) => {
    if (!id) return true
    const made = e.encounter?.products.some((k) => ids.has(k)) || !!(e.to && ids.has(e.to))
    if (made && e.encounter?.kind !== '擦碰') e.from?.forEach((k) => ids.add(k))
    return made || e.subjects?.some((b) => ids.has(b.id)) || e.from?.some((k) => ids.has(k))
  })
}

export function trace(branch: Branch, head: World, id: string, ref: string, start: number) {
  const points = branch.points
  const list = points.at(-1)!.t === head.t ? points : [...points, reading(head)]
  return list
    .filter((r) => r.t >= start)
    .map((r) => {
      const target = r.positions[id],
        anchor = ref ? r.positions[ref] : zero()
      return target && anchor ? sub(target, anchor) : undefined
    })
}
