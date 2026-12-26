import { bodyId } from './identity.ts'
import { fluidStats, labSpeed, type Hydro } from './hydro'
import { counts } from './matter'
import './hydro.css'
import { begin } from './journal'
import { overflow } from './accretion'
import { ChevronDown, ChevronUp, FastForward, Play, Pause, RotateCcw, Orbit, Zap } from 'lucide-react'
import { defaultSpeed, defaults, scene } from './scenes'
import { run, set, useGame, home } from './store'
import { fmt } from './Editor'
import { tide } from './encounters'
import { G, EARTH } from './physics'

function Range({
  name,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  name: string
  value: number
  min: number
  max: number
  step: number
  unit: string
  onChange: (n: number) => void
}) {
  return (
    <label className="lab-range">
      {name}
      <strong>
        {value}
        {unit}
      </strong>
      <input
        aria-label={name}
        type="range"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(+e.target.value)}
      />
    </label>
  )
}
const modes = [
  { label: '低速', speed: 1.2, angle: 5 },
  { label: '破碎', speed: 2.6, angle: 12 },
  { label: '斜掠', speed: 2, angle: 65 },
]
function FluidReadout({ c }: { c: Hydro }) {
  const { look, follow, w } = useGame()
  const { hot, rms, captured } = fluidStats(c)
  const id = w.experiment!.ids[1]
  const impact = c.mode === '行星碰撞'
  const active = follow === id
  const changeView = () => {
    home()
    if (!active) set({ follow: id })
  }
  return (
    <>
      <div className="hydro-report">
        <strong>
          {impact
            ? c.mixed
              ? '撞击加热'
              : '行星接近'
            : captured
              ? c.particles.length
                ? '部分物质已捕获'
                : '已全部捕获'
              : c.stretched
                ? '潮汐流展开'
                : '潮汐形变'}
        </strong>
        <span>
          {c.particles.length} / {c.count} 粒子
        </span>
        <div className="hydro-line">
          <i style={{ width: ((impact ? c.first : c.particles.length) * 100) / c.count + '%' }} />
        </div>
        <small>
          {impact
            ? '澜星与赤岩各占一半质量'
            : '捕获 ' + fmt((100 * captured) / c.mass, 4) + '% · ' + fmt(captured, 4) + ' kg'}
        </small>
        <div>
          均方根半径<b>{fmt(rms / 1000, 4)} km</b>
        </div>
        <div>
          累计黏性耗散<b>{fmt(c.dissipated, 4)} J</b>
        </div>
        <div className="specific-heat">
          最高单位质量耗散<b>{fmt(hot / 1e6, 4)} MJ/kg</b>
        </div>
        {c.mode === '黑洞吸积' && (
          <small>吸积区半径 {fmt(c.sink / 1000, 4)} km，区内物质并入中心质量。盘面发光为示意。</small>
        )}
      </div>
      <div className="split hydro-views">
        <button onClick={changeView} disabled={!c.particles.length}>
          {active ? '全景观察' : '跟随流体'}
        </button>
        <button onClick={() => set({ look: look === '科学' ? '电影' : '科学' })}>
          {look === '科学' ? '电影视图' : '粒子速度'}
        </button>
      </div>
    </>
  )
}
export function Experiment({ reset }: { reset: () => void }) {
  const s = useGame(),
    w = s.w,
    p = w.experiment
  if (!p || s.panel || s.environment || (w.cloud && s.cloudPanel)) return null
  const accretion = s.sceneName === '黑洞吸积'
  const tidal = s.sceneName === '潮汐解体'
  const pristine =
    !w.cloud &&
    !w.t &&
    !s.running &&
    !w.events.some((e) => !e.intervention || e.subjects?.length) &&
    (!!w.hydro || w.bodies.length === 2)
  const fluid = w.hydro
  const result = w.events.find((e) => e.encounter && e.from?.includes(p.ids[1]))?.encounter
  const moon = w.bodies.find((b) => b.id === p.ids[1]),
    host = w.bodies.find((b) => b.id === p.ids[0])
  const flow = accretion && moon && host && overflow(moon, [host])
  const stress = !accretion && moon && host ? tide(moon, host) : null
  const count = w.bodies.filter((b) => b.debris).length
  function configure(patch: Partial<NonNullable<typeof p>>) {
    if (!p) return
    const next = scene(s.sceneName, { ...defaults, ...p, ...patch })
    const world = {
      ...next,
      high: w.high,
      precision: w.precision,
      god: w.god,
      simple: w.simple,
      limit: w.limit,
    }
    // Parameter changes at the start of a run retain the identity of both subjects.
    world.experiment!.ids = [...p.ids]
    if (patch.donor && patch.donor !== (p.donor ?? '恒星')) world.experiment!.ids[1] = bodyId()
    world.bodies.forEach((b, i) => {
      b.id = world.experiment!.ids[i]
    })
    const speed =
      next.hydro && !fluid
        ? labSpeed(next.hydro.mode)
        : !next.hydro && fluid
          ? defaultSpeed(s.sceneName)
          : s.speed
    const { current, others } = s.journal
    const fresh = begin(world, speed, current.name, current.origin)
    const preserve = current.marks.length || others.length
    set({
      w: world,
      speed,
      journal: {
        current: preserve
          ? { ...fresh.current, marks: current.marks, prior: { world: w, speed: s.speed } }
          : fresh.current,
        others,
      },
      selected: '',
      ref: '',
      forecast: [],
      history: [],
      dirty: true,
    })
    home()
    if (tidal && world.hydro) set({ follow: p.ids[1] })
  }
  const folded = s.foldLab
  const warp = tidal ? 21600 : 3600
  const canWarp =
    (result?.stream || result?.kind === '破碎') && count > 0 && (!s.running || s.speed < warp)
  return (
    <aside
      className={
        'panel right experiment encounter-panel' +
        (pristine ? ' configuring' : '') +
        (folded ? ' folded' : '')
      }
    >
      <button className="lab-head" onClick={() => set({ foldLab: !folded })}>
        {tidal || accretion ? <Orbit /> : <Zap />}
        {s.sceneName}实验{folded ? <ChevronDown /> : <ChevronUp />}
      </button>
      {!folded && (
        <>
          {pristine && !w.simple && (
            <div className="choices hydro-switch">
              <button
                aria-pressed={!fluid}
                className={!fluid ? 'selected' : ''}
                onClick={() => fluid && configure({ resolution: undefined })}
              >
                快速模拟
              </button>
              <button
                aria-pressed={!!fluid}
                className={fluid ? 'selected' : ''}
                onClick={() => !fluid && configure({ resolution: 128 })}
              >
                流体模拟
              </button>
            </div>
          )}
          {fluid && pristine && (
            <div className="hydro-count">
              粒子数
              <div className="choices">
                {counts.map((n) => (
                  <button
                    key={n}
                    aria-label={n + ' 个流体粒子'}
                    className={fluid.count === n ? 'selected' : ''}
                    onClick={() => configure({ resolution: n })}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          )}
          {w.simple && <small>仅合并模式已开启，破碎、潮汐和吸积暂停。可在设置中关闭。</small>}
          {accretion && pristine && (
            <div className="split presets">
              {(['恒星', '气态行星'] as const).map((donor) => (
                <button
                  key={donor}
                  className={(p.donor ?? '恒星') === donor ? 'chosen' : ''}
                  onClick={() => configure({ donor })}
                >
                  {donor === '恒星' ? '恒星' : '发光气态行星'}
                </button>
              ))}
            </div>
          )}
          {!accretion && pristine && (
            <>
              <div className="split presets">
                {tidal
                  ? [0.72, 0.95, 1.2].map((distance, i) => (
                      <button
                        key={i}
                        className={p.distance === distance ? 'chosen' : ''}
                        onClick={() => configure({ distance })}
                      >
                        {['内侧', '近临界', '外侧'][i]}
                      </button>
                    ))
                  : modes.map(({ label, speed, angle }) => (
                      <button
                        key={label}
                        className={p.speed === speed && p.angle === angle ? 'chosen' : ''}
                        onClick={() => configure({ speed, angle })}
                      >
                        {label}
                      </button>
                    ))}
              </div>
              {tidal ? (
                <Range
                  name="轨道半径"
                  value={p.distance}
                  min={0.6}
                  max={1.4}
                  step={0.01}
                  unit=" × 临界距离"
                  onChange={(distance) => configure({ distance })}
                />
              ) : (
                <>
                  <Range
                    name="接触速度"
                    value={p.speed}
                    min={1}
                    max={4}
                    step={0.05}
                    unit=" × 逃逸速度"
                    onChange={(speed) => configure({ speed })}
                  />
                  <Range
                    name="撞击角度"
                    value={p.angle}
                    min={0}
                    max={80}
                    step={1}
                    unit="°"
                    onChange={(angle) => configure({ angle })}
                  />
                </>
              )}
            </>
          )}
          {w.cloud && (
            <button className="wide" onClick={() => set({ cloudPanel: true })}>
              查看物质云
            </button>
          )}
          {fluid ? (
            <FluidReadout c={fluid} />
          ) : (
            <div className="lab-data">
              {accretion ? (
                <>
                  {flow && moon ? (
                    <>
                      <strong>
                        {w.simple
                          ? '仅合并模式'
                          : flow.rate
                            ? '外层溢出'
                            : moon.shed
                              ? '剥离结束'
                              : '潮汐拉伸'}{' '}
                        · 剩余 {fmt((100 * moon.m) / (moon.m + (moon.shed ?? 0)), 4)}%
                      </strong>
                      <small>
                        洛希瓣填充率 {fmt(flow.fill * 100, 4)}%<br />
                        物质转移 {fmt(w.simple ? 0 : flow.rate * moon.m, 3)} kg/s
                      </small>
                    </>
                  ) : (
                    <strong>
                      {host && w.events.some((e) => e.from?.includes(p.ids[1]) && e.to === host.id)
                        ? '天体瓦解 · 吸积盘冷却中'
                        : '实验天体已更改'}
                    </strong>
                  )}
                  <small>填充率超过 100% 时，外层开始流向黑洞。物质流和吸积盘为示意。</small>
                </>
              ) : result ? (
                <>
                  <strong>
                    {result.kind} · {count} 个在场碎块
                  </strong>
                  {result.kind === '潮汐解体' ? (
                    <small>
                      初始碎块 {result.products.length} 个，参与多体引力。
                      {result.stream && '细尘按圆轨道示意剪切，无质量。'}
                    </small>
                  ) : (
                    <>
                      <small>
                        接触 {fmt(result.speed / 1000, 4)} km/s　{fmt(result.angle, 3)}°<br />
                        表层吸热 {fmt(result.heat, 3)} J
                      </small>
                      {result.limited && <small>碎块额度或空间不足，按合并处理。</small>}
                      {result.kind === '破碎' && (
                        <small>
                          再聚集 {w.events.filter((e) => e.encounter?.kind === '再聚集').length} 次
                        </small>
                      )}
                    </>
                  )}
                </>
              ) : tidal && stress ? (
                <>
                  <strong>
                    {stress.ratio > 1 ? '临界距离内' : '临界距离外'} · 潮汐累积{' '}
                    {Math.round((moon?.strain ?? 0) * 100)}%
                  </strong>
                  <small>
                    当前 {Math.round(stress.d / 1000)} km　临界 {Math.round(stress.radius / 1000)} km
                  </small>
                  {!w.simple && s.paths && <small>虚线标出考虑材料强度的解体临界距离。</small>}
                </>
              ) : pristine ? (
                <>
                  <strong>
                    预计接触 {fmt((p.speed * Math.sqrt((2 * G * EARTH) / 6371000)) / 1000, 4)} km/s
                  </strong>
                  <small>0° 为正面相撞。增大角度可观察擦碰。</small>
                </>
              ) : (
                <strong>等待接触或解体</strong>
              )}
            </div>
          )}
          <div className="split lab-controls">
            {canWarp ? (
              <button
                className="primary"
                onClick={() => set({ speed: warp, running: true, dirty: true })}
              >
                <FastForward />
                {tidal ? '快进成环' : '快进观察'}
              </button>
            ) : (
              <button className="primary" onClick={run}>
                {s.running ? <Pause /> : <Play />}
                {s.running ? '暂停实验' : pristine ? '开始实验' : '继续实验'}
              </button>
            )}
            {!pristine && (
              <button onClick={reset}>
                <RotateCcw />
                重做实验
              </button>
            )}
          </div>
          {fluid && <small className="hydro-note">三维 SPH · 无材料强度 · 仅限预设初值</small>}
        </>
      )}
    </aside>
  )
}
