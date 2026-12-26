import { picture } from './performance'
import { stellarBody } from './lifecycle'
import { useState, useEffect, useRef } from 'react'
import { ChevronLeft, Info, Orbit, Pause, Play, Plus, RotateCcw, Sun, X } from 'lucide-react'
import { SUN, schwarz } from './physics'
import { template } from './scenes'
import { get, set, openEditor } from './store'
import { fmt } from './Editor'
import {
  ageAt,
  progressAt,
  defaultStudy,
  diskStats,
  starAt,
  tint,
  solarRadius,
  type Mode,
  type Study,
  type Star,
} from './stellar'
import { observationRenderer } from './observatorySky'
import './observatory.css'

const years = (y: number) =>
  y >= 1e8 ? fmt(y / 1e8, 4) + ' 亿年' : y >= 1e4 ? fmt(y / 1e4, 4) + ' 万年' : fmt(y, 4) + ' 年'
const km = (r: number) => fmt(r / 1000, 4) + ' km'
const time = (s: number) =>
  s < 1 ? fmt(s * 1000, 4) + ' ms' : s < 3600 ? fmt(s, 4) + ' 秒' : fmt(s / 3600, 4) + ' 小时'
function Slider({
  name,
  value,
  text,
  min,
  max,
  step,
  onChange,
}: {
  name: string
  value: number
  text: string
  min: number
  max: number
  step: number
  onChange: (v: number) => void
}) {
  return (
    <label className="study-slide">
      {name}
      <b>{text}</b>
      <input
        aria-label={name}
        aria-valuetext={text}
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
const modes: Mode[] = ['恒星演化', '黑洞观测']
function starRadius(star: Star) {
  return star.remnant ? km(star.radius) : fmt(star.radius / solarRadius, 3) + ' R☉'
}
export function Observatory({ initial }: { initial: Mode }) {
  const [mode, switchMode] = useState(initial)
  const [s, update] = useState(get().study ?? defaultStudy)
  const [playing, play] = useState(initial === '黑洞观测')
  const [info, show] = useState(false)
  const [failed, fail] = useState(false)
  const compact = mode === '黑洞观测'
  const age = ageAt(s.masses, s.progress)
  const stars = s.masses.map((m) => starAt(m, age))
  const stats = diskStats(s.mass, s.feed)
  const ref = useRef<HTMLCanvasElement>(null)
  const elapsed = useRef(0)
  const live = useRef({ s, stars, playing, compact })
  live.current = { s, stars, playing, compact }
  const patch = (x: Partial<Study>) => update((v) => ({ ...v, ...x }))
  const close = () => set({ observing: undefined, study: s })
  function tab(m: Mode) {
    switchMode(m)
    play(m === '黑洞观测')
    show(false)
  }
  function toggle() {
    if (!compact && s.progress >= 1) patch({ progress: 0 })
    play(!playing)
  }
  function put(star?: Star) {
    const black = !star || star.stage === '黑洞'
    const body = template(black ? '黑洞' : '恒星')
    body.m = (star?.mass ?? s.mass) * SUN
    body.r = black ? schwarz(body.m) : star!.radius
    body.name = black
      ? '黑洞 · ' + fmt(body.m / SUN, 3) + ' M☉'
      : star!.stage + ' · ' + fmt(star!.mass, 3) + ' M☉'
    if (!black) {
      body.stellarK = star!.temp
      body.color = tint(star!.temp)
    }
    close()
    set({ environment: false })
    openEditor(star ? stellarBody(body, star.initial, star.age, get().w.t) : body, true)
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (info) show(false)
        else close()
      }
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        if (!e.repeat) toggle()
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  useEffect(() => {
    const canvas = ref.current!
    let renderer: ReturnType<typeof observationRenderer> | undefined
    try {
      if (canvas.getContext('webgl2')) renderer = observationRenderer(canvas)
    } catch {
      fail(true)
    }
    if (!renderer) fail(true)
    let last = performance.now(),
      raf = 0
    function frame(now: number) {
      const { s, stars, compact, playing } = live.current
      const dt = Math.min(0.08, (now - last) / 1000)
      last = now
      if (playing && !document.hidden) {
        elapsed.current += dt
        if (!compact) {
          update((prev) => ({ ...prev, progress: Math.min(1, prev.progress + dt / 24) }))
          if (s.progress >= 1) play(false)
        }
      }
      renderer?.draw(
        s,
        stars,
        elapsed.current,
        (elapsed.current * Math.PI) / 3,
        compact,
        picture(get().device, get().autoLevel) === '高清',
      )
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      renderer?.destroy()
    }
  }, [])
  function jump(factor: number, star: Star) {
    play(false)
    patch({ progress: progressAt(s.masses, star.life * factor) })
  }
  const presets: [string, number, number][] = [
    ['类太阳', 1, 3],
    ['超新星', 1, 12],
    ['引力坍缩', 12, 30],
  ]
  return (
    <section className={'observatory' + (compact ? ' compact' : '')} aria-label="天体观测台">
      <div className="study-top">
        <button onClick={close}>
          <ChevronLeft />
          返回沙盒
        </button>
        <div className="study-tabs">
          {modes.map((m) => (
            <button key={m} className={m === mode ? 'lit' : ''} onClick={() => tab(m)}>
              {m === '恒星演化' ? <Sun /> : <Orbit />}
              {m}
            </button>
          ))}
        </div>
        <button aria-label="模型说明" onClick={() => show(!info)}>
          <Info />
          <span>模型说明</span>
        </button>
      </div>
      <div className="study-stage">
        <canvas ref={ref} aria-label={compact ? '吸积盘光线追踪' : '同龄恒星演化对照'} />
        {failed && <div className="study-fail">三维画面需要 WebGL 2，仍可调整参数查看计算结果。</div>}
        <div className="study-caption">
          {compact ? (
            <>
              <small>非旋转黑洞 · 远处观测</small>
              <strong>{fmt(s.mass, 4)} M☉</strong>
            </>
          ) : (
            <>
              <small>共同年龄 · 半径示意</small>
              <strong>{years(age)}</strong>
            </>
          )}
        </div>
        {!compact ? (
          <div className="study-readings">
            {stars.map((star, i) => (
              <div key={i}>
                <strong>
                  <em>{i ? 'B' : 'A'}</em> {star.stage}
                </strong>
                <span>
                  {fmt(star.mass, 3)} M☉　·　{starRadius(star)}
                </span>
                <small>
                  {star.temp ? fmt(star.temp, 4) + ' K　·　' + fmt(star.lum, 3) + ' L☉' : '无恒星辐射'}
                </small>
              </div>
            ))}
          </div>
        ) : (
          <div className="disk-measures">
            <div>
              <small>视界半径</small>
              {km(stats.rs)}
            </div>
            <div>
              <small>盘内缘半径</small>
              {km(stats.inner)}
            </div>
            <div>
              <small>内缘轨道周期</small>
              {time(stats.period)}
            </div>
          </div>
        )}
      </div>
      <aside className="study-panel">
        <div className="study-head">
          <h2>{compact ? '吸积盘参数' : '初始质量'}</h2>
          <button
            title="恢复观测默认值"
            onClick={() => {
              play(false)
              elapsed.current = 0
              update(
                compact
                  ? { ...defaultStudy, masses: s.masses, progress: s.progress }
                  : { ...s, masses: defaultStudy.masses, progress: defaultStudy.progress },
              )
            }}
          >
            <RotateCcw />
          </button>
        </div>
        {compact ? (
          <>
            <div className="study-presets">
              {[10, 4e6, 6.5e9].map((m, i) => (
                <button key={m} className={s.mass === m ? 'lit' : ''} onClick={() => patch({ mass: m })}>
                  {['10 M☉', '400 万', '65 亿'][i]}
                </button>
              ))}
            </div>
            <Slider
              name="黑洞质量"
              text={fmt(s.mass, 4) + ' M☉'}
              min={-2}
              max={11}
              step={0.01}
              value={Math.log10(s.mass)}
              onChange={(v) => patch({ mass: 10 ** v })}
            />
            <Slider
              name="观测倾角"
              text={s.inclination + '°'}
              min={0}
              max={89}
              step={1}
              value={s.inclination}
              onChange={(inclination) => patch({ inclination })}
            />
            <Slider
              name="吸积率"
              text={Math.round(s.feed * 100) + '% 爱丁顿'}
              min={0}
              max={1}
              step={0.01}
              value={s.feed}
              onChange={(feed) => patch({ feed })}
            />
            {(['lens', 'disk', 'doppler'] as const).map((k, i) => (
              <label className="row" key={k}>
                {['引力透镜', '显示吸积盘', '多普勒增亮'][i]}
                <input type="checkbox" checked={s[k]} onChange={() => patch({ [k]: !s[k] })} />
              </label>
            ))}
            <small className="study-note">
              供料 {fmt(stats.rate, 3)} kg/s　·　光度 {fmt(stats.luminosity, 3)} W<br />
              画幅随视界半径缩放，内缘每 6 秒转一圈。
            </small>
            <button className="primary wide" onClick={() => put()}>
              <Plus />
              放置此质量的黑洞
            </button>
          </>
        ) : (
          <>
            <div className="study-presets">
              {presets.map(([label, a, b]) => (
                <button
                  key={label}
                  className={s.masses[0] === a && s.masses[1] === b ? 'lit' : ''}
                  onClick={() => {
                    play(false)
                    patch({ masses: [a, b], progress: 0 })
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {stars.map((star, i) => (
              <div className="study-track" key={i}>
                <Slider
                  name={i ? '恒星 B' : '恒星 A'}
                  text={fmt(star.initial, 4) + ' M☉'}
                  min={0.8}
                  max={35}
                  step={0.1}
                  value={star.initial}
                  onChange={(m) => {
                    play(false)
                    const masses: [number, number] = [...s.masses]
                    masses[i] = m
                    patch({ masses, progress: progressAt(masses, age) })
                  }}
                />
                <small>
                  主序寿命约 {years(star.life)}　·　{star.ending}
                </small>
                <div className="study-presets">
                  {[0.5, 1.079, 1.117].map((f, j) => (
                    <button key={j} title={'跳至' + years(star.life * f)} onClick={() => jump(f, star)}>
                      {['主序', '膨胀', '遗骸'][j]}
                    </button>
                  ))}
                </div>
                {star.stage === '黑洞' ? (
                  <button
                    className="study-action"
                    onClick={() => {
                      patch({ mass: star.mass })
                      tab('黑洞观测')
                    }}
                  >
                    观测此黑洞　›
                  </button>
                ) : (
                  <button className="study-action" onClick={() => put(star)}>
                    将 {i ? 'B' : 'A'} 放入沙盒　›
                  </button>
                )}
              </div>
            ))}
            <small className="study-note">
              共用分段时间轴，点击阶段可同步比较。放入沙盒后从当前星龄继续演化。
            </small>
          </>
        )}
      </aside>
      <div className="study-time">
        <button className="play" aria-label={playing ? '暂停观测' : '播放观测'} onClick={toggle}>
          {playing ? <Pause /> : <Play />}
        </button>
        {compact ? (
          <Slider
            name="画面缩放"
            text={s.zoom.toFixed(2) + ' ×'}
            value={s.zoom}
            min={0.6}
            max={2.4}
            step={0.01}
            onChange={(zoom) => patch({ zoom })}
          />
        ) : (
          <Slider
            name="演化进度"
            text={years(age)}
            value={s.progress}
            min={0}
            max={1}
            step={0.0001}
            onChange={(progress) => {
              play(false)
              patch({ progress })
            }}
          />
        )}
      </div>
      {info && (
        <div className="study-info glass">
          <div className="study-head">
            <h2>模型说明</h2>
            <button onClick={() => show(false)}>
              <X />
            </button>
          </div>
          <p>
            观测台使用独立时间，原宇宙已暂停。返回后使用存档可保留参数。放入沙盒会打开新天体编辑器，确认前不会改变原有天体。
          </p>
          {compact ? (
            <p>
              按史瓦西时空预计算光线，追踪光线与薄盘的前三次交点。当前黑洞的临界光线冲量参数为{' '}
              {km(stats.shadow)}
              。关闭透镜可对照直线光路。光度由给定供料估算，颜色与旋转速度为示意。吸积盘不消耗原宇宙物质，未模拟磁场、黑洞自转或流体。沙盒仍在
              100 倍史瓦西半径处暂停。
            </p>
          ) : (
            <p>
              按初始质量估算主序寿命，之后压缩为巨星、抛射或坍缩和遗骸阶段。8 与 25
              太阳质量为示意分界。半径按对数缩放，忽略金属丰度、伴星相互作用与详细核反应。遗骸光度只计中心天体。放入沙盒的恒星保留当前星龄，随后按沙盒时间继续演化。
            </p>
          )}
        </div>
      )}
    </section>
  )
}
