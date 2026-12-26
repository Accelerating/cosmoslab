import { useMemo } from 'react'
import { ChevronDown, ChevronUp, Orbit, Pause, Play, RotateCcw, Sparkles } from 'lucide-react'
import { lifeSpeed, stellarBody, trackAt, yearLabel } from './lifecycle'
import { SUN, type Body, type World } from './physics'
import { lifetime, starAt, solarRadius, type Star } from './stellar'
import { run, set, useGame, updateDraft, openNotebook, observe } from './store'
import { lifeScene } from './scenes'
import './life.css'

const fmt = (v: number) => String(+v.toPrecision(4))
export function LifeFields({ b }: { b: Body }) {
  const t = useGame((s) => s.w.t)
  const star = b.life && trackAt(b.life, t)
  const m = b.m / SUN
  if (b.proto || b.shed) return <small>原恒星或正在失去物质的恒星暂不使用孤立恒星模型。</small>
  if (star?.remnant)
    return (
      <div className="lab-data">
        <strong>
          {star.stage} · {yearLabel(star.age)}
        </strong>
        <small>
          初始质量 {fmt(star.initial)} M☉，当前温度 {fmt(star.temp)} K。遗骸随时间冷却。
        </small>
      </div>
    )
  const setAge = (initial: number, ratio: number) => {
    const next = stellarBody(b, initial, lifetime(initial) * ratio, t)
    updateDraft({}, { ...next, spin: b.spin, glow: b.glow })
  }
  const nearEnd = (m: number) => 1.1 - 30 / (365 * lifetime(m))
  return (
    <>
      <label className="row">
        随时间演化
        <input
          aria-label="随时间演化"
          type="checkbox"
          disabled={!star && !(m >= 0.8 && m <= 35)}
          checked={!!star}
          onChange={(e) => (e.target.checked ? setAge(m, 0) : updateDraft({}, { life: undefined }))}
        />
      </label>
      {!star ? (
        <small>适用初始质量 0.8–35 M☉。开启后从零龄主序开始，半径、温度与颜色由模型计算。</small>
      ) : (
        <>
          <div className="lab-data">
            <strong>
              {star.stage} · {yearLabel(star.age)}
            </strong>
            <small>
              半径 {fmt(star.radius / solarRadius)} R☉　有效温度 {fmt(star.temp)} K
            </small>
          </div>
          <label className="lab-range">
            初始质量<strong>{fmt(star.initial)} M☉</strong>
            <input
              aria-label="初始质量"
              type="range"
              min={0.8}
              max={35}
              step={0.1}
              value={star.initial}
              onChange={(e) => {
                const mass = e.target.valueAsNumber
                setAge(mass, star.ratio >= nearEnd(star.initial) - 1e-15 ? nearEnd(mass) : star.ratio)
              }}
            />
          </label>
          <label className="lab-range">
            星龄 / 主序寿命<strong>{fmt(star.ratio * 100)}%</strong>
            <input
              aria-label="星龄比例"
              type="range"
              min={0}
              max={nearEnd(star.initial)}
              step="any"
              value={star.ratio}
              onChange={(e) => setAge(star.initial, e.target.valueAsNumber)}
            />
          </label>
          <div className="choices life-ages">
            {['零龄', '主序末期', '巨星', '抛射前 30 天'].map((name, j) => (
              <button
                key={name}
                onClick={() => setAge(star.initial, [0, 0.96, 1.07, nearEnd(star.initial)][j])}
              >
                {name}
              </button>
            ))}
          </div>
          <small>
            距形成{star.ending}约 {yearLabel(Math.max(0, 1.1 * star.life - star.age))}
            。修改星龄会直接改变当前状态。合并或物质转移将结束孤立演化。
          </small>
        </>
      )}
    </>
  )
}
function Track({ star }: { star: Star }) {
  // Focus on the final 4% of the main sequence. Each series has its own log scale.
  const curves = useMemo(() => {
    const samples = Array.from({ length: 161 }, (_, j) =>
      starAt(star.initial, star.life * (0.96 + j / 1000)),
    )
    return (['radius', 'temp'] as const).map((key) => {
      const ys = samples.map((s) => Math.log10(Math.max(1, s[key])))
      const min = Math.min(...ys),
        max = Math.max(...ys)
      return ys.map((y, k) => [k * 1.75, 60 - (52 * (y - min)) / (max - min)].join(',')).join(' ')
    })
  }, [star.initial, star.life])
  const x = Math.min(1, Math.max(0, (star.ratio - 0.96) / 0.16)) * 280
  return (
    <div className="life-plot">
      <div>
        <span>半径</span>
        <span>温度</span>
        <small>末期轨迹 · 对数刻度</small>
      </div>
      <svg viewBox="0 0 280 68" preserveAspectRatio="none" aria-label="主序末期至遗骸的半径和温度">
        {[8, 34, 60].map((y) => (
          <path key={y} d={'M0 ' + y + 'H280'} stroke="#d4eeff22" />
        ))}
        {[70, 210, 245].map((x) => (
          <path key={x} d={'M' + x + ' 0V68'} stroke="#d4eeff3a" strokeDasharray="2 3" />
        ))}
        {curves.map((points, j) => (
          <polyline
            key={j}
            fill="none"
            stroke={j ? '#77d7ff' : '#ffae57'}
            strokeWidth={1.7}
            points={points}
          />
        ))}
        <path stroke="#fff" d={'M' + x + ' 0V68'} />
      </svg>
    </div>
  )
}
export function LifePanel({ restart }: { restart: (w: World, speed: number) => void }) {
  const s = useGame(),
    { w, foldLab } = s
  const b = w.bodies[0]
  if (
    s.sceneName !== '恒星一生' ||
    w.bodies.length !== 1 ||
    w.cloud ||
    !b.life ||
    s.environment ||
    s.panel
  )
    return null
  const star = trackAt(b.life, w.t)
  const countdown = 1.1 * star.life - star.age
  function start(m: number, ratio: number) {
    const world = lifeScene(m, ratio)
    world.high = w.high
    world.precision = w.precision
    world.simple = w.simple
    world.limit = w.limit
    restart(world, lifeSpeed(m))
  }
  return (
    <>
      {!foldLab && (
        <div className="life-caption">
          <span>
            {b.name}　/　{fmt(star.initial)} M☉
          </span>
          <h1>{star.stage}</h1>
          <small>星龄　{yearLabel(star.age)}</small>
        </div>
      )}
      <aside className={'panel right experiment life-panel' + (foldLab ? ' folded' : '')}>
        <button className="lab-head" onClick={() => set({ foldLab: !foldLab })}>
          <Sparkles />
          恒星生命周期{foldLab ? <ChevronDown /> : <ChevronUp />}
        </button>
        {!foldLab && (
          <>
            <div className="choices">
              {[1, 12, 30].map((m) => (
                <button
                  className={m === star.initial ? 'selected' : ''}
                  key={m}
                  onClick={() => start(m, 0.96)}
                >
                  {m} M☉
                </button>
              ))}
            </div>
            <div className="life-result">
              <b>{star.remnant ? '已形成' + star.stage : '预计形成' + star.ending}</b>
              <small>
                {star.remnant
                  ? '已抛出 ' + fmt(star.initial - star.mass) + ' M☉，抛出物不再参与引力'
                  : '距形成遗骸 ' + yearLabel(countdown)}
              </small>
            </div>
            <Track star={star} />
            <div className="life-grid">
              <span>
                当前质量<b>{fmt(star.mass)} M☉</b>
              </span>
              <span>
                {b.kind === '黑洞' ? '视界半径' : '半径'}
                <b>
                  {star.remnant
                    ? fmt(star.radius / 1000) + ' km'
                    : fmt(star.radius / solarRadius) + ' R☉'}
                </b>
              </span>
              <span>
                有效温度<b>{b.kind === '黑洞' ? '—' : fmt(star.temp) + ' K'}</b>
              </span>
              <span>
                光度<b>{fmt(star.lum)} L☉</b>
              </span>
            </div>
            <div className="split life-play">
              <button className="primary" onClick={run}>
                {s.running ? <Pause /> : <Play />}
                {s.running ? '暂停演化' : '播放演化'}
              </button>
              <button onClick={() => start(star.initial, star.remnant ? 0.96 : 1.093)}>
                <RotateCcw />
                {star.remnant ? '重演末期' : '临近抛射'}
              </button>
            </div>
            <button
              className="life-log"
              onClick={() => (star.stage === '黑洞' ? observe('黑洞观测', b) : openNotebook('演化档案'))}
            >
              <Orbit />
              {star.stage === '黑洞' ? '观测此黑洞' : '查看演化档案'}　›
            </button>
            <small>孤立单星近似 · 半径与抛射画面为示意</small>
          </>
        )}
      </aside>
    </>
  )
}
