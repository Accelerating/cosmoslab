import { eventCue, sound } from './sound'
import { loadPreferences, savePreferences, stats, type Preferences, type Level } from './performance'
import { generate, preset, type Recipe as BatchRecipe, type Batch } from './batch'
import { initialField, type FieldOptions } from './gravity'
import { YEAR } from './lifecycle'
import { makeWeather, weatherIssue } from './weather.ts'
import { cloudBoundary, cold, makeCloud, type Cloud, type Recipe } from './matter.ts'
import {
  begin,
  record,
  edits,
  subjects,
  fork,
  swap,
  type Journal,
  type Frame,
  type Mark,
  type Archived,
} from './journal.ts'
import { type Mode, type Study, progressAt, defaultStudy } from './stellar.ts'
import { create } from 'zustand'
import {
  orbitalMu,
  SUN,
  DAY,
  limit,
  AU,
  add,
  zero,
  sub,
  norm,
  snapshot,
  orbitVelocity,
  type Body,
  type Track,
  type World,
} from './physics.ts'
import { scene, type Scene } from './scenes.ts'
import { problem, type Save } from './save.ts'

export type Draft = {
  b: Body
  isNew: boolean
  ref: string
  mode: '手动' | '静止' | '继承' | '入轨' | '发射'
  tilt: number
  reverse: boolean
  resume: boolean
  climate: boolean
  interior?: boolean
}
export type Panel =
  | ''
  | '添加'
  | '引力场'
  | '实验库'
  | '天体'
  | '查看'
  | '编辑'
  | '设置'
  | '存档'
  | '场景'
  | '事件'
  | '帮助'
  | '视图'
  | '速度'
type State = {
  field: FieldOptions
  batch?: Batch
  journal: Journal
  notebook?: '守恒曲线' | '演化档案' | '分支对比'
  until?: number
  observing?: Mode
  galaxy?: boolean
  study?: Study
  w: World
  sceneName: Scene
  panel: Panel
  workerError?: boolean
  running: boolean
  speed: number
  actual: number
  dirty: boolean
  environment: boolean
  weatherMap: number
  probeBelt: number
  selected: string
  ref: string
  follow: string
  history: Track[]
  forecast: Track[]
  reason: string
  cloudDraft?: Cloud
  draft: Draft | null
  notice: string
  look: '电影' | '真实观测' | '科学'
  labels: boolean
  sizing?: '等比大小' | '示意比例' | '真实比例'
  paths: boolean
  device: Preferences
  autoLevel: Level
  cloudPanel: boolean
  foldLab: boolean
  hidden: boolean
  camera: { action: 'group' | 'home' | 'zoom' | 'center' | 'disk'; value: number }
  file: string
}
const initial = scene('太阳系')
export const useGame = create<State>(() => ({
  w: initial,
  journal: begin(initial, DAY),
  field: initialField,
  sceneName: '太阳系',
  running: false,
  dirty: false,
  panel: '',
  speed: DAY,
  actual: 0,
  weatherMap: 0,
  probeBelt: 8,
  environment: false,
  selected: '',
  ref: '',
  follow: '',
  history: [],
  forecast: [],
  reason: '',
  draft: null,
  notice: '',
  look: '电影',
  labels: true,

  paths: true,
  device: loadPreferences(),
  autoLevel: '高清',
  cloudPanel: false,
  foldLab: false,
  hidden: false,
  camera: { action: 'home', value: 0 },
  file: '',
}))
export function sizeMode(s: State) {
  return (
    s.sizing ??
    (['太阳系', '空白宇宙', '地月系统', '双星', '双系统交会'].includes(s.sceneName) && !s.w.cloud
      ? '等比大小'
      : '示意比例')
  )
}
export const get = useGame.getState,
  set = useGame.setState
export function configureDevice(patch: Partial<Preferences>) {
  const device = { ...get().device, ...patch }
  set({ device })
  savePreferences(device)
}
let noticeTimer: number
export function tell(notice: string) {
  clearTimeout(noticeTimer)
  set({ notice })
  noticeTimer = window.setTimeout(() => set({ notice: '' }), 4500)
}
export const byId = (w: World, id: string) => w.bodies.find((b) => b.id === id)
export function reference(w: World, b: Body) {
  return w.bodies.filter((a) => a.id !== b.id).sort((a, c) => c.m - a.m)[0]
}
export function select(b?: Body, center = false) {
  if (get().draft) return
  set({
    environment: false,
    selected: b?.id || '',
    panel: b ? '查看' : '',
    ref: b ? reference(get().w, b)?.id || '' : '',
    forecast: [],
    follow: center && b ? b.id : '',
    ...(center ? { camera: { action: 'center', value: 0 } } : {}),
  })
}
export function inspectClimate(b: Body) {
  if (!b.surface && !b.stellarK) return
  set({
    selected: b.id,
    follow: b.id,
    environment: true,
    weatherMap: 0,
    probeBelt: 8,
    panel: '查看',
    camera: { action: 'center', value: 0 },
  })
}
export function home() {
  set({ environment: false, camera: { action: 'home', value: 0 }, follow: '' })
}
export function load(s: Save, file = '') {
  const w = s.world
  stats.fps = stats.workerMs = stats.substeps = 0
  sound.stop()
  set({
    w,
    cloudDraft: undefined,
    speed: s.speed,
    sceneName: s.scene,
    batch: undefined,
    field: initialField,
    study: s.study,
    journal: s.journal ?? begin(w, s.speed, '主线', w.t ? '载入时刻' : '场景起点'),
    notebook: undefined,
    until: undefined,
    observing: undefined,
    cloudPanel: false,
    foldLab: false,
    environment: false,
    selected: '',
    panel: '',
    history: [],
    draft: null,
    forecast: [],
    ref: '',
    running: false,
    actual: 0,
    dirty: false,
    file,
    notice: '',
  })
  home()
  if (w.hydro?.mode === '潮汐解体') set({ follow: w.experiment!.ids[1] })
  if (s.scene === '冰海实验' || s.scene === '气候实验') {
    const target = w.bodies.find((b) => b.surface)
    if (target) {
      set({ history: [snapshot(w, true)] })
      inspectClimate(target)
    }
  }
}
export function saveData(): Save {
  const { w, speed, sceneName, study, journal } = get()
  return { version: 3, scene: sceneName, speed, world: w, journal, ...(study ? { study } : {}) }
}
export function frame(): Frame {
  const { w, speed } = get()
  return { world: w, speed }
}
export function change(
  w: World,
  text: string,
  affected: Body[] = [],
  detail: string[] = [],
  keepHistory = false,
) {
  const s = get()
  w = {
    ...w,
    events: [...w.events, { t: w.t, text, intervention: true, subjects: subjects(affected), detail }],
  }
  set({
    w,
    journal: record(s.journal, w, 0, frame()),
    dirty: true,
    forecast: [],
    history: keepHistory ? s.history : [],
  })
}
export function remove(b: Body) {
  const { w } = get()
  change(
    { ...w, bodies: w.bodies.filter((a) => a.id !== b.id) },
    '删除 ' + b.name,
    [b],
    edits(undefined, b),
  )
  select()
}
export function openInterior(b: Body) {
  openEditor(b)
  updateDraft({ interior: true })
}
export function openEditor(b: Body, isNew = false) {
  const { w, selected, ref, running } = get()
  if (w.hydro) return tell('流体实验使用固定初值。切换至快速模拟后可编辑天体。')
  const anchor = isNew ? byId(w, selected) || reference(w, b) : byId(w, ref)
  b = structuredClone(b)
  b.strain = 0
  if (isNew) {
    delete b.proto
    delete b.disk
    delete b.shed
    b.debris = false
    b.fixed = false
    const distance = anchor
      ? Math.max(
          (anchor.r + b.r) * 5,
          1.5 * limit(anchor, b),
          anchor.kind === '恒星' ? AU : anchor.kind === '黑洞' ? AU : anchor.r * 10,
        )
      : 0
    b.p = add(anchor?.p || zero(), [distance, 0, 0])
    if (anchor && w.bodies.some((a) => norm(sub(b.p, a.p)) <= limit(a, b))) {
      const clear = w.bodies.reduce(
        (d, a) => Math.max(d, a.p[0] - anchor.p[0] + 1.5 * limit(a, b)),
        distance,
      )
      b.p = add(anchor.p, [clear, 0, 0])
    }
    b.v = anchor ? orbitVelocity(b, anchor) : zero()
  }
  set({
    running: false,
    panel: '编辑',
    draft: {
      b,
      isNew,
      ref: anchor?.id || '',
      mode: isNew && anchor ? '入轨' : '手动',
      tilt: 0,
      reverse: false,
      resume: running,
      climate: get().environment && !isNew,
    },
    forecast: [],
  })
}
export function updateDraft(patch: Partial<Draft>, fields: Partial<Body> = {}) {
  const s = get(),
    old = s.draft
  if (!old) return
  const d = { ...old, ...patch, b: { ...old.b, ...fields } }
  const next = d.b.surface,
    prev = old.b.surface
  if (
    d.b.weather &&
    next &&
    prev &&
    !weatherIssue(d.b) &&
    (d.b.m !== old.b.m ||
      d.b.r !== old.b.r ||
      next.mix !== prev.mix ||
      next.temperature !== prev.temperature ||
      next.pressure !== prev.pressure)
  ) {
    d.b.weather = makeWeather(d.b, d.b.weather)
    d.b.surface = { ...next, progress: 0 }
  }
  const a = byId(s.w, d.ref)
  if (d.b.fixed || d.mode === '静止') d.b.v = zero()
  else if (a && d.mode === '入轨')
    d.b.v = orbitVelocity(d.b, a, (d.tilt * Math.PI) / 180, d.reverse ? -1 : 1)
  else if (d.mode === '继承') d.b.v = a?.v || zero()
  set({ draft: d, forecast: [] })
}
export function candidate(s: State) {
  if (s.batch) return { ...s.w, bodies: [...s.w.bodies, ...s.batch.added] }
  if (s.cloudDraft) return { ...s.w, cloud: s.cloudDraft }
  if (!s.draft) return s.w
  const b = s.draft.b
  return {
    ...s.w,
    bodies: s.draft.isNew ? [...s.w.bodies, b] : s.w.bodies.map((a) => (a.id === b.id ? b : a)),
  }
}
export function draftError(d: Draft, w: World) {
  return (
    problem(
      d.b,
      w.bodies.filter((b) => d.isNew || d.b.id !== b.id),
      w.t,
    ) || (w.cloud ? cloudBoundary(w.cloud, [d.b]) : '')
  )
}
export function finish(commit = false) {
  const s = get(),
    d = s.draft
  if (!d) return
  if (commit) {
    const err = draftError(d, s.w)
    if (err) return tell(err)
    const before = byId(s.w, d.b.id)
    const was = before?.fixed
    change(
      candidate(s),
      (d.isNew ? '创建 ' : was !== d.b.fixed ? (d.b.fixed ? '固定 ' : '解除固定 ') : '修改 ') + d.b.name,
      [d.b],
      edits(before, d.b),
    )
  }
  const selected = commit ? d.b.id : s.selected
  set({
    draft: null,
    selected,
    ref: commit ? d.ref : s.ref,
    panel: selected ? '查看' : '',
    running: d.resume,
    forecast: [],
    follow: d.isNew && commit ? '' : s.follow,
  })
}
export function run() {
  const s = get()
  lastReceive = 0
  if (s.workerError) return tell('请先重试计算线程')
  if (!s.draft)
    set({
      running: !s.running,
      until: undefined,
      forecast: [],
      actual: 0,
      panel: s.panel === '速度' ? '' : s.panel,
    })
}
const makeWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
let clock: Worker, preview: Worker
let busy = false,
  lastReceive = 0,
  lastSim = 0
export function tick(frames: number, one = false) {
  const s = get()
  if (s.workerError || busy || s.draft || s.batch || (!one && !s.running) || !clock) return
  busy = true
  clock.onmessage = ({ data }) => {
    busy = false
    const live = get()
    if (
      live.until !== s.until ||
      live.w !== s.w ||
      live.cloudDraft ||
      live.batch ||
      live.draft ||
      (!one && !live.running)
    )
      return
    stats.workerMs = data.ms
    stats.substeps = data.substeps
    const w: World = data.w
    let { selected, follow, ref } = live
    const events = w.events.slice(s.w.events.length)
    const formed = !s.w.cloud?.taken && w.cloud?.taken
    for (const e of events) {
      if (e.encounter?.kind !== '再聚集' && (!formed || e === events[0])) tell(e.text)
      if (e.encounter?.kind === '擦碰') continue
      if (e.from?.includes(selected)) selected = e.to!
      if (e.from?.includes(follow)) follow = e.to!
      if (e.from?.includes(ref)) ref = ''
    }
    const now = performance.now()
    let actual = live.actual
    if (!lastReceive || now - lastReceive > 1000 || w.t < lastSim) {
      lastReceive = now
      lastSim = s.w.t
    } else if (now - lastReceive > 300) {
      actual = ((w.t - lastSim) * 1000) / (now - lastReceive)
      lastReceive = now
      lastSim = w.t
    }
    let history = live.history
    const prev = history.at(-1)
    if (!prev || w.t - prev.t >= s.speed / 20) history = [...history.slice(-849), snapshot(w, true)]
    const reached = live.until !== undefined && w.t >= live.until
    const event = w.events.length !== s.w.events.length
    set({
      w,
      journal: record(live.journal, w, event || one || data.stop || reached ? 0 : s.speed / 8),
      history,
      selected,
      follow,
      ref,
      dirty: true,
      actual,
      ...(one || data.stop || w.events.length !== s.w.events.length ? { forecast: [] } : {}),
      ...(live.environment && byId(w, selected)?.kind === '黑洞'
        ? { environment: false, panel: '查看' as const }
        : {}),
      running: !one && !data.stop && !reached && live.running,
      until: data.stop || reached ? undefined : live.until,
    })
    if (!live.device.muted && live.device.eventsAudio) {
      const cue = eventCue(s.w, w)
      if (cue) sound.play(live.device, cue.kind, cue.power)
    }
    if (data.stop) tell(data.stop)
  }
  clock.postMessage({
    w: s.w,
    until: s.until,
    duration: one && s.speed <= 100 * YEAR ? Math.min(s.speed / 60, DAY) : s.speed / 60,
    frames: one ? 1 : frames,
    one,
  })
}
export function startSimulation() {
  busy = false
  let stopped = false
  const failed = () => {
    if (stopped) return
    stopped = true
    busy = false
    clock?.terminate()
    preview?.terminate()
    set({ workerError: true, running: false, until: undefined, actual: 0, hidden: false })
  }
  try {
    clock = makeWorker()
    preview = makeWorker()
    clock.onerror = preview.onerror = failed
    clock.onmessageerror = preview.onmessageerror = failed
    set({ workerError: false })
  } catch {
    failed()
    return () => {}
  }
  let last = performance.now(),
    raf = 0,
    elapsed = 0
  function loop(now: number) {
    if (stopped) return
    // Batch elapsed time into identical 1/60 s requests regardless of display refresh.
    if (!document.hidden && get().running) {
      elapsed = Math.min(0.1, elapsed + Math.max(0, now - last) / 1000)
      const frames = Math.floor(elapsed * 60)
      if (frames && !busy) {
        tick(frames)
        elapsed -= frames / 60
      }
    } else elapsed = 0
    last = now
    raf = requestAnimationFrame(loop)
  }
  raf = requestAnimationFrame(loop)
  const reset = () => {
    last = performance.now()
    lastReceive = 0
    elapsed = 0
  }
  document.addEventListener('visibilitychange', reset)
  let pending = false
  const timer = setInterval(() => {
    if (stopped) return
    const s = get(),
      d = s.draft
    if (
      s.cloudDraft ||
      s.batch ||
      s.panel === '引力场' ||
      s.panel === '实验库' ||
      s.w.hydro ||
      (d ? d.climate || d.interior : s.environment) ||
      s.notebook ||
      s.observing ||
      s.galaxy ||
      pending ||
      document.hidden ||
      !s.paths ||
      (!s.selected && !d) ||
      (!s.running && s.forecast.length) ||
      (d && draftError(d, s.w))
    )
      return
    const w = candidate(s),
      b = d?.b || byId(w, s.selected)
    if (!b) return
    const a = byId(w, d ? d.ref : s.ref) || reference(w, b)
    let duration = DAY * 30
    if (a) {
      const mu = orbitalMu(b, a),
        r = norm(sub(b.p, a.p)),
        inv = 2 / r - norm(sub(b.v, a.v)) ** 2 / mu
      duration = 2 * Math.PI * Math.sqrt((inv > 0 ? Math.min(5 * r, 1 / inv) : r) ** 3 / mu)
    }
    pending = true
    preview.onmessage = ({ data }) => {
      pending = false
      const now = get()
      if (
        now.draft === d &&
        now.selected === s.selected &&
        now.ref === s.ref &&
        (now.w === s.w || (now.running && now.w.events.length === s.w.events.length))
      )
        set({ forecast: data.frames, reason: data.reason })
    }
    preview.postMessage({ w, duration, preview: true })
  }, 250)
  return () => {
    stopped = true
    clock.terminate()
    preview.terminate()
    cancelAnimationFrame(raf)
    clearInterval(timer)
    document.removeEventListener('visibilitychange', reset)
  }
}

export function observe(observing: Mode, b?: Body) {
  const s = get()
  if (s.draft) return
  const study = { ...(s.study ?? defaultStudy) }
  if (b) {
    const m = observing === '恒星演化' && b.life ? b.life.initial : b.m / SUN
    if (observing === '黑洞观测') {
      if (m < 0.01 || m > 1e11) return tell('此黑洞超出观测范围（0.01 至 1000 亿太阳质量）')
      study.mass = m
    } else {
      if (m < 0.8 || m > 35) return tell('演化模型适用范围为 0.8 至 35 太阳质量')
      study.masses = [m, study.masses[1]]
      study.progress = b.life ? progressAt(study.masses, (s.w.t - b.life.born) / YEAR) : 0
    }
  }
  set({ observing, study, running: false, notice: '', panel: s.panel === '场景' ? '' : s.panel })
}

export function openNotebook(tab: NonNullable<State['notebook']> = '守恒曲线') {
  const s = get()
  if (s.draft || s.observing) return
  set({ notebook: tab, running: false, until: undefined, actual: 0, panel: '', notice: '' })
}
export function closeNotebook() {
  set({ notebook: undefined, running: false, until: undefined, actual: 0 })
}
function activate(f: Frame, journal: Journal) {
  const s = get()
  load(
    { version: 3, scene: s.sceneName, speed: f.speed, world: f.world, journal, study: s.study },
    s.file,
  )
  set({ dirty: true, environment: false, selected: '', ref: '', follow: '', panel: '', history: [] })
}
export function branchFrom(source: Mark, name: string) {
  const journal = fork(get().journal, frame(), source, name)
  activate(structuredClone(journal.current.start), journal)
  tell('已从「' + source.label + '」创建「' + name + '」，可修改天体并继续模拟')
}
export function switchTo(branch: Archived) {
  const next = swap(get().journal, frame(), branch)
  activate(next.frame, next.book)
  tell('已切换至「' + branch.name + '」')
}

export function editCloud(initial?: Recipe) {
  const { w } = get()
  set({
    running: false,
    panel: '',
    selected: '',
    ref: '',
    forecast: [],
    foldLab: false,
    cloudDraft: makeCloud(initial ?? w.cloud?.recipe ?? cold),
  })
  home()
}
export function configureCloud(patch: Partial<Recipe>) {
  const { w, cloudDraft, journal, speed } = get()
  const recipe = (cloudDraft ?? w.cloud)!.recipe
  const cloud = makeCloud({ ...recipe, ...patch })
  if (cloudDraft) set({ cloudDraft: cloud })
  else {
    if (w.cloud?.starId) cloud.starId = w.cloud.starId
    const world = { ...w, cloud }
    const { current, others } = journal
    const fresh = begin(world, speed, current.name, current.origin)
    set({
      w: world,
      dirty: true,
      journal: {
        current: {
          ...fresh.current,
          marks: current.marks,
          ...(others.length || current.marks.length ? { prior: { world: w, speed } } : {}),
        },
        others,
      },
    })
  }
  if (patch.twin !== undefined || patch.radius !== undefined) home()
}
export function finishCloud(commit = false) {
  const { w, cloudDraft: cloud } = get()
  if (!cloud) return
  if (commit) {
    const err = cloudBoundary(cloud, w.bodies)
    if (err) return tell(err)
    const r = cloud.recipe
    change(
      { ...w, cloud },
      w.cloud ? '重新放置物质云' : '放置物质云',
      [],
      [
        (r.twin ? '双云' : '单云') + ' · ' + r.count + ' 个粒子 · 尘埃 ' + r.dust + '%',
        r.mass +
          (r.formation ? ' 太阳质量 · 半径 ' : ' 木星质量 · 半径 ') +
          r.radius +
          ' AU · ' +
          r.temperature +
          ' K · 旋转倍率 ' +
          r.spin,
        '中心位置 ' + r.center.map((v) => (v / AU).toPrecision(5)).join(' / ') + ' AU',
      ],
    )
    set({ cloudPanel: true, ...(!w.bodies.length && !w.cloud ? { speed: 3650 * DAY } : {}) })
  }
  set({ cloudDraft: undefined })
  home()
}

export function openBatch() {
  const s = get()
  if (s.w.hydro) return
  const recipe = preset(s.w, s.w.bodies.length ? '小行星带' : '行星系', s.selected)
  set({
    batch: generate(s.w, recipe, s.running),
    panel: '',
    environment: false,
    running: false,
    forecast: [],
  })
}
export function configureBatch(patch: Partial<BatchRecipe>) {
  const { w, batch, selected } = get()
  if (!batch) return
  const recipe = patch.family ? preset(w, patch.family, selected) : { ...batch.recipe, ...patch }
  set({ batch: generate(w, recipe, batch.resume) })
}
export function finishBatch(commit = false) {
  const s = get(),
    d = s.batch
  if (!d) return
  if (!commit) return set({ batch: undefined, running: d.resume, panel: '添加' })
  if (d.error) return tell(d.error)
  const { recipe: r, center, added, span } = d
  change(candidate(s), '批量生成' + r.family + ' · 新增 ' + added.length + ' 个天体', added, [
    '中心天体 ' + center.name + ' · 种子 ' + r.seed,
    '半长轴 ' + r.inner + '–' + r.outer + (r.family === '卫星群' ? ' km' : ' AU') + ' · 偏心率 ' + r.ecc,
    '最大倾角 ' + r.inclination + '° · ' + (r.reverse ? '逆行' : '顺行'),
  ])
  set({
    batch: undefined,
    selected: '',
    ref: '',
    follow: center.id,
    camera: { action: 'group', value: span },
    foldLab: true,
    running: false,
    until: undefined,
    actual: 0,
  })
}
export function updateField(patch: Partial<FieldOptions>) {
  set({ field: { ...get().field, ...patch } })
}
