import { fluidStats, taken } from './hydro'
import { trackAt, yearLabel, YEAR } from './lifecycle'
import { weatherReport } from './weather'
import { profile } from './interior'
import { diskStats } from './formation'
import { cloudStats } from './matter'
import { useState } from 'react'
import {
  Activity,
  ArrowLeft,
  BookOpen,
  Camera,
  ChevronRight,
  Clock3,
  GitBranch,
  GitCompare,
  Pause,
  Play,
  Trash2,
  X,
} from 'lucide-react'
import { branchFrom, byId, closeNotebook, frame, run, set, switchTo, useGame } from './store'
import {
  catalog,
  differences,
  lineage,
  maxBranches,
  maxMarks,
  measures,
  pin,
  reading,
  trace,
  units,
  values,
  type Archived,
  type Mark,
} from './journal'
import { SUN, AU, DAY, norm, sub, zero, type Body, type World } from './physics'
import { fmt, Badge } from './Editor'
import './notebook.css'

const inventory = (w: World) =>
  w.bodies.length +
  ' 个天体' +
  (w.cloud || w.hydro ? ' · ' + (w.cloud ?? w.hydro!).particles.length + ' 个粒子' : '')
const tabs = ['守恒曲线', '演化档案', '分支对比'] as const
const time = (t: number) =>
  t >= YEAR * 1e3
    ? yearLabel(t / YEAR)
    : t >= DAY
      ? fmt(t / DAY, 6) + ' 天'
      : t >= 3600
        ? fmt(t / 3600, 5) + ' 小时'
        : t >= 60
          ? fmt(t / 60, 5) + ' 分钟'
          : fmt(t, 5) + ' 秒'
function num(n: number) {
  if (!Number.isFinite(n)) return '—'
  return Math.abs(n) >= 1e6 || (Math.abs(n) > 0 && Math.abs(n) < 1e-4) ? n.toExponential(3) : fmt(n, 5)
}
function Chart() {
  const {
    w,
    journal: { current },
  } = useGame()
  const [metric, pick] = useState(3)
  const [hover, move] = useState<number>()
  const [relative, toggle] = useState(true)
  const { points } = current
  const base = points[0]
  const list = points.at(-1)!.t === w.t ? points : [...points, reading(w)]
  const last = list.at(-1)!
  const scale = [base.mass, ...base.scale][metric]
  const normalized = relative && scale > 0
  const unit = normalized ? '%' : units[metric]
  const deltas = list.map((r) => {
    const d = differences(base, r)[metric]
    return normalized ? 100 * (d / scale) : d
  })
  const lo = Math.min(0, ...deltas),
    hi = Math.max(0, ...deltas)
  const pad = (hi - lo) * 0.08 || (normalized ? 1e-12 : 1)
  const bottom = lo - pad,
    top = hi + pad
  const span = last.t - base.t
  const x = (t: number) => (span ? (100 * (t - base.t)) / span : 0)
  const y = (d: number) => (100 * (top - d)) / (top - bottom)
  const path = list.map((r, i) => (i ? 'L' : 'M') + x(r.t) + ' ' + y(deltas[i])).join(' ')
  const i =
    hover === undefined
      ? list.length - 1
      : list.reduce(
          (best, r, j) => (Math.abs(x(r.t) - hover) <= Math.abs(x(list[best].t) - hover) ? j : best),
          0,
        )
  const events = w.events.slice(current.start.world.events.length)
  const fixed = list.some((p) => p.fixed),
    feeding = list.some((p) => p.feeding)
  const collisions = events.filter((e) => e.encounter)
  const lost = collisions.reduce((sum, e) => sum + (e.loss ?? 0), 0)
  return (
    <>
      <div className="metrics">
        {measures.map((name, k) => (
          <button key={name} className={metric === k ? 'picked' : ''} onClick={() => pick(k)}>
            <span>{name}</span>
            <strong>{num(values(last)[k])}</strong>
            <small>{units[k]}</small>
          </button>
        ))}
      </div>
      <div className="plot-box">
        <div className="book-row">
          <h3>{measures[metric]}变化</h3>
          <button className="mode" onClick={() => toggle(!relative)} disabled={!scale}>
            {normalized ? '归一化变化' : '绝对变化'} ⇄
          </button>
        </div>
        <div className="plot-reading">
          {time(list[i].t)}　
          <strong>
            {num(deltas[i])} {unit}
          </strong>
          　<span>{list.length} 个采样点</span>
        </div>
        <div
          className="plot"
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            move((100 * (e.clientX - box.left)) / box.width)
          }}
          onPointerLeave={() => move(undefined)}
        >
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            role="img"
            aria-label={measures[metric] + '随模拟时间的变化'}
          >
            <defs>
              <linearGradient id="metric-fill" x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="#68dff7" stopOpacity=".24" />
                <stop offset="1" stopColor="#68dff7" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0, 25, 50, 75, 100].map((k) => (
              <path key={k} d={'M0 ' + k + 'H100 M' + k + ' 0V100'} stroke="#94abcd26" />
            ))}
            <path d={'M0 ' + y(0) + 'H100'} stroke="#97a9c671" strokeDasharray="4 4" />
            <path d={path + ' V100 H0Z'} fill="url(#metric-fill)" />
            <path d={path} fill="none" stroke="#70def6" strokeWidth="2" />
            {events.slice(-64).map((e, k) => (
              <path
                key={k}
                d={'M' + x(e.t) + ' 0V100'}
                stroke={e.intervention ? '#ffb354' : '#c1a2ff'}
                strokeDasharray="3 4"
              >
                <title>{time(e.t) + ' · ' + e.text}</title>
              </path>
            ))}
          </svg>
          {[0, 25, 50, 75, 100].map((k) => (
            <span key={k} style={{ top: k + '%' }}>
              {num(top - ((top - bottom) * k) / 100)}
            </span>
          ))}
          <i style={{ left: x(list[i].t) + '%', top: y(deltas[i]) + '%' }} />
          {!span && <div className="plot-hint">点击「播放模拟」开始记录</div>}
        </div>
        <div className="ticks">
          {[0, 0.5, 1].map((k) => (
            <span key={k}>{time(base.t + span * k)}</span>
          ))}
        </div>
        <div className="book-key">
          <span>当前分支</span>
          <span>干预</span>
          <span>物理事件</span>
          <button onClick={() => set({ notebook: '演化档案' })}>
            查看记录 <ChevronRight />
          </button>
        </div>
      </div>
      <div className="book-note">
        <b>
          {fixed
            ? '含固定天体，系统受外力影响'
            : events.some((e) => e.intervention)
              ? '含玩家干预，曲线包含人为变化'
              : feeding || collisions.length
                ? '含物质转移或碰撞，轨道能量可变化'
                : '以分支起点为基准'}
        </b>
        <p>
          {
            [
              '总质量计入在场天体和物质粒子，吸积区质量已并入黑洞。',
              '取总线动量矢量与起点差值的模，归一化分母为起点各天体和粒子动量模之和。',
              '计入轨道、自转与吸积区角动量。取矢量差的模，以起点各分量的模之和归一化。仅合并模式不补偿合并后的自转。',
              '平动动能与两两引力势能之和，未计自转、热能与辐射。归一化分母为起点动能与势能绝对值之和。',
            ][metric]
          }
          {w.hydro &&
            ' 质量和动量计入全部流体粒子与捕获物。轨道机械能不含流体内能，压缩、冲击与捕获均会改变读数。'}
          {(w.cloud || current.start.world.cloud) &&
            ' 计入粒子、软化引力势能及原恒星未分辨角动量。气压、耗散和合并吸积会改变机械能。'}
          {w.events.some((e) => e.ejection) &&
            ' 质量、线动量和角动量计入恒星抛出物，轨道能量仅计在场物质。'}
          {lost > 0 && ' 记录的碰撞平动动能损失为 ' + num(lost) + ' J。'}
        </p>
      </div>
    </>
  )
}

function Archive() {
  const {
    w,
    selected,
    journal: { current },
  } = useGame()
  const [id, choose] = useState(selected)
  const [query, search] = useState('')
  const names = catalog(w, current.start.world)
  const records = lineage(w.events, id).filter((e) =>
    [e.text, ...(e.detail ?? []), ...(e.subjects ?? []).map((b) => b.name)]
      .join(' ')
      .includes(query.trim()),
  )
  const subject = byId(w, id)
  const initial = byId(current.start.world, id)
  // A branch may inherit earlier events from its parent. Insert the fork
  // among the records, keeping edits at exactly the same time in order.
  const inherited = new Set(w.events.slice(0, current.start.world.events.length))
  const at = records.findIndex((e) => inherited.has(e))
  const entries = [...records] as ((typeof records)[number] | undefined)[]
  if (!query && (!id || initial)) entries.splice(at < 0 ? records.length : at, 0, undefined)
  return (
    <>
      <div className="book-row filter">
        <select aria-label="档案天体" value={id} onChange={(e) => choose(e.target.value)}>
          <option value="">全部天体</option>
          {[...names].map(([k, name]) => (
            <option key={k} value={k}>
              {name}
              {!byId(w, k) ? ' · 已离场' : ''}
            </option>
          ))}
        </select>
        <input
          aria-label="搜索演化档案"
          placeholder="搜索事件或参数"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="log-title">
        {subject && <Badge b={subject} />}
        <b>{id ? names.get(id) + ' · 含前身记录' : '全部演化记录'}</b>　{records.length} 条
      </div>
      <div className="chronicle">
        {entries.map((e, k) =>
          !e ? (
            <article key="start">
              <small>{time(current.start.world.t)}　·　分支起点</small>
              <strong>
                {initial
                  ? initial.name + ' · ' + num(initial.m) + ' kg'
                  : current.origin + ' · ' + inventory(current.start.world)}
              </strong>
            </article>
          ) : (
            <article className={e.intervention ? 'manual' : ''} key={k}>
              <small>
                {time(e.t)}　·　
                {e.intervention
                  ? '玩家干预'
                  : e.fluid
                    ? '流体模拟'
                    : e.stage
                      ? '恒星演化'
                      : (e.encounter?.kind ?? (e.subjects ? '物质转移' : '历史记录'))}
              </small>
              <strong>{e.text}</strong>
              {e.detail?.map((d, i) => (
                <small key={i}>{d}</small>
              ))}
              {e.encounter && (
                <small>
                  {e.encounter.products.length} 个产物　{num(e.encounter.speed / 1000)} km/s　表层吸热{' '}
                  {num(e.encounter.heat)} J
                </small>
              )}
              {e.loss !== undefined && <small>平动动能损失 {num(e.loss)} J</small>}
              <div>
                {[
                  ...new Set([
                    ...(e.subjects ?? []).map((b) => b.id),
                    ...(e.from ?? []),
                    ...(e.encounter?.products ?? []),
                  ]),
                ].map((k) =>
                  names.has(k) && k !== id ? (
                    <button
                      key={k}
                      onClick={() => {
                        choose(k)
                        search('')
                      }}
                    >
                      {names.get(k)}
                    </button>
                  ) : null,
                )}
              </div>
            </article>
          ),
        )}
        {!records.length && (query || (id && !initial)) && <p>没有匹配的演化记录。</p>}
      </div>
    </>
  )
}

function Comparison({ other, compare }: { other?: Archived; compare: (v: string) => void }) {
  const {
    w,
    journal: { current, others },
    selected,
    ref,
    running,
    until,
  } = useGame()
  const [tracks, showTracks] = useState(false)
  const [target, choose] = useState(selected)
  const [anchor, reference] = useState(ref)
  if (!other)
    return (
      <div className="need-branch">
        <GitCompare />
        <h2>用同一个起点做两次实验</h2>
        <p>
          先推进当前宇宙，再从「分支起点」或任意快照创建分支。修改一颗天体的速度，就能比较它在两条时间线中的位置和速度。
        </p>
      </div>
    )
  const old = other.head.world
  const names = new Map([...catalog(old, other.start.world), ...catalog(w, current.start.world)])
  const totals = reading(w),
    baseline = reading(old)
  const edited = [...old.events, ...w.events]
    .reverse()
    .find((e) => e.intervention && e.subjects?.length === 1)?.subjects?.[0].id
  const id = names.has(target)
    ? target
    : (edited ?? w.bodies[1]?.id ?? w.bodies[0]?.id ?? old.bodies[0]?.id)
  const center =
    anchor === id
      ? ''
      : names.has(anchor)
        ? anchor
        : !target && w.bodies[0]?.id !== id
          ? w.bodies[0]?.id
          : ''
  const rows: [string, string, number | undefined, number | undefined][] = []
  const row = (name: string, unit: string, fn: (v: World) => number | undefined) =>
    rows.push([name, unit, fn(w), fn(old)])
  row('天体数', '', (v) => v.bodies.length)
  if (w.hydro || old.hydro) {
    row('流体粒子数', '', (v) => v.hydro?.particles.length)
    row('已捕获质量', 'kg', (v) => v.hydro && taken(v.hydro))
    row('累计黏性耗散', 'J', (v) => v.hydro?.dissipated)
    row('流体均方根半径', 'km', (v) => v.hydro && fluidStats(v.hydro).rms / 1000)
  }
  if (w.cloud || old.cloud) {
    if (w.cloud?.recipe.formation || old.cloud?.recipe.formation) {
      const core = (v: World) => v.bodies.find((b) => b.id === v.cloud?.starId && b.proto)
      row('原恒星质量', 'M☉', (v) => (core(v)?.m ?? 0) / SUN)
      row('盘区估算质量', 'M☉', (v) =>
        v.cloud && core(v) ? diskStats(v.cloud, core(v)!).mass / SUN : 0,
      )
    }
    row('粒子数', '', (v) => v.cloud?.particles.length ?? 0)
    row('气体温度', 'K', (v) => v.cloud?.recipe.temperature)
    row(
      w.cloud?.taken || old.cloud?.taken ? '剩余云团均方根半径' : '均方根半径',
      'AU',
      (v) => v.cloud && cloudStats(v.cloud).rms / AU,
    )
    row('半径变化率', 'm/s', (v) => v.cloud && cloudStats(v.cloud).radial)
  }
  row('事件数', '', (v) => v.events.length)
  rows.push(
    ['系统总质量', 'kg', totals.mass, baseline.mass],
    ['轨道机械能', 'J', totals.energy, baseline.energy],
  )
  const body = (v: World) => byId(v, id)
  const relative = (v: World, key: 'p' | 'v') => {
    const b = body(v),
      a = byId(v, center)
    return b && (!center || a) ? sub(b[key], a?.[key] ?? zero()) : undefined
  }
  const measure = (v: World, k: 'p' | 'v') => {
    const vec = relative(v, k)
    return vec ? norm(vec) / 1000 : undefined
  }
  if (id) {
    row('天体质量', 'kg', (v) => body(v)?.m)
    row('温度', 'K', (v) => body(v)?.surface?.temperature ?? body(v)?.stellarK)
    if (body(w)?.life || body(old)?.life) {
      const star = (v: World) => {
        const life = body(v)?.life
        return life ? trackAt(life, v.t) : undefined
      }
      const a = star(w),
        b = star(old)
      rows.push(
        ['星龄', '年', a?.age, b?.age],
        ['初始质量', 'M☉', a?.initial, b?.initial],
        ['光度', 'L☉', a?.lum, b?.lum],
      )
    }
    if (body(w)?.weather || body(old)?.weather) {
      const report = (v: World) => {
        const b = body(v)
        return b?.weather ? weatherReport(b) : undefined
      }
      const a = report(w),
        b = report(old)
      rows.push(
        ['海水等效深度', 'mm', a?.ocean, b?.ocean],
        ['地表冰水当量', 'mm', a?.groundIce, b?.groundIce],
        ['水汽', 'kg/m²', a?.steam, b?.steam],
        ['云水', 'kg/m²', a?.cloud, b?.cloud],
        ['降水', 'mm/天', a?.rain, b?.rain],
        ['表层岩浆', '%', a && a.magma * 100, b && b.magma * 100],
      )
    }
    if (body(w)?.interior || body(old)?.interior) {
      const data = (v: World) => {
        const b = body(v)
        return b?.interior ? profile(b, b.interior) : undefined
      }
      const a = data(w),
        b = data(old)
      row('中心温度', 'K', (v) => body(v)?.interior?.centerK)
      rows.push(
        ['中心压力', 'GPa', a && a.centerPa / 1e9, b && b.centerPa / 1e9],
        ['整体熔融', '%', a && a.melt * 100, b && b.melt * 100],
      )
    }
    row(center ? '相对距离' : '距原点', 'km', (v) => measure(v, 'p'))
    row(center ? '相对速度' : '速率', 'km/s', (v) => measure(v, 'v'))
  }
  const p = relative(w, 'p'),
    q = relative(old, 'p')
  const equal = w.t === old.t
  const opts = [...names].map(([k, n]) => (
    <option key={k} value={k}>
      {n}
      {!byId(w, k) && !byId(old, k) ? ' · 已离场' : !byId(w, k) || !byId(old, k) ? ' · 单侧' : ''}
    </option>
  ))
  return (
    <>
      <div className="book-row filter">
        <div className="book-tabs">
          <button aria-pressed={!tracks} onClick={() => showTracks(false)}>
            读数对比
          </button>
          <button disabled={!id} aria-pressed={tracks} onClick={() => showTracks(true)}>
            轨迹叠加
          </button>
        </div>
        <select
          aria-label="对照分支"
          value={other.name}
          onChange={(e) => compare(e.target.value)}
          disabled={running}
        >
          {others.map((b) => (
            <option value={b.name} key={b.name}>
              {b.name}
            </option>
          ))}
        </select>
      </div>
      <div className="sync book-row">
        <div>
          <b>{equal ? '已对齐模拟时刻' : '时刻相差 ' + time(Math.abs(w.t - old.t))}</b>
          <small>
            当前 {time(w.t)}　·　对照 {time(old.t)}
          </small>
        </div>
        {until !== undefined ? (
          <button onClick={run}>停止追赶</button>
        ) : w.t < old.t ? (
          <button disabled={running} onClick={() => set({ until: old.t, running: true, forecast: [] })}>
            推进至对照时刻
          </button>
        ) : (
          !equal && <small>切换至较早的分支可追赶</small>
        )}
      </div>
      {!!id && (
        <div className="book-row filter">
          <label>
            目标
            <select
              aria-label="比较天体"
              value={id}
              onChange={(e) => {
                choose(e.target.value)
                reference(center)
              }}
            >
              {opts}
            </select>
          </label>
          <label>
            参照
            <select
              aria-label="比较参照"
              value={center}
              onChange={(e) => {
                choose(id)
                reference(e.target.value)
              }}
            >
              <option value="">坐标原点</option>
              {opts.filter((o) => o.key !== id)}
            </select>
          </label>
        </div>
      )}
      {tracks && id ? (
        <Orbits other={other} id={id} center={center} />
      ) : (
        <div className="comparison">
          <table>
            <thead>
              <tr>
                <th>指标</th>
                <th>{current.name}</th>
                <th>{other.name}</th>
                <th>当前 − 对照</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([key, u, a, b]) => (
                <tr key={key}>
                  <td>
                    {key} <small>{u}</small>
                  </td>
                  <td>{a === undefined ? '—' : fmt(a, 8)}</td>
                  <td>{b === undefined ? '—' : fmt(b, 8)}</td>
                  <td>{a === undefined || b === undefined ? '—' : num(a - b)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="book-note diff-summary">
        {p && q ? (
          <b>两个位置相距 {num(norm(sub(p, q)) / 1000)} km</b>
        ) : (
          <b>
            {!id && (w.hydro || old.hydro)
              ? '流体半径相对在场粒子的质心计算'
              : !id && (w.cloud || old.cloud)
                ? '均方根半径按粒子质量加权，正变化率表示扩散'
                : '某一分支缺少目标或参照天体'}
          </b>
        )}
        <p>
          {equal ? '同一模拟时刻，同一参考系。' : '两侧为各自的当前时刻，时间差会影响结果。'}
          天体按标识匹配，缺失的读数用横线表示。
        </p>
      </div>
    </>
  )
}
function Orbits({ other, id, center }: { other: Archived; id: string; center: string }) {
  const {
    w,
    journal: { current },
  } = useGame()
  const [plane, setPlane] = useState(0)
  const [u, v] = [
    [0, 1],
    [0, 2],
    [1, 2],
  ][plane]
  const start = Math.max(current.start.world.t, other.start.world.t)
  const paths = [trace(current, w, id, center, start), trace(other, other.head.world, id, center, start)]
  const coords = paths.flat().filter((p) => p !== undefined)
  const xs = coords.map((p) => p[u]),
    ys = coords.map((p) => p[v])
  if (!coords.length)
    return <div className="book-note">没有可用的轨迹点。请选择在同一时刻存在的目标和参照天体。</div>
  const minX = Math.min(...xs),
    minY = Math.min(...ys)
  const dx = Math.max(...xs) - minX,
    dy = Math.max(...ys) - minY
  const scale = Math.max(dx / 574, dy / 172) || 1
  const colors = ['#82dff6', '#ffb357']
  return (
    <div className="overlay-paths">
      <div className="book-row">
        <div className="book-key">
          <span>{current.name}</span>
          <span>{other.name}</span>
        </div>
        <select aria-label="投影平面" value={plane} onChange={(e) => setPlane(+e.target.value)}>
          {['XY', 'XZ', 'YZ'].map((p, i) => (
            <option key={p} value={i}>
              {p} 平面
            </option>
          ))}
        </select>
      </div>
      <svg viewBox="0 0 640 212" role="img" aria-label="两条时间分支的相对轨迹">
        <defs>
          <pattern id="orbit-grid" width="32" height="32" patternUnits="userSpaceOnUse">
            <path d="M32 0H0V32" stroke="#91c3fd2d" fill="none" />
          </pattern>
        </defs>
        <rect width="640" height="212" fill="url(#orbit-grid)" />
        {paths.map((series, k) => {
          const pts = series.map(
            (p) => p && [320 + (p[u] - minX - dx / 2) / scale, 106 - (p[v] - minY - dy / 2) / scale],
          )
          const d = pts.map((p, i) => (p ? (pts[i - 1] ? 'L' : 'M') + p[0] + ' ' + p[1] : '')).join(' ')
          const last = pts.at(-1)
          return (
            <g key={k} stroke={colors[k]} fill="none">
              <path d={d} strokeWidth={k ? 2 : 3} strokeDasharray={k ? '6 5' : undefined} />
              {last && (
                <circle
                  cx={last[0]}
                  cy={last[1]}
                  r={k ? 7 : 4}
                  fill={k ? 'none' : colors[k]}
                  strokeWidth={2}
                />
              )}
            </g>
          )
        })}
      </svg>
      <small>
        {dx || dy ? '每格 ' + num((scale * 32) / 1000) + ' km' : '当所选平面内的位置发生变化时显示轨迹'}
        　·　自 {time(start)} 起的采样轨迹
      </small>
    </div>
  )
}
function Shelf({ compare }: { compare: (name: string) => void }) {
  const { journal, running } = useGame()
  const { current, others } = journal
  const [source, choose] = useState<Mark>()
  const [name, rename] = useState('')
  const [label, labelMark] = useState('')
  const [saving, openSave] = useState(false)
  const occupied = (v: string) => [current, ...others].some((b) => b.name === v.trim())
  const full = others.length + 1 >= maxBranches
  function start(mark: Mark) {
    let n = 1
    while (occupied('分支 ' + n)) n++
    rename('分支 ' + n)
    choose(mark)
    openSave(false)
    set({ running: false, until: undefined })
  }
  function store() {
    set({
      journal: pin(journal, frame(), label.trim() || '快照 ' + (current.marks.length + 1)),
      dirty: true,
    })
    openSave(false)
    labelMark('')
  }
  const card = (m: Mark, index?: number) => (
    <div className="mark" key={index ?? m.label}>
      <div>
        <b>{m.label}</b>
        <small>
          {time(m.world.t)} · {inventory(m.world)}
        </small>
      </div>
      <button title={'从「' + m.label + '」创建分支'} disabled={full} onClick={() => start(m)}>
        <GitBranch />
        分支
      </button>
      {index !== undefined && (
        <button
          title={'删除快照 ' + m.label}
          onClick={() => {
            if (confirm('删除快照「' + m.label + '」？'))
              set({
                dirty: true,
                journal: {
                  current: { ...current, marks: current.marks.filter((o) => o !== m) },
                  others,
                },
              })
          }}
        >
          <Trash2 />
        </button>
      )}
    </div>
  )
  return (
    <aside className="shelf">
      <div className="book-row">
        <h3>时间快照</h3>
        <button
          className="primary"
          disabled={current.marks.length >= maxMarks}
          onClick={() => {
            set({ running: false, until: undefined })
            choose(undefined)
            openSave(true)
          }}
        >
          <Camera />
          新建快照
        </button>
      </div>
      {saving && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            store()
          }}
        >
          <label>
            为当前时刻命名
            <input
              autoFocus
              aria-label="快照名称"
              maxLength={48}
              value={label}
              onChange={(e) => labelMark(e.target.value)}
              placeholder={'快照 ' + (current.marks.length + 1)}
            />
          </label>
          <button type="button" onClick={() => openSave(false)}>
            取消
          </button>
          <button className="primary" disabled={running}>
            保存快照
          </button>
        </form>
      )}
      {source && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!full && name.trim() && !occupied(name)) branchFrom(source, name.trim())
          }}
        >
          <label>
            从「{source.label}」开始
            <input
              autoFocus
              aria-label="分支名称"
              maxLength={32}
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          {occupied(name) && <small>分支名称已存在</small>}
          <button type="button" onClick={() => choose(undefined)}>
            取消
          </button>
          <button className="primary" disabled={!name.trim() || occupied(name) || running}>
            创建分支
          </button>
        </form>
      )}
      {current.marks.length >= maxMarks && <small>手动快照已满，请删除一项后再保存。</small>}
      {card({ ...current.start, label: '分支起点' })}
      {current.prior && card({ ...current.prior, label: '最近干预前' })}
      {current.marks.map((m, i) => card(m, i))}
      <div className="book-row branch-count">
        <h3>时间分支</h3>
        <small>
          {others.length + 1} / {maxBranches}
        </small>
      </div>
      <div className="mark current">
        <GitBranch />
        <div>
          <b>{current.name}</b>
          <small>{current.origin}</small>
        </div>
        <span>当前</span>
      </div>
      {others.map((o) => (
        <div key={o.name} className="mark">
          <div>
            <b>{o.name}</b>
            <small>{time(o.head.world.t)}</small>
          </div>
          <button disabled={running} title={'对比 ' + o.name} onClick={() => compare(o.name)}>
            对比
          </button>
          <button disabled={running} title={'切换至 ' + o.name} onClick={() => switchTo(o)}>
            切换
          </button>
          <button
            disabled={running}
            title={'删除分支 ' + o.name}
            onClick={() => {
              if (confirm('删除分支「' + o.name + '」及其中的快照？'))
                set({ dirty: true, journal: { current, others: others.filter((b) => b !== o) } })
            }}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      <p>
        {full ? '分支已满，请先删除不用的分支。' : '从快照创建分支会保留原来的进度。'}
        返回沙盒后存档，可一起保存分支与快照。
      </p>
    </aside>
  )
}
export function Notebook() {
  const { notebook, sceneName, running, w, journal, notice } = useGame()
  const [other, choose] = useState('')
  const reference = journal.others.find((o) => o.name === other) ?? journal.others[0]
  const compare = (name: string) => {
    choose(name)
    set({ notebook: '分支对比' })
  }
  return (
    <section className="notebook" aria-label="实验工具">
      <div className="book-bar">
        <button onClick={closeNotebook}>
          <ArrowLeft />
          返回沙盒
        </button>
        <div className="book-tabs">
          {tabs.map((tab, i) => {
            const Icon = [Activity, BookOpen, GitCompare][i]
            return (
              <button key={tab} aria-pressed={tab === notebook} onClick={() => set({ notebook: tab })}>
                <Icon />
                {tab}
              </button>
            )
          })}
        </div>
        <button className="primary" onClick={run}>
          {running ? <Pause /> : <Play />}
          {running ? '暂停模拟' : '播放模拟'}
        </button>
      </div>
      <div className="book-work">
        <div className="book-left">
          <div className="book-meta">
            <GitBranch />
            <b>{journal.current.name}</b>
            <span>{sceneName}</span>
            <Clock3 />
            {time(w.t)}
          </div>
          {notice && (
            <div className="book-alert">
              <span>{notice}</span>
              <button aria-label="关闭提示" onClick={() => set({ notice: '' })}>
                <X />
              </button>
            </div>
          )}
          {notebook === '守恒曲线' ? (
            <Chart />
          ) : notebook === '演化档案' ? (
            <Archive />
          ) : (
            <Comparison other={reference} compare={compare} />
          )}
        </div>
        <Shelf compare={compare} />
      </div>
    </section>
  )
}
