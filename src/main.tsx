import { Switch, SettingsPanel, MonitorBar } from './Settings'
import { precision, settings } from './precision'
import { sound } from './sound'
import { Library } from './Library'
import { GravityPanel, BatchPanel } from './Science'
import { labSpeed } from './hydro'
import { LifePanel } from './LifePanel'
import { YEAR, yearLabel, lifeSpeed } from './lifecycle'
import { CloudLab } from './CloudLab'
import { makeCloud, nursery, cold } from './matter'
import { Notebook } from './Notebook'
import { Observatory } from './Observatory'
import { Experiment } from './Experiment'
import { Environment } from './Environment'
import { createRoot } from 'react-dom/client'
import { useState, useEffect, useRef, lazy, Suspense } from 'react'
import {
  BookOpen,
  Magnet,
  Layers3,
  Wind,
  Cloud,
  Zap,
  ChartSpline,
  Telescope,
  Plus,
  Minus,
  Orbit,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  RotateCcw,
  Maximize,
  Play,
  Pause,
  StepForward,
  Eye,
  Focus,
  CircleHelp,
  Settings2,
  FolderOpen,
  Download,
  Upload,
  Save,
  History,
  X,
  Tag,
  Scan,
  Sun,
  Globe,
  Moon,
  CircleDot,
  Disc3,
  Layers,
  Check,
  Boxes,
  Waypoints,
  Sparkles,
  SquareDashedMousePointer,
  type LucideIcon,
} from 'lucide-react'
import { lifeScene, scene, scenes, template, defaultSpeed, lab } from './scenes'
import { DAY, kinds } from './physics'
import {
  observe,
  openBatch,
  finishBatch,
  editCloud,
  finishCloud,
  openNotebook,
  closeNotebook,
  useGame,
  sizeMode,
  get,
  set,
  change,
  home,
  tell,
  select,
  load,
  openEditor,
  finish,
  run,
  saveData,
  tick,
  startSimulation,
  type Panel,
} from './store'
import { database, validate, type Save as SaveFile } from './save'
import { Viewport } from './Viewport'
import { Editor, Inspector, Badge, fmt } from './Editor'
import './style.css'

const GalaxyLab = lazy(() => import('./GalaxyLab'))
const openGalaxy = () => set({ galaxy: true, running: false, until: undefined, actual: 0, panel: '' })

const rates = [1, 60, 600, 3600, 21600, DAY, 7 * DAY, 30 * DAY, 365 * DAY, 3650 * DAY]
const rateLabels = [
  '实时',
  '1 分钟 / 秒',
  '10 分钟 / 秒',
  '1 小时 / 秒',
  '6 小时 / 秒',
  '1 天 / 秒',
  '7 天 / 秒',
  '30 天 / 秒',
  '1 年 / 秒',
  '10 年 / 秒',
]
function supportedRates() {
  const { w, speed } = get()
  const track = w.bodies.find((b) => b.life)?.life
  if (!track && speed <= rates.at(-1)!) return rates
  return [
    ...new Set([
      ...rates,
      ...[1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 5e8].map((x) => x * YEAR),
      ...(track ? [lifeSpeed(track.initial)] : []),
    ]),
  ].sort((a, b) => a - b)
}
function rate(v: number) {
  const i = rates.indexOf(v)
  if (i >= 0) return rateLabels[i]
  if (v >= 100 * YEAR) return yearLabel(v / YEAR) + ' / 秒'
  if (v < 60) return fmt(v, 3) + ' 秒 / 秒'
  if (v < 3600) return fmt(v / 60, 3) + ' 分钟 / 秒'
  return v < DAY ? fmt(v / 3600, 3) + ' 小时 / 秒' : fmt(v / DAY, 3) + ' 天 / 秒'
}
function speed(n: number) {
  const rates = supportedRates(),
    current = get().speed
  const i =
    n > 0 ? rates.filter((x) => x <= current).length - 1 : rates.filter((x) => x < current).length
  set({
    speed: rates[Math.min(rates.length - 1, Math.max(0, i + n))],
    panel: get().panel === '速度' ? '' : get().panel,
    dirty: true,
  })
}
function toggle(p: Panel) {
  const s = get()
  if (s.draft) return
  set({ panel: p === s.panel ? '' : p, ...(p === '速度' ? {} : { environment: false }) })
}
function Icon({
  icon: I,
  name,
  action,
  active = false,
  disabled = false,
  cls = '',
}: {
  icon: LucideIcon
  name: string
  action: () => void
  active?: boolean
  disabled?: boolean
  cls?: string
}) {
  return (
    <button
      title={name}
      aria-label={name}
      className={'icon ' + cls + (active ? ' active' : '')}
      onClick={action}
      disabled={disabled}
    >
      <I />
    </button>
  )
}
const close = () => set({ panel: '' })
function Head({ name }: { name: string }) {
  return (
    <div className="heading">
      <h2>{name}</h2>
      <Icon icon={X} name="关闭" action={close} />
    </div>
  )
}
function Option({
  icon: I,
  name,
  detail,
  action,
  selected,
}: {
  icon: LucideIcon
  name: string
  detail?: string
  action: () => void
  selected?: boolean
}) {
  return (
    <button className={'option ' + (selected ? 'chosen' : '')} onClick={action}>
      <I />
      <div>
        {name}
        {detail && <small>{detail}</small>}
      </div>
      {selected ? <Check /> : <ChevronRight />}
    </button>
  )
}
type Pending = { data: SaveFile; file: string }
function MenuPanel({ replace }: { replace: (p: Pending) => void }) {
  const s = useGame()
  const [query, search] = useState('')
  const [file, rename] = useState(
    s.file ||
      s.sceneName +
        (s.w.t >= 1000 * YEAR
          ? ' · 已过 ' + yearLabel(s.w.t / YEAR)
          : ' · 第 ' + Math.floor(s.w.t / DAY) + ' 天'),
  )
  const [list, files] = useState<string[]>()
  const [saving, writingNow] = useState(false)
  const [reading, readingNow] = useState(false)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (s.panel === '存档')
      database('list')
        .then((names) => files(names as string[]))
        .catch(() => {
          files([])
          if (active.current) tell('本地存储不可用，请导出文件')
        })
  }, [s.panel])
  async function read(data: Promise<unknown>, name = '') {
    try {
      readingNow(true)
      const next = validate((await data) as SaveFile)
      if (active.current) replace({ data: next, file: name })
    } catch (e) {
      if (active.current) tell('载入失败，当前宇宙已保留。' + (e instanceof Error ? e.message : ''))
    } finally {
      readingNow(false)
    }
  }
  function exportFile() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(saveData())], { type: 'application/json' }))
    a.download = (file.trim() || s.sceneName) + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const extraInfo = [
    '太阳与八大行星',
    '主序、巨星、超新星与三种遗骸',
    '观察季节、降水、冰线与岩浆海',
    '从气体和尘埃开始，观察收缩与扩散',
    '从旋转云核到原恒星和原行星盘',
    '自由创造',
    '逃逸速度实验',
    '质心与公转',
    '两颗恒星与两颗行星',
    '调节恒星温度，观察水的相变',
    '合并、斜掠与碎块再聚集',
    '改变冰卫星轨道，观察成环',
    '拉伸恒星或气态行星，观察物质流',
  ]
  if (s.panel === '场景')
    return (
      <aside className="panel scenemenu">
        <Head name="选择场景" />
        <div className="split study-options">
          <button onClick={() => observe('恒星演化')}>
            <Sun />
            恒星演化
          </button>
          <button onClick={() => observe('黑洞观测')}>
            <Orbit />
            黑洞观测
          </button>
        </div>
        <Option icon={Sparkles} name="星系碰撞" detail="交会、潮汐尾与星桥 · 独立实验" action={openGalaxy} />
        {scenes.map((name, i) => (
          <Option
            key={name}
            icon={
              [
                Orbit,
                Sun,
                Globe,
                Cloud,
                Sun,
                SquareDashedMousePointer,
                Moon,
                Sparkles,
                Waypoints,
                Globe,
                Zap,
                Disc3,
                Orbit,
              ][i]
            }
            name={name}
            detail={extraInfo[i]}
            selected={name === s.sceneName}
            action={() =>
              replace({
                data: {
                  scene: name,
                  world: newScene(name),
                  speed: defaultSpeed(name),
                  version: 3,
                },
                file: '',
              })
            }
          />
        ))}
        <small>
          预设为理想化初值。太阳系基于 JPL 的质量、半径和 J2000
          轨道尺度，采用质心系共面圆轨道与示意相位，省略卫星、小天体及矮行星。
        </small>
      </aside>
    )
  if (s.panel === '添加')
    return (
      <aside className="panel tools">
        <Head name="添加天体" />
        <Option
          icon={Layers3}
          name="批量生成"
          detail="行星系、卫星群、小行星带与彗星群"
          action={openBatch}
        />
        <Option
          icon={Cloud}
          name={s.w.cloud ? '替换为物质云' : '物质云'}
          detail="气体与尘埃 · 自引力与压力"
          action={() => editCloud(cold)}
        />
        <Option
          icon={Sparkles}
          name={s.w.cloud ? '替换为成星云核' : '成星云核'}
          detail="太阳质量尺度 · 引力坍缩与吸积"
          action={() => editCloud(nursery)}
        />
        {kinds.map((kind, i) => (
          <Option
            key={kind}
            icon={[Sun, Globe, Moon, CircleDot, Disc3, Wind][i]}
            name={kind}
            detail={
              [
                '太阳质量 · 自发光',
                '地球质量 · 岩石行星',
                '月球质量',
                '直径 24 km',
                '5 倍太阳质量 · 仅远场',
                '冰质彗核 · 彗尾为光照示意',
              ][i]
            }
            action={() => openEditor(template(kind, kind === '行星' ? 3 : 0), true)}
          />
        ))}
      </aside>
    )
  if (s.panel === '天体')
    return (
      <aside className="panel tools">
        <Head name={'天体列表 · ' + s.w.bodies.length} />
        <input
          aria-label="搜索天体"
          className="search"
          placeholder="搜索天体名称"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {s.w.hydro && (
          <Option
            icon={Cloud}
            name="流体物质"
            detail={s.w.hydro.particles.length + ' 个粒子 · 查看实验'}
            action={() => set({ panel: '', foldLab: false })}
          />
        )}
        {s.w.cloud && (
          <Option
            icon={Cloud}
            name="物质云"
            detail={s.w.cloud.particles.length + ' 个粒子 · 查看星云实验'}
            action={() => set({ panel: '', cloudPanel: true, foldLab: false })}
          />
        )}
        {s.w.bodies
          .filter((b) => b.name.includes(query))
          .map((b) => (
            <button key={b.id} className="option" onClick={() => select(b, true)}>
              <Badge b={b} />
              <div>{b.name}</div>
              <small>{b.kind}</small>
            </button>
          ))}
        {!s.w.hydro && !s.w.bodies.length && (
          <button className="primary wide" onClick={() => toggle('添加')}>
            添加第一颗天体
          </button>
        )}
      </aside>
    )
  if (s.panel === '存档')
    return (
      <aside className="panel right">
        <Head name="存档管理" />
        <h4>保存当前宇宙</h4>
        <input
          aria-label="存档名"
          className="search"
          value={file}
          maxLength={80}
          onChange={(e) => rename(e.target.value)}
        />
        <button
          className="primary wide"
          disabled={!file.trim() || saving || reading}
          onClick={async () => {
            writingNow(true)
            const saved = await write(file.trim(), () => active.current)
            if (active.current) {
              writingNow(false)
              if (saved) close()
            }
          }}
        >
          <Save />
          保存到本机
        </button>
        <h4>本地存档</h4>
        {reading && <small role="status">正在载入…</small>}
        {!list ? (
          <small role="status">正在读取存档列表…</small>
        ) : list.length ? (
          list.map((name) => (
            <Option
              key={name}
              icon={FolderOpen}
              name={name}
              action={() => !saving && !reading && read(database('read', name), name)}
            />
          ))
        ) : (
          <small>尚无存档。清理站点数据前请先导出文件。</small>
        )}
        <div className="tail split">
          <button onClick={exportFile}>
            <Download />
            导出
          </button>
          <button disabled={reading || saving} onClick={() => input.current?.click()}>
            <Upload />
            导入
          </button>
        </div>
        <input
          type="file"
          hidden
          ref={input}
          accept=".json"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) read(f.text().then(JSON.parse))
            e.target.value = ''
          }}
        />
        <small>
          恢复后暂停，历史轨迹从载入点重新记录。存档仅保存在当前浏览器与站点，换设备前请导出 JSON。
        </small>
      </aside>
    )
  if (s.panel === '事件')
    return (
      <aside className="panel right">
        <Head name="事件记录" />
        <button className="env-link wide" onClick={() => openNotebook('演化档案')}>
          演化档案与时间分支
        </button>
        <small>
          最近干预　
          {[...s.w.events].reverse().find((e) => e.intervention || (!e.subjects && !e.from))
            ? '第 ' +
              fmt(
                [...s.w.events].reverse().find((e) => e.intervention || (!e.subjects && !e.from))!.t /
                  DAY,
              ) +
              ' 天'
            : '暂无'}
        </small>
        {s.w.events
          .slice()
          .reverse()
          .map((e, i) => (
            <p className="event" key={i}>
              <small>第 {fmt(e.t / DAY)} 天</small>
              {e.text}
              {e.encounter && (
                <small>
                  {e.encounter.kind} · {e.encounter.products.length} 个产物 ·{' '}
                  {fmt(e.encounter.speed / 1000, 4)} km/s
                  {e.encounter.kind !== '潮汐解体' && (
                    <>
                      {' '}
                      · {fmt(e.encounter.angle, 3)}°<br />
                      表层吸热 {fmt(e.encounter.heat, 3)} J
                    </>
                  )}
                  {e.encounter.limited && ' · 碎块额度或分离空间不足，按合并处理'}
                </small>
              )}
              {e.loss !== undefined && <small>平动动能损失 {fmt(e.loss)} J</small>}
            </p>
          ))}
        <p className="event">第 0 天 · {s.sceneName} 初始化</p>
      </aside>
    )
  if (s.panel === '设置') return <SettingsPanel />
  if (s.panel === '引力场') return <GravityPanel />
  if (s.panel === '视图')
    return (
      <aside className="panel tools">
        <Head name="视图选项" />
        <Option
          icon={Magnet}
          name="引力场"
          detail="场强、引力势、质心与定点取样"
          action={() => toggle('引力场')}
        />
        {(['电影', '真实观测', '科学'] as const).map((look, i) => (
          <Option
            icon={[Sparkles, Eye, Boxes][i]}
            key={look}
            name={look}
            selected={s.look === look}
            action={() => set({ look })}
          />
        ))}
        <h4>天体与距离</h4>
        <div className="split scale-options">
          {(['等比大小', '示意比例', '真实比例'] as const).map((mode) => (
            <button
              key={mode}
              aria-pressed={sizeMode(s) === mode}
              className={sizeMode(s) === mode ? 'primary' : ''}
              onClick={() => {
                if (sizeMode(s) === mode) return
                const reframe = (mode === '真实比例') !== (sizeMode(s) === '真实比例')
                set({ sizing: mode })
                if (reframe) home()
              }}
            >
              {mode}
            </button>
          ))}
        </div>
        <small>
          {sizeMode(s) === '等比大小'
            ? '球体共用同一放大倍数，细圈标出微小天体。太阳系距离经过压缩。'
            : sizeMode(s) === '真实比例'
              ? '天体和距离按同一比例显示，可用天体列表定位。'
              : '按半径分级放大，拥挤时自动缩小标记。太阳系距离经过压缩。'}
          碰撞始终按真实半径和三维距离判定。
        </small>
        <Switch name="天体标签" checked={s.labels} action={() => set({ labels: !s.labels })} />
        <Switch name="轨道与预测" checked={s.paths} action={() => set({ paths: !s.paths })} />
        <button className="wide" onClick={() => set({ hidden: true, panel: '' })}>
          <Eye />
          沉浸模式 · H
        </button>
      </aside>
    )
  if (s.panel === '帮助')
    return (
      <aside className="panel right">
        <Head name="操作指南" />
        <h4>探索宇宙</h4>
        {[
          '拖动旋转 · 右键拖动平移 · 滚轮缩放',
          '单击查看天体 · 双击跟随',
          '空格播放或暂停 · 方向键调速',
          'H 隐藏界面 · Esc 返回',
        ].map((t) => (
          <p key={t}>{t}</p>
        ))}
        <h4>大小与距离</h4>
        <p>
          右下角切换比例。等比大小保留天体之间的直径比，小圆圈只用于定位。示意比例更容易看到小天体。真实比例同时保留大小与距离。太阳系背景中的小行星带仅作装饰。
        </p>
        <p>
          前后遮挡时可拖动视角，或在天体详情中选择参考系，查看球面间距。只有发生实际接触才会触发撞击。恒星喷发和表面亮纹是电影视图的视觉效果。
        </p>
        <h4>星系碰撞</h4>
        <p>从顶部或场景菜单进入独立星系实验，改变交会参数并观察数千颗示踪恒星。返回时主沙盒保持暂停，原有存档不会变更。</p>
        <h4>实验库</h4>
        <p>
          打开顶部的实验库，从实景卡片选取实验。可从快照重放，或进入后按 B 比较分支。载入实验时自动暂停。
        </p>
        <h4>读懂轨道</h4>
        <p>灰线是二体参考轨道。选中天体后，蓝线显示历史，橙色虚线显示多体预测。预测受计算预算限制。</p>
        <h4>恒星诞生</h4>
        <p>
          选择「恒星诞生」，比较相同云团在不同转速下的演化。气体向心汇聚、集中且受自身引力束缚时，中心生成一颗原恒星。蓝色是气体，金色是尘埃。科学视图用青色圈出盘区粒子，虚线标出吸积区。
        </p>
        <small>
          中心用吸积粒子近似，吸收受束缚且角动量较低的内落物质。盘区按速度和空间分布估算。未计算核聚变和行星形成。
        </small>
        <h4>星云实验</h4>
        <p>
          从场景菜单选择「星云实验」，改变温度或旋转倍率。蓝色为气体，金色为尘埃。科学视图显示实际粒子和速度方向。也可从添加菜单将物质云放入现有宇宙。
        </p>
        <small>
          等温气体使用平滑粒子流体动力学（SPH）。尘埃无压力，与气体通过阻力交换动量。粒子与天体之间采用软化引力，接触时暂停。暂不模拟成星。
        </small>
        <h4>恒星与黑洞</h4>
        <small>
          从场景菜单进入「黑洞吸积」可观察恒星或富氢氦行星的外层溢出。打开观测台会暂停沙盒。恒星演化以同龄双星作对照，黑洞观测可调视角和供料。观测结果可作为新天体放入沙盒。当前设置在返回后随宇宙存档保存。
        </small>
        <h4>碰撞与潮汐</h4>
        <small>
          接触速度、角度、引力和材料强度共同影响结果。碎块可再次聚合。在天体列表中选择碎块可追溯来源。进入临界距离内的冰卫星会累积潮汐形变。
        </small>
        <small>
          快速模式采用简化判据，按分层或均匀球估算自转。要观察流体破坏，请在实验开始前选择流体模拟。恒星、富氢氦天体接触时合并。环上细尘仅示意圆轨道剪切。
        </small>
        <h4>内部结构</h4>
        <p>
          选择地球，打开「内部结构」。拖动剖面探针，对比不同深度的温度、压力和熔融比例。应用后，分层密度参与自转角动量计算。碰撞混合或解体后，产物按均质球处理。
        </p>
        <h4>性能与声音</h4>
        <p>
          设置中可分别选择物理精度和画质。以标准档为基准比较步长，切换精度会记入档案。自动画质只调节渲染。开启性能监视可查看实际绘制帧率、物理线程耗时和
          GPU 实例数。事件音效默认静音。
        </p>
        <h4>引力场与批量生成</h4>
        <p>
          点击左侧磁铁图标进入 XY
          引力场。拖动平移，滚轮缩放，单击固定取样点。引力势以无穷远为零。质心包含在场粒子，颜色按对数刻度显示。
        </p>
        <p>
          「添加天体 →
          批量生成」可按同一随机种子重建轨道。空白宇宙自动新建中心天体，已有中心保持原位置与速度。近心点检查不能保证长期稳定。电影视图的彗尾只显示恒星照射方向，未计算升华或质量损失。
        </p>
        <h4>流体模拟</h4>
        <p>
          在行星碰撞、潮汐解体或黑洞吸积场景开始前选择「流体模拟」。粒子通过引力、压力和人工黏性相互作用。科学视图显示速度，虚线圈标出捕获边界。进入黑洞吸积区的粒子会并入中心质量。流体实验仅支持预设初值，可在重做后切回快速模拟。
        </p>
        <h4>恒星一生</h4>
        <p>
          从场景菜单进入「恒星一生」。也可在「编辑 →
          恒星辐射」开启演化。开启后，质量、尺寸和温度由初始质量与星龄决定。遗骸形成时抛出物脱离引力计算，质量与动量计入实验工具。多体轨道会限制实际流速。
        </p>
        <h4>气候实验</h4>
        <p>
          从场景菜单选择「气候实验」，播放后切换恒星辐射，观察 16
          个纬带的云、降水、海冰和表层岩浆。物质与环境编辑器中可为岩质天体启用纬带气候。
        </p>
        <h4>冰海实验</h4>
        <p>
          选择行星的「物质与环境」近距离观测。调节恒星温度后播放，观察表层温度、吸收与散热。冰融化、水沸腾时吸热，温度会暂时不变。
        </p>
        <p>冰海实验默认采用全球平均薄层和固定外压近似。未计算水逃逸。地月等无恒星场景会持续冷却。</p>
        <h4>实验工具 · B</h4>
        <p>
          记录守恒曲线，查看演化档案，或从快照创建时间分支。分支对比可将较早的宇宙推进到同一时刻。分支和快照随宇宙一起存档。
        </p>
        <h4>地月实验</h4>
        <p>
          切换到地月系统，选中月球并编辑速度。将速度乘以 1.2 观察椭圆轨道。重置后尝试 1.5 倍，观察逃逸。
        </p>
        <small>
          星轨沙盒 v{__VERSION__} · 参数来自{' '}
          <a href="https://ssd.jpl.nasa.gov/planets/phys_par.html" target="_blank" rel="noreferrer">
            JPL
          </a>
          。行星与星空贴图由{' '}
          <a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noreferrer">
            Solar System Scope
          </a>{' '}
          提供，使用{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
            CC BY 4.0
          </a>{' '}
          许可，渲染时调整光照与色彩。
        </small>
      </aside>
    )
  return null
}
async function write(name: string, active: () => boolean) {
  const data = saveData()
  try {
    validate(data)
    try {
      await database('create', name, data)
    } catch (error) {
      if (!(error instanceof Object && 'name' in error && error.name === 'ConstraintError')) throw error
      if (!active() || !confirm('覆盖同名存档？')) return false
      await database('write', name, data)
    }
    if (get().w === data.world && get().journal === data.journal && get().speed === data.speed)
      set({ file: name, dirty: false })
    tell('已保存「' + name + '」')
    return true
  } catch {
    tell('保存失败，请检查可用空间或导出文件')
    return false
  }
}
function Header({ replace }: { replace: (p: Pending) => void }) {
  const s = useGame()
  return (
    <header>
      <div className="brand">
        <img src="./orbit.svg" alt="" />
        星轨沙盒
      </div>
      <span className="sep" />
      <button className="scene" onClick={() => toggle('场景')}>
        <Orbit />
        {s.sceneName}
        <ChevronDown />
      </button>
      <button
        title="实验库"
        aria-label="实验库"
        className="library-link"
        onClick={() => set({ running: false, until: undefined, actual: 0, panel: '实验库' })}
      >
        <BookOpen />
        <span>实验库</span>
      </button>
      <button className="library-link galaxy-link" title="星系碰撞" aria-label="星系碰撞" onClick={openGalaxy}>
        <Sparkles /> <span>星系碰撞</span>
      </button>
      {s.sceneName !== '星云实验' && (
        <button
          className="lab-link nebula-link"
          onClick={() =>
            replace({
              data: {
                version: 3,
                world: newScene('星云实验'),
                scene: '星云实验',
                speed: defaultSpeed('星云实验'),
              },
              file: '',
            })
          }
        >
          <Cloud />
          星云实验
        </button>
      )}
      {s.sceneName !== '冰海实验' && (
        <button
          className="lab-link"
          onClick={() =>
            replace({
              data: { version: 3, world: newScene('冰海实验'), scene: '冰海实验', speed: 30 * DAY },
              file: '',
            })
          }
        >
          <Globe />
          冰海实验
        </button>
      )}
      {(['行星碰撞', '潮汐解体', '黑洞吸积'] as const).map(
        (name) =>
          s.sceneName !== name && (
            <button
              key={name}
              className={'lab-link encounter-link' + (name === '黑洞吸积' ? ' accretion-link' : '')}
              onClick={() =>
                replace({
                  data: { version: 3, scene: name, speed: defaultSpeed(name), world: newScene(name) },
                  file: '',
                })
              }
            >
              {name === '行星碰撞' ? <Zap /> : name === '黑洞吸积' ? <Orbit /> : <Disc3 />}
              {name}
            </button>
          ),
      )}
      <button className="lab-link telescope-link" onClick={() => observe('恒星演化')}>
        <Telescope />
        恒星演化
      </button>
      <button className="lab-link telescope-link" onClick={() => observe('黑洞观测')}>
        <Orbit />
        黑洞观测
      </button>
      {s.w.god && <span className="god">上帝模式</span>}
      <div className="actions">
        <button onClick={() => toggle('存档')} title="存档管理">
          <Save />
          <span>存档</span>
        </button>
        <span className="sep" />
        <Icon name="事件记录" icon={History} action={() => toggle('事件')} active={s.panel === '事件'} />
        <Icon name="设置" icon={Settings2} action={() => toggle('设置')} active={s.panel === '设置'} />
        <Icon
          name="操作指南"
          icon={CircleHelp}
          action={() => toggle('帮助')}
          active={s.panel === '帮助'}
        />
        <Icon
          name="全屏"
          icon={Maximize}
          action={async () => {
            try {
              if (document.fullscreenElement) await document.exitFullscreen()
              else await document.documentElement.requestFullscreen()
            } catch {
              tell('浏览器不支持全屏，可按 H 隐藏界面')
            }
          }}
        />
      </div>
    </header>
  )
}
function Tools() {
  const s = useGame()
  return (
    <>
      <nav className="dock glass">
        <Icon
          disabled={!!s.w.hydro}
          name="添加天体"
          icon={Plus}
          cls="add"
          action={() => toggle('添加')}
        />
        <Icon name="天体列表" icon={Layers} active={s.panel === '天体'} action={() => toggle('天体')} />
        <span className="sep" />
        <Icon
          name="引力场"
          icon={Magnet}
          active={s.panel === '引力场'}
          action={() => toggle('引力场')}
        />
        <Icon name="轨道与预测" icon={Orbit} active={s.paths} action={() => set({ paths: !s.paths })} />
        <Icon name="天体标签" icon={Tag} active={s.labels} action={() => set({ labels: !s.labels })} />
        <Icon cls="book-compact" name="实验工具面板" icon={ChartSpline} action={() => openNotebook()} />
        <Icon name="视图选项" icon={Eye} active={s.panel === '视图'} action={() => toggle('视图')} />
      </nav>
      <div className="zoom glass">
        <Icon name="恢复全景" icon={Focus} action={home} />
        <span className="sep" />
        <Icon name="放大" icon={Plus} action={() => set({ camera: { action: 'zoom', value: 1.45 } })} />
        <Icon
          name="缩小"
          icon={Minus}
          action={() => set({ camera: { action: 'zoom', value: 1 / 1.45 } })}
        />
      </div>
    </>
  )
}
function Timeline({ reset }: { reset: () => void }) {
  const s = useGame()
  const second = Math.floor(s.w.t)
  const time = [Math.floor((second % DAY) / 3600), Math.floor((second % 3600) / 60), second % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':')
  return (
    <footer>
      <div className="readout">
        <small>
          <i className={s.running ? 'live' : ''} />
          {s.running ? '模拟中' : '已暂停'}{' '}
          {s.w.hydro && !s.w.bodies.length ? (
            ' · 流体模拟'
          ) : (
            <>
              {' '}
              <span>·</span> {s.w.bodies.length} 个天体
            </>
          )}
          {(s.w.cloud || s.w.hydro) && ' · ' + (s.w.cloud ?? s.w.hydro!).particles.length + ' 粒子'}
          {(s.journal.others.length > 0 || s.journal.current.name !== '主线') && (
            <span className="branch-label" title={s.journal.current.name}>
              {s.journal.current.name}
            </span>
          )}
        </small>
        <strong>
          {s.w.t >= 1000 * YEAR || s.sceneName === '恒星一生' ? (
            '已过 ' + yearLabel(s.w.t / YEAR)
          ) : (
            <>
              第 {Math.floor(s.w.t / DAY).toLocaleString()} 天　{time}
            </>
          )}
        </strong>
      </div>
      <div className="timeline glass">
        <Icon name="重置场景" icon={RotateCcw} action={reset} />
        <span className="sep" />
        <Icon name="减速" icon={ChevronsLeft} action={() => speed(-1)} disabled={s.speed === 1} />
        <Icon
          name={s.running ? '暂停' : '播放'}
          icon={s.running ? Pause : Play}
          cls="play"
          action={run}
        />
        <Icon
          name="加速"
          icon={ChevronsRight}
          action={() => speed(1)}
          disabled={s.speed >= supportedRates().at(-1)!}
        />
        <Icon name="单步" icon={StepForward} action={() => tick(0, true)} disabled={s.running} />
        <span className="sep" />
        <button className="speed" onClick={() => toggle('速度')}>
          {rate(s.speed)}
          <ChevronDown />
        </button>
        {s.panel === '速度' && (
          <div className="panel rates">
            {supportedRates().map((v) => (
              <button
                className={v === s.speed ? 'active' : ''}
                key={v}
                onClick={() => set({ speed: v, panel: '', dirty: true })}
              >
                {rate(v)}
                {v === s.speed && <Check />}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="corner">
        <div className="corner-tools">
          <button className="book-open" title="实验工具" onClick={() => openNotebook()}>
            <ChartSpline />
            实验工具
          </button>
          <button onClick={() => toggle('视图')}>
            <Scan />
            {s.environment ? '天体近景' : sizeMode(s)}
          </button>
        </div>
        <small>
          {precision(s.w) === '标准' ? '标准精度' : precision(s.w)}　实际{' '}
          {s.running ? rate(s.actual) : '0 天 / 秒'}
        </small>
      </div>
    </footer>
  )
}
function newScene(name: Parameters<typeof scene>[0]) {
  return { ...scene(name), ...settings(precision(get().w)) }
}
function App() {
  const s = useGame()
  useEffect(() => {
    const enable = () => {
      if (!get().device.muted) sound.prepare(get().device)
    }
    const silence = () => {
      if (document.hidden) sound.stop()
    }
    const unsubscribe = useGame.subscribe((current, previous) => {
      const d = current.device
      if (d !== previous.device) {
        if (!d.eventsAudio || !d.cues) sound.stop()
        sound.prepare(d)
      }
      if (current.running !== previous.running) sound.play(d, current.running ? '播放' : '暂停')
    })
    window.addEventListener('pointerdown', enable)
    window.addEventListener('keydown', enable)
    document.addEventListener('visibilitychange', silence)
    return () => {
      unsubscribe()
      window.removeEventListener('pointerdown', enable)
      window.removeEventListener('keydown', enable)
      document.removeEventListener('visibilitychange', silence)
      sound.close()
    }
  }, [])
  const [workerGeneration, retryWorker] = useState(0)
  const [switchSaving, setSwitchSaving] = useState(false)
  const [pending, ask] = useState<Pending | null>(null)
  const replace = (p: Pending) => {
    if (get().dirty) {
      set({ running: false })
      ask(p)
    } else load(p.data, p.file)
  }
  const mass = s.sceneName === '恒星一生' ? s.w.bodies.find((b) => b.life)?.life?.initial : undefined
  const reset = () =>
    replace({
      data: {
        version: 3,
        scene: s.sceneName,
        world: {
          ...(mass ? lifeScene(mass) : scene(s.sceneName, s.w.experiment)),
          ...((s.sceneName === '星云实验' || s.sceneName === '恒星诞生') && s.w.cloud
            ? { cloud: makeCloud(s.w.cloud.recipe) }
            : {}),
          ...settings(precision(s.w)),
          limit: s.w.limit,
          simple: s.w.simple,
        },
        speed: mass
          ? lifeSpeed(mass)
          : s.w.hydro
            ? labSpeed(s.w.hydro.mode)
            : lab(s.sceneName) || s.sceneName === '恒星一生'
              ? defaultSpeed(s.sceneName)
              : s.speed,
      },
      file: '',
    })
  useEffect(() => {
    return startSimulation()
  }, [workerGeneration])
  useEffect(() => {
    const preventLoss = (event: BeforeUnloadEvent) => {
      if (get().dirty || get().draft || get().batch || get().cloudDraft) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    window.addEventListener('beforeunload', preventLoss)
    function keys(e: KeyboardEvent) {
      if (
        get().observing ||
        get().galaxy ||
        get().panel === '实验库' ||
        e.isComposing ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey
      )
        return
      if (get().notebook) {
        if (e.key === 'Escape') closeNotebook()
        return
      }
      if (e.key === 'Escape') {
        if (pending) {
          ask(null)
          return
        }
        if (get().batch) finishBatch()
        else if (get().cloudDraft) finishCloud()
        else if (get().draft) finish()
        else set({ hidden: false, panel: '', environment: false })
        return
      }
      if (
        pending ||
        get().batch ||
        get().cloudDraft ||
        get().draft ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return
      if (e.repeat && ['Space', 'KeyB', 'KeyH'].includes(e.code)) return
      if (
        e.code === 'Space' &&
        e.target instanceof HTMLElement &&
        e.target.closest('button') &&
        e.target.matches(':focus-visible')
      )
        return
      if (e.code === 'Space') {
        e.preventDefault()
        run()
      }
      if (e.code === 'KeyB') openNotebook()
      if (e.code === 'KeyH') set({ hidden: !get().hidden, panel: '' })
      if (e.key === 'ArrowRight') speed(1)
      if (e.key === 'ArrowLeft') speed(-1)
    }
    window.addEventListener('keydown', keys)
    return () => {
      window.removeEventListener('beforeunload', preventLoss)
      window.removeEventListener('keydown', keys)
    }
  }, [pending])
  return (
    <>
      {!s.galaxy && <Viewport />}
      {s.galaxy && (
        <Suspense fallback={<div className="worker-failure glass" role="status">载入星系实验…</div>}>
          <GalaxyLab close={() => set({ galaxy: false })} />
        </Suspense>
      )}
      {!s.galaxy && s.workerError && (
        <div className="worker-failure glass" role="alert">
          计算线程不可用，模拟已暂停。可先导出存档。
          <button onClick={() => retryWorker((n) => n + 1)}>重试计算线程</button>
        </div>
      )}
      {s.observing && <Observatory initial={s.observing} />}
      {s.notebook && <Notebook />}
      {s.panel === '实验库' && (
        <Library
          close={() => set({ panel: '' })}
          open={(data) => {
            set({ panel: '' })
            replace({ data, file: '' })
          }}
        />
      )}
      {s.panel !== '实验库' &&
        !s.notebook &&
        !s.observing &&
        !s.galaxy &&
        !s.hidden &&
        !s.draft &&
        !s.batch &&
        !s.cloudDraft && (
          <>
            <Header replace={replace} />
            {s.environment ? <Environment /> : <Tools />}
            <Timeline reset={reset} />
            {s.device.monitor && <MonitorBar />}
            <LifePanel
              restart={(world, speed) =>
                replace({ data: { version: 3, scene: '恒星一生', world, speed }, file: '' })
              }
            />
            <Experiment reset={reset} />
            <CloudLab reset={reset} />
            <MenuPanel key={s.panel} replace={replace} />
            {!s.environment && s.panel === '查看' && <Inspector />}
          </>
        )}
      {s.batch && <BatchPanel />}
      {s.draft && <Editor />}
      {s.cloudDraft && <CloudLab reset={reset} />}
      {pending && (
        <div className="shade">
          <div className="panel confirm" role="dialog">
            <h2>保留当前宇宙？</h2>
            <p>当前场景有未保存的变化。</p>
            <div className="split">
              <button onClick={() => ask(null)}>取消</button>
              <button
                onClick={() => {
                  load(pending.data, pending.file)
                  ask(null)
                }}
              >
                放弃
              </button>
              <button
                className="primary"
                disabled={switchSaving}
                onClick={async (e) => {
                  const button = e.currentTarget
                  const name = prompt('另存为', s.sceneName + ' ' + new Date().toLocaleString())?.trim()
                  if (!name) return
                  setSwitchSaving(true)
                  const saved = await write(name, () => button.isConnected)
                  setSwitchSaving(false)
                  if (saved && button.isConnected) {
                    load(pending.data, pending.file)
                    ask(null)
                  }
                }}
              >
                保存并继续
              </button>
            </div>
          </div>
        </div>
      )}
      {!s.galaxy && !s.notebook && s.notice && (
        <div className="toast" role="status">
          {s.notice}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
