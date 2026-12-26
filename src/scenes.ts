import { bodyId } from './identity.ts'
import { resolveFluid } from './hydro.ts'
import { stellarBody, lifeSpeed } from './lifecycle.ts'
import { lifetime } from './stellar.ts'
import { makeWeather, weatherReport } from './weather.ts'
import { makeCloud, cold, nursery } from './matter.ts'
import { lobeFraction } from './accretion.ts'
import { tide } from './encounters.ts'
import { initialClimate, composition } from './climate.ts'
import {
  AU,
  G,
  volume,
  DAY,
  EARTH,
  SUN,
  add,
  mul,
  zero,
  orbitVelocity,
  schwarz,
  sub,
  type Kind,
  type Body,
  type World,
} from './physics.ts'
export const scenes = [
  '太阳系',
  '恒星一生',
  '气候实验',
  '星云实验',
  '恒星诞生',
  '空白宇宙',
  '地月系统',
  '双星',
  '双系统交会',
  '冰海实验',
  '行星碰撞',
  '潮汐解体',
  '黑洞吸积',
] as const
export type Scene = (typeof scenes)[number]
// Mean radii (km), mass (kg), approximate orbital scale (AU), illustrative phases (deg).
// JPL Solar System Dynamics, Planetary Physical Parameters and Approximate Positions.
export const planets: [string, number, number, number, number, string, number][] = [
  ['水星', 2439.4, 3.301e23, 0.3871, 199, '#b6a99c', 58.646],
  ['金星', 6051.8, 4.8673e24, 0.7233, 133, '#efb772', -243],
  ['地球', 6371, EARTH, 1, -39, '#4799ec', 0.99727],
  ['火星', 3389.5, 6.4169e23, 1.5237, 15, '#de7147', 1.026],
  ['木星', 69911, 1.89813e27, 5.2029, 161, '#e1b189', 0.4135],
  ['土星', 58232, 5.6832e26, 9.5367, 47, '#eaca91', 0.444],
  ['天王星', 25362, 8.6811e25, 19.189, 229, '#87d9e3', -0.718],
  ['海王星', 24622, 1.02409e26, 30.07, -29, '#497deb', 0.671],
]
export function template(kind: Kind, seed = 0): Body {
  const [m, r, color] = (
    {
      恒星: [SUN, 696340000, '#ffae42'],
      行星: [EARTH, 6371000, '#4799ec'],
      卫星: [7.342e22, 1737400, '#b7b9c0'],
      小行星: [1e16, 12000, '#a89081'],
      彗星: [volume(4500) * 570, 4500, '#a6edff'],
      黑洞: [5 * SUN, schwarz(5 * SUN), '#f39852'],
    } satisfies Record<Kind, [number, number, string]>
  )[kind]
  return {
    ...initialClimate(kind, seed),
    id: bodyId(),
    kind,
    name: '新' + kind,
    m,
    r,
    color,
    glow: kind === '恒星',
    seed,
    p: zero(),
    v: zero(),
    axis: [0, 0, 1],
    spin: DAY,
    fixed: false,
  }
}
export function pair(a: Body, b: Body, d: number) {
  const f = b.m / (a.m + b.m)
  a.p = [-d * f, 0, 0]
  b.p = [d * (1 - f), 0, 0]
  const v = orbitVelocity(b, a)
  a.v = mul(v, -f)
  b.v = mul(v, 1 - f)
  return [a, b]
}
export const defaults = { speed: 2.6, angle: 12, distance: 0.72 }
export const lab = (name: Scene) => name === '行星碰撞' || name === '潮汐解体' || name === '黑洞吸积'
export const defaultSpeed = (name: Scene) =>
  name === '恒星一生'
    ? lifeSpeed(12)
    : name === '气候实验'
      ? DAY * 10
      : name === '星云实验' || name === '恒星诞生'
        ? DAY * 3650
        : lab(name)
          ? 600
          : name === '冰海实验'
            ? DAY * 30
            : DAY
export function lifeScene(mass = 12, ratio = 0.96): World {
  const star = stellarBody({ ...template('恒星'), name: '烁星' }, mass, ratio * lifetime(mass), 0)
  return { t: 0, bodies: [star], events: [], high: false, god: false }
}
export function scene(
  name: Scene,
  params: typeof defaults & { donor?: '恒星' | '气态行星'; resolution?: number } = defaults,
): World {
  const w: World = { t: 0, bodies: [], events: [], high: false, god: false }
  const sun = { ...template('恒星'), name: '太阳', spin: 25 * DAY }
  const planet = { ...template('行星', 3), name: '地球' }
  if (name === '恒星一生') return lifeScene()
  if (name === '恒星诞生') w.cloud = makeCloud(nursery)
  if (name === '星云实验') w.cloud = makeCloud(cold)
  if (name === '太阳系') {
    w.bodies = [
      sun,
      ...planets.map(([name, r, m, d, phase, color, days], i) => {
        const angle = (phase * Math.PI) / 180
        const b: Body = {
          ...template('行星', i + 1),
          name,
          r: r * 1000,
          m,
          color,
          p: [Math.cos(angle) * d * AU, Math.sin(angle) * d * AU, 0],
          spin: Math.abs(days) * DAY,
          axis: [0, 0, Math.sign(days)],
        }
        b.v = orbitVelocity(b, sun)
        return b
      }),
    ]
    const mass = w.bodies.reduce((s, b) => s + b.m, 0)
    for (const key of ['p', 'v'] as const) {
      const center = w.bodies.reduce((s, b) => add(s, mul(b[key], b.m / mass)), zero())
      for (const b of w.bodies) b[key] = sub(b[key], center)
    }
  }
  if (name === '地月系统')
    w.bodies = pair(planet, { ...template('卫星'), name: '月球', spin: 27.32 * DAY }, 384400000)
  if (name === '双星')
    w.bodies = pair(
      { ...sun, name: '主星' },
      { ...template('恒星', 12), name: '伴星', m: 0.75 * SUN, color: '#97caff' },
      AU * 2,
    )
  if (name === '双系统交会') {
    for (const side of [-1, 1]) {
      const sys = pair(
        {
          ...template('恒星'),
          name: side < 0 ? '恒星 A' : '恒星 B',
          color: side < 0 ? '#ffae42' : '#9fcbff',
        },
        {
          ...template('行星', side < 0 ? 3 : 4),
          name: side < 0 ? '行星 A' : '行星 B',
          color: side < 0 ? '#4799ec' : '#d97442',
        },
        AU,
      )
      for (const b of sys) {
        b.p = add(mul(b.p, side), [side * 4 * AU, side * 1.3 * AU, 0])
        b.v = add(mul(b.v, side), [-side * 13000, 0, 0])
      }
      w.bodies.push(...sys)
    }
  }
  if (name === '气候实验') {
    const tilt = (23.44 * Math.PI) / 180
    const world: Body = {
      ...planet,
      name: '岚星',
      axis: [0, Math.sin(tilt), Math.cos(tilt)],
      color: '#4799ec',
      surface: {
        ...planet.surface!,
        albedo: 0.2,
        greenhouse: 0.34,
        mix: composition(0.32, 4e-8),
        terrain: 714,
      },
    }
    world.weather = makeWeather(
      world,
      undefined,
      (lat) => 301 - 47 * Math.sin((lat * Math.PI) / 180) ** 2,
    )
    world.surface!.temperature = weatherReport(world).temperature
    w.bodies = pair({ ...sun, name: '曜星' }, world, AU)
  }
  if (name === '冰海实验') {
    const world = {
      ...planet,
      name: '沧海',
      surface: {
        ...planet.surface!,
        temperature: 248,
        mix: composition(0.32, 2e-8),
        albedo: 0.23,
        pressure: 101325,
        greenhouse: 0.39,
        terrain: 714,
      },
    }
    w.bodies = pair({ ...sun, name: '曦星', stellarK: 6500 }, world, AU)
  }
  if (name === '行星碰撞') {
    const a = { ...planet, name: '澜星' },
      b = { ...template('行星', 4), name: '赤岩', color: '#de7147' }
    const contact = a.r + b.r,
      d = contact * 3.5,
      mu = G * (a.m + b.m)
    const speed = params.speed * Math.sqrt((2 * mu) / contact)
    // Integrals of the incoming two-body orbit evaluated at first contact.
    const transverse = ((speed * contact) / d) * Math.sin((params.angle * Math.PI) / 180)
    const inward = Math.sqrt(speed ** 2 - 2 * mu * (1 / contact - 1 / d) - transverse ** 2)
    w.bodies = pair(a, b, d)
    a.v = mul([-inward, transverse, 0], -b.m / (a.m + b.m))
    b.v = mul([-inward, transverse, 0], a.m / (a.m + b.m))
  }
  if (name === '潮汐解体') {
    const host = { ...template('行星', 8), name: '靛海', m: 1.02409e26, r: 24622000, color: '#497deb' }
    const moon = {
      ...template('卫星'),
      name: '霜月',
      m: volume(800000) * 1100,
      r: 800000,
      color: '#afdeff',
    }
    moon.surface = { ...moon.surface!, mix: composition(0.02, 0.95), temperature: 130, pressure: 700 }
    w.bodies = pair(host, moon, tide(moon, host).radius * params.distance)
  }
  if (name === '黑洞吸积') {
    const gas = params.donor === '气态行星'
    const donor = gas
      ? {
          ...template('行星', 5),
          m: 5.6e27,
          r: 1.13e8,
          glow: true,
          name: '蓝焰',
          color: '#69c7ff',
          spin: 36000,
        }
      : { ...sun, name: '曦星' }
    const m = (gas ? 3 : 12) * SUN
    const hole = { ...template('黑洞'), m, r: schwarz(m), name: '黑洞' }
    const d = (1.13 * donor.r) / lobeFraction(donor, hole)
    w.bodies = pair(hole, donor, d)
    for (const b of w.bodies) b.v = [-0.27 * b.v[1], (gas ? 0.73 : 0.78) * b.v[1], 0]
  }
  if (lab(name)) w.experiment = { ...params, ids: w.bodies.map((b) => b.id) }
  if (params.resolution && (name === '行星碰撞' || name === '潮汐解体' || name === '黑洞吸积'))
    resolveFluid(w, name, params.resolution)
  return w
}
