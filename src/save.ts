import { validPrecision } from './precision.ts'
import { lifeError, isNeutron } from './lifecycle.ts'
import { counts, parameters, type Cloud } from './matter.ts'
import { maxPoints, maxMarks, maxBranches, type Branch, type Journal, type Frame } from './journal.ts'
import { validStudy, type Study } from './stellar.ts'
import type { Encounter } from './encounters.ts'
import { weatherError } from './weather.ts'
import { interiorError } from './interior.ts'
import { climateError, initialClimate } from './climate.ts'
import { SUN, kinds, norm, schwarz, limit, type Body, type World } from './physics.ts'
import { scene, scenes, type Scene } from './scenes.ts'
export type Save = {
  journal?: Journal
  study?: Study
  version: 3
  scene: Scene
  world: World
  speed: number
}
export const validVec = (a: number[]) =>
  Array.isArray(a) && a.length === 3 && a.every((x) => Number.isFinite(x) && Math.abs(x) < 1e40)
const idok = (s: string) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s)
export function problem(b: Body, others: Body[], t = 0) {
  if (
    !b ||
    !idok(b.id) ||
    !kinds.includes(b.kind) ||
    typeof b.name !== 'string' ||
    !b.name.trim() ||
    b.name.length > 64
  )
    return '请检查名称和天体标识'
  if (!Number.isFinite(b.m) || b.m <= 0 || b.m > 1e50) return '质量必须为正数且在模拟范围内'
  if (!Number.isFinite(b.r) || b.r <= 0 || b.r > 1e30) return '半径必须为正数且在模拟范围内'
  const invalidLife = lifeError(b, t)
  if (invalidLife) return invalidLife
  if (b.kind === '黑洞' ? b.r !== schwarz(b.m) : !isNeutron(b) && b.r <= 100 * schwarz(b.m))
    return '尺寸与质量不符或过于致密，超出远场模型范围'
  if (!Number.isFinite(b.spin) || b.spin <= 0 || !validVec(b.axis) || !norm(b.axis))
    return '自转周期须为正，自转轴不能为零'
  if (!validVec(b.p) || !validVec(b.v) || typeof b.fixed !== 'boolean' || (b.fixed && norm(b.v)))
    return '请检查位置与速度，固定天体速度应为零'
  if (!/^#[0-9a-f]{6}$/i.test(b.color) || typeof b.glow !== 'boolean' || !Number.isSafeInteger(b.seed))
    return '外观参数无效'
  if (
    (b.proto !== undefined &&
      (!b.proto ||
        b.kind !== '恒星' ||
        !bounded(b.proto.born, 0, Number.MAX_VALUE) ||
        !Array.isArray(b.proto.angular) ||
        b.proto.angular.length !== 3 ||
        !b.proto.angular.every(Number.isFinite))) ||
    (b.shed !== undefined && !bounded(b.shed, 0, 1e50)) ||
    (b.disk !== undefined &&
      (!b.disk ||
        b.kind !== '黑洞' ||
        !validVec(b.disk.normal) ||
        !Array.isArray(b.disk.angular) ||
        b.disk.angular.length !== 3 ||
        !b.disk.angular.every(Number.isFinite) ||
        Math.abs(norm(b.disk.normal) - 1) > 1e-6 ||
        !bounded(b.disk.strength, 0, 1) ||
        !bounded(b.disk.time, 0, Number.MAX_VALUE) ||
        !bounded(b.disk.radius, Number.MIN_VALUE, 1e41) ||
        !bounded(b.disk.lifetime, Number.MIN_VALUE, Number.MAX_VALUE))) ||
    (b.debris !== undefined && typeof b.debris !== 'boolean') ||
    (b.strain !== undefined && !bounded(b.strain, 0, 1)) ||
    (b.crater !== undefined &&
      (!b.crater ||
        !validVec(b.crater.direction) ||
        !norm(b.crater.direction) ||
        !bounded(b.crater.size, 0, 1) ||
        (b.crater.melt !== undefined &&
          (!b.crater.melt ||
            !bounded(b.crater.melt.extent, 0, 1) ||
            !bounded(b.crater.melt.formed, 0, Number.MAX_VALUE)))))
  )
    return '碎块、潮汐或撞击痕迹无效'
  const climateIssue = climateError(b) || interiorError(b) || weatherError(b)
  if (climateIssue) return climateIssue
  for (const a of others) {
    if (a.id === b.id) return '标识重复'
    if (Math.hypot(...a.p.map((x, i) => x - b.p[i])) <= limit(a, b))
      return '与' + a.name + '重叠或接近致密天体边界'
  }
  return ''
}
function bounded(v: number, min: number, max: number) {
  return Number.isFinite(v) && v >= min && v <= max
}
function validCloud(c: Cloud, w: World) {
  const r = c?.recipe
  if (!r || !Array.isArray(c.particles) || !counts.includes(r.count) || c.particles.length > r.count)
    return false
  if (r.formation !== undefined && typeof r.formation !== 'boolean') return false
  if (r.formation) {
    if (!idok(c.starId!) || r.twin) return false
    const s = c.taken,
      star = w.bodies.find((b) => b?.id === c.starId),
      p = parameters(r)
    if (star && (!s || !star.proto)) return false
    if (
      s !== undefined &&
      (!s ||
        !Number.isInteger(s.gas) ||
        !Number.isInteger(s.dust) ||
        !bounded(s.gas, 8, p.gas) ||
        !bounded(s.dust, 0, p.dust) ||
        !bounded(s.initial, Number.MIN_VALUE, p.mass * 1.00000001) ||
        !bounded(s.last, star?.proto?.born ?? 0, w.t) ||
        (s.diskAt !== undefined && !bounded(s.diskAt, star?.proto?.born ?? 0, w.t)))
    )
      return false
    let previous = -1,
      gas = 0
    for (const particle of c.particles) {
      const id = particle?.tag
      if (id === undefined || !Number.isInteger(id) || id <= previous || id >= r.count) return false
      previous = id
      if (id < p.gas) gas++
    }
    if (gas + (s?.gas ?? 0) !== p.gas || c.particles.length - gas + (s?.dust ?? 0) !== p.dust)
      return false
  } else if (c.taken !== undefined || c.starId !== undefined || c.particles.length !== r.count)
    return false
  return (
    !!r &&
    counts.includes(r.count) &&
    (r.formation
      ? bounded(r.mass, 0.2, 2) && bounded(r.radius, 20, 150)
      : bounded(r.mass, 1, 30) && bounded(r.radius, 3, 30)) &&
    bounded(r.spin, -1.5, 1.5) &&
    bounded(r.temperature, 5, 300) &&
    bounded(r.dust, 0, 30) &&
    typeof r.twin === 'boolean' &&
    validVec(r.center) &&
    Array.isArray(c.particles) &&
    c.particles.every((b) => b && validVec(b.v) && validVec(b.p))
  )
}
function validFluid(w: World, name: Scene) {
  const c = w.hydro,
    x = w.experiment
  if (
    !c ||
    !x ||
    c.mode !== name ||
    !['行星碰撞', '潮汐解体', '黑洞吸积'].includes(name) ||
    !counts.includes(c.count) ||
    c.count !== x.resolution ||
    w.simple ||
    w.cloud ||
    !Array.isArray(c.particles) ||
    c.particles.length > c.count ||
    !bounded(c.dissipated, 0, 1e90) ||
    [c.mixed, c.stretched].some((t) => t !== undefined && !bounded(t, 0, w.t))
  )
    return false
  const model = scene(name, x),
    initial = model.hydro!
  if (
    (['mass', 'first', 'radius', 'sink', 'gap', 'h'] as const).some(
      (k) => Math.abs(c[k] - initial[k]) > 1e-12 * initial[k] || !Number.isFinite(c[k]),
    )
  )
    return false
  if (
    x.ids[0] === x.ids[1] ||
    w.bodies.length !== model.bodies.length ||
    (!w.bodies.length && c.particles.length !== c.count)
  )
    return false
  if (w.bodies.length) {
    const host = w.bodies[0],
      source = model.bodies[0]
    const expected = source.m + c.mass * (1 - c.particles.length / c.count)
    if (
      !host ||
      host.id !== x.ids[0] ||
      host.kind !== source.kind ||
      host.fixed ||
      host.life ||
      host.proto ||
      host.interior ||
      host.weather ||
      Math.abs(host.m - expected) > expected * 1e-11 ||
      (host.kind !== '黑洞' && host.r !== source.r)
    )
      return false
  }
  let last = -1
  for (const b of c.particles) {
    if (
      !b ||
      !Number.isInteger(b.tag) ||
      b.tag <= last ||
      b.tag >= c.count ||
      !validVec(b.p) ||
      !validVec(b.v) ||
      !bounded(b.k, 1e-8, 1e45) ||
      !bounded(b.heat, 0, 1e45)
    )
      return false
    last = b.tag
  }
  return true
}
function validEncounter(c: Encounter) {
  if (
    !c ||
    !['合并', '再聚集', '擦碰', '破碎', '潮汐解体'].includes(c.kind) ||
    !Array.isArray(c.parents) ||
    !c.parents.length ||
    !c.parents.every((n) => typeof n === 'string' && n.length <= 64) ||
    !Array.isArray(c.masses) ||
    c.masses.length !== c.parents.length ||
    !c.masses.every((v) => Number.isFinite(v) && v > 0) ||
    !Array.isArray(c.products) ||
    !c.products.length ||
    !c.products.every(idok) ||
    !validVec(c.origin) ||
    !validVec(c.velocity) ||
    !bounded(c.angle, 0, 90) ||
    ![c.speed, c.heat, c.radius].every((v) => Number.isFinite(v) && v >= 0) ||
    !(c.radius > 0) ||
    (c.limited !== undefined && typeof c.limited !== 'boolean')
  )
    return false
  const hit = c.contact
  if (
    hit !== undefined &&
    (!hit ||
      !validVec(hit.point) ||
      !validVec(hit.normal) ||
      Math.abs(norm(hit.normal) - 1) > 1e-6 ||
      !bounded(hit.size, 0, c.radius))
  )
    return false
  const a = c.stream
  return (
    a === undefined ||
    !!(
      a &&
      c.kind === '潮汐解体' &&
      idok(a.host) &&
      validVec(a.axis) &&
      validVec(a.tangent) &&
      [a.radius, a.width, a.mu].every((v) => Number.isFinite(v) && v > 0) &&
      a.width < a.radius
    )
  )
}
export function validate(s: Save | (Omit<Save, 'version'> & { version: 1 | 2 })): Save {
  if (
    !s ||
    (s.version !== 1 && s.version !== 2 && s.version !== 3) ||
    !scenes.includes(s.scene) ||
    !Number.isFinite(s.speed) ||
    s.speed <= 0 ||
    s.speed > 1e17
  )
    throw Error('无法识别的存档版本或流速')
  if (s.study !== undefined && !validStudy(s.study)) throw Error('观测参数无效')
  const w = s.world
  if (
    !w ||
    !Array.isArray(w.bodies) ||
    !Array.isArray(w.events) ||
    !Number.isFinite(w.t) ||
    w.t < 0 ||
    typeof w.god !== 'boolean' ||
    !validPrecision(w)
  )
    throw Error('模拟数据无效')
  if (s.version === 1) {
    return validate({
      ...s,
      version: 2,
      world: { ...w, bodies: w.bodies.map((b) => ({ ...b, ...initialClimate(b.kind, b.seed) })) },
    })
  }
  if (s.version === 2) return validate({ ...s, version: 3, world: { ...w, simple: true } })
  if (w.cloud !== undefined && !validCloud(w.cloud, w)) throw Error('物质云参数或粒子数据无效')
  const x = w.experiment
  if (
    (w.simple !== undefined && typeof w.simple !== 'boolean') ||
    (w.limit !== undefined && ![16, 32, 64].includes(w.limit)) ||
    (x !== undefined &&
      (!x ||
        (x.donor !== undefined && !['恒星', '气态行星'].includes(x.donor)) ||
        !Array.isArray(x.ids) ||
        x.ids.length !== 2 ||
        !x.ids.every(idok) ||
        !bounded(x.speed, 1, 4) ||
        !bounded(x.angle, 0, 80) ||
        !bounded(x.distance, 0.6, 1.4)))
  )
    throw Error('碰撞设置或实验参数无效')
  if ((w.hydro !== undefined || x?.resolution !== undefined) && !validFluid(w, s.scene))
    throw Error('流体实验参数、捕获质量或粒子数据无效')
  const checked: Body[] = []
  for (const b of w.bodies) {
    const issue = problem(b, checked, w.t)
    if (b?.proto && b.proto.born > w.t) throw Error('原恒星形成时刻无效')
    if (b?.disk && b.disk.time > w.t) throw Error('吸积时间无效')
    if (b?.crater?.melt && b.crater.melt.formed > w.t) throw Error('撞击时间无效')
    if (issue || (!w.god && b.fixed)) throw Error(issue || '自然模式不能固定天体')
    checked.push(b)
  }
  for (const e of w.events)
    if (
      !e ||
      !Number.isFinite(e.t) ||
      e.t < 0 ||
      e.t > w.t ||
      typeof e.text !== 'string' ||
      (e.subjects !== undefined &&
        (!Array.isArray(e.subjects) ||
          !e.subjects.every(
            (o) => o && idok(o.id) && typeof o.name === 'string' && o.name.length <= 64,
          ))) ||
      (e.detail !== undefined &&
        (!Array.isArray(e.detail) ||
          !e.detail.every((line) => typeof line === 'string' && line.length < 512))) ||
      (e.fluid !== undefined && typeof e.fluid !== 'boolean') ||
      (e.intervention !== undefined && typeof e.intervention !== 'boolean') ||
      (e.from !== undefined && (!Array.isArray(e.from) || !e.from.every(idok))) ||
      (e.to !== undefined && !idok(e.to)) ||
      (e.encounter !== undefined && (!validEncounter(e.encounter) || !e.from?.length || !e.to)) ||
      (e.stage !== undefined &&
        !['红巨星', '红超巨星', '核心坍缩', '外层抛射', '中子星', '白矮星', '黑洞'].includes(e.stage)) ||
      (e.ejection !== undefined &&
        (!e.ejection ||
          !bounded(e.ejection.mass, 1, 35 * SUN) ||
          ![e.ejection.angular, e.ejection.momentum].every(
            (vec) => Array.isArray(vec) && vec.length === 3 && vec.every(Number.isFinite),
          ))) ||
      (e.loss !== undefined && !Number.isFinite(e.loss))
    )
      throw Error('事件数据无效')
  if (s.journal !== undefined) validateJournal(s.journal, w, s.scene)
  return { ...s, version: 3 }
}
export async function database(mode: 'list' | 'create' | 'write' | 'read', key = '', data?: Save) {
  return new Promise<string[] | Save>((resolve, reject) => {
    const req = indexedDB.open('orbit-worlds', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('saves')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      try {
        const tx = db.transaction(
          'saves',
          mode === 'write' || mode === 'create' ? 'readwrite' : 'readonly',
        )
        const store = tx.objectStore('saves')
        // Add checks for duplicate names atomically, even across browser tabs.
        const result =
          mode === 'create'
            ? store.add(data, key)
            : mode === 'write'
              ? store.put(data, key)
              : mode === 'read'
                ? store.get(key)
                : store.getAllKeys()
        tx.oncomplete = () => resolve(result.result)
        tx.onabort = () => reject(tx.error)
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}

function validateJournal(j: Journal, world: World, scene: Scene) {
  const fail = () => {
    throw Error('实验记录、快照或分支无效')
  }
  if (!j || !j.current || !Array.isArray(j.others) || j.others.length >= maxBranches) fail()
  const names = new Set<string>()
  function frame(f: Frame) {
    if (!f) fail()
    validate({ version: 3, scene, world: f.world, speed: f.speed })
    return f.world.t
  }
  function branch(b: Branch, t: number) {
    if (
      !b ||
      typeof b.name !== 'string' ||
      !b.name.trim() ||
      b.name.length > 32 ||
      names.has(b.name) ||
      typeof b.origin !== 'string' ||
      b.origin.length > 128 ||
      !Array.isArray(b.points) ||
      !b.points.length ||
      b.points.length > maxPoints ||
      !Array.isArray(b.marks) ||
      b.marks.length > maxMarks
    )
      fail()
    names.add(b.name)
    const start = frame(b.start)
    if (start > t || b.points[0]?.t !== start) fail()
    if (b.prior !== undefined && !bounded(frame(b.prior), start, t)) fail()
    for (const mark of b.marks) {
      if (
        !bounded(frame(mark), start, t) ||
        typeof mark.label !== 'string' ||
        mark.label.length > 48 ||
        !mark.label.trim()
      )
        fail()
    }
    let last = start
    const triple = (v: number[]) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
    for (const p of b.points) {
      if (
        !p ||
        !bounded(p.t, last, t) ||
        !p.positions ||
        typeof p.positions !== 'object' ||
        Array.isArray(p.positions) ||
        !Object.entries(p.positions).every(([id, v]) => idok(id) && validVec(v)) ||
        !Number.isFinite(p.mass) ||
        p.mass < 0 ||
        !Number.isFinite(p.energy) ||
        !triple(p.angular) ||
        !triple(p.momentum) ||
        !triple(p.scale) ||
        p.scale.some((n) => n < 0) ||
        typeof p.fixed !== 'boolean' ||
        typeof p.feeding !== 'boolean'
      )
        fail()
      last = p.t
    }
  }
  branch(j.current, world.t)
  for (const b of j.others) branch(b, frame(b?.head))
}
