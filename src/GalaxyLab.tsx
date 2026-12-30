import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, Play, Pause, RotateCcw, Orbit, Eye, Maximize, Minimize } from 'lucide-react'
import {
  dt,
  galaxyCounts,
  galaxyDefault,
  galaxyPresets,
  maxTime,
  type GalaxyFrame,
  type GalaxyRecipe,
} from './galaxy'
import { galaxyRenderer } from './galaxySky'
import { get } from './store'
import { picture } from './performance'
import './galaxy.css'

const fmt = (n: number, digits = 1) => n.toFixed(digits)
function Range({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  onChange: (n: number) => void
}) {
  return (
    <label className="galaxy-range">
      <span>
        {label}
        <b>
          {value}
          {unit}
        </b>
      </span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
      />
    </label>
  )
}
export default function GalaxyLab({ close }: { close: () => void }) {
  const [recipe, edit] = useState<GalaxyRecipe>(() => ({
    ...galaxyDefault,
    count: window.innerWidth < 700 ? 4000 : galaxyDefault.count,
  }))
  const [run, setRun] = useState(() => ({ recipe: { ...recipe }, generation: 0 }))
  const [playing, play] = useState(false)
  const [rate, setRate] = useState(60)
  const [frame, show] = useState<Omit<GalaxyFrame, 'positions'>>()
  const [error, fail] = useState('')
  const [graphics, graphicsFail] = useState(false)
  const [orbit, setOrbit] = useState(false)
  const [immersive, immerse] = useState(false)
  const [actual, setActual] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const render = useRef<ReturnType<typeof galaxyRenderer> | undefined>(undefined)
  const live = useRef({ playing, rate })
  live.current = { playing, rate }
  const dirty = JSON.stringify(recipe) !== JSON.stringify(run.recipe)
  const complete = (frame?.t ?? 0) >= maxTime
  const patch = (p: Partial<GalaxyRecipe>) => edit((r) => ({ ...r, ...p }))
  function reset(next: GalaxyRecipe = recipe) {
    play(false)
    edit({ ...next })
    show(undefined)
    fail('')
    setActual(0)
    setOrbit(false)
    setRun((r) => ({ recipe: { ...next }, generation: r.generation + 1 }))
  }
  function toggle() {
    if (complete) {
      reset(run.recipe)
      return
    }
    play((v) => !v)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (immersive) immerse(false)
        else close()
        return
      }
      if (
        e.code === 'Space' &&
        !e.repeat &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLSelectElement) &&
        !(e.target instanceof HTMLButtonElement)
      ) {
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [close, immersive, complete])
  useEffect(() => {
    const element = canvas.current!
    let renderer: ReturnType<typeof galaxyRenderer> | undefined, worker: Worker | undefined
    let lost = false,
      slowFrames = 0,
      fpsAnchor = 0,
      frames = 0
    let disposed = false,
      busy = true,
      raf = 0,
      last = performance.now(),
      acc = 0,
      requested = 0,
      measured = 0,
      measuredT = 0
    graphicsFail(false)
    try {
      if (element.getContext('webgl2')) {
        renderer = galaxyRenderer(
          element,
          run.recipe.count,
          picture(get().device, get().autoLevel) === '省电',
        )
        render.current = renderer
      } else graphicsFail(true)
    } catch {
      graphicsFail(true)
    }
    const loss = (e: Event) => {
      e.preventDefault()
      lost = true
      graphicsFail(true)
      play(false)
    }
    element.addEventListener('webglcontextlost', loss)
    function failed() {
      if (disposed) return
      play(false)
      fail('星系计算线程不可用。可重新开始实验。')
      worker?.terminate()
      worker = undefined
    }
    try {
      worker = new Worker(new URL('./galaxyWorker.ts', import.meta.url), {
        type: 'module',
      })
      worker.onerror = worker.onmessageerror = failed
      worker.onmessage = ({ data }: { data: { generation: number; frame: GalaxyFrame } }) => {
        if (disposed || data.generation !== run.generation) return
        busy = false
        const { positions, ...reading } = data.frame
        renderer?.update(data.frame)
        show(reading)
        const now = performance.now()
        if (!measured) {
          measured = now
          measuredT = reading.t
        } else if (now - measured >= 600) {
          setActual(((reading.t - measuredT) * 1000) / (now - measured))
          measured = now
          measuredT = reading.t
        }
        if (reading.t >= maxTime) play(false)
      }
      worker.postMessage({
        type: 'init',
        recipe: run.recipe,
        generation: run.generation,
      })
    } catch {
      failed()
    }
    function draw(now: number) {
      const seconds = Math.min(0.1, Math.max(0, (now - last) / 1000))
      last = now
      if (live.current.playing && !document.hidden && worker) {
        acc = Math.min(24, acc + (seconds * live.current.rate) / dt)
        const steps = Math.min(24, Math.floor(acc))
        if (!busy && steps >= 1 && now - requested >= 30) {
          busy = true
          requested = now
          acc -= steps
          worker.postMessage({
            type: 'advance',
            steps,
            generation: run.generation,
          })
        }
      } else {
        acc = 0
        measured = 0
      }
      if (!lost) {
        if (live.current.playing && !document.hidden) {
          if (!fpsAnchor) fpsAnchor = now
          frames++
          if (now - fpsAnchor >= 1000) {
            const fps = (frames * 1000) / (now - fpsAnchor)
            slowFrames = fps < 30 ? slowFrames + 1 : 0
            if (slowFrames >= 2) {
              renderer?.lowerResolution()
              slowFrames = 0
            }
            fpsAnchor = now
            frames = 0
          }
        } else {
          fpsAnchor = frames = slowFrames = 0
        }
        renderer?.draw()
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      worker?.terminate()
      element.removeEventListener('webglcontextlost', loss)
      renderer?.destroy()
      render.current = undefined
    }
  }, [run])
  const changeOrbit = () => {
    setOrbit((v) => {
      render.current?.orbit(!v)
      return !v
    })
  }
  return (
    <section className={'galaxy-lab' + (immersive ? ' immersive' : '')} aria-label="星系碰撞">
      <div className="galaxy-top">
        <button title="返回沙盒" onClick={close}>
          <ChevronLeft /> 返回沙盒
        </button>
        <div className="galaxy-title">
          <Orbit />
          <span>星系碰撞</span>
          <small>引力交会实验</small>
        </div>
        <button title={immersive ? '显示参数' : '沉浸视图'} onClick={() => immerse(!immersive)}>
          {immersive ? <Minimize /> : <Maximize />}
          <span>{immersive ? '显示参数' : '沉浸视图'}</span>
        </button>
      </div>
      <div className="galaxy-stage">
        <canvas ref={canvas} aria-label="双星系三维模拟" />
        <div className="galaxy-caption">
          <small>双星系 / 限制性引力模拟</small>
          <strong>
            {frame ? fmt(frame.t, 0) : '0'} <em>百万年</em>
          </strong>
          <div className="galaxy-origin">
            <i /> 星系 A <i /> 星系 B
          </div>
        </div>
        {graphics && (
          <div className="galaxy-alert" role="status">
            设备不支持 WebGL 2 或图形上下文已丢失。仍可查看模拟读数；重新开始可重试画面。
          </div>
        )}
        {error && (
          <div className="galaxy-alert" role="alert">
            {error}
          </div>
        )}
        <div className="galaxy-bottom">
          <div className="galaxy-view">
            <button onClick={() => render.current?.view(false)}>
              <Eye /> 斜视
            </button>
            <button onClick={() => render.current?.view(true)}>俯视</button>
            <button aria-pressed={orbit} onClick={changeOrbit}>
              自动环绕
            </button>
          </div>
          <div className="galaxy-readings">
            <span>
              核心间距 <b>{frame ? fmt(frame.distance) : '—'}</b> kpc
            </span>
            <span>
              最小间距 <b>{frame ? fmt(frame.closest) : '—'}</b> kpc
            </span>
            <span>
              超出原盘范围{' '}
              <b>
                {frame ? fmt(frame.dispersed[0] * 100, 0) : '—'} /{' '}
                {frame ? fmt(frame.dispersed[1] * 100, 0) : '—'}%
              </b>
            </span>
          </div>
        </div>
      </div>
      <aside className="galaxy-panel">
        <h3>创造一次交会</h3>
        <p>改变初始条件，观察旋臂如何伸展、扭曲和形成潮汐尾。拖动画面旋转，滚轮缩放。</p>
        <div className="galaxy-presets">
          {Object.entries(galaxyPresets).map(([name, p]) => (
            <button
              key={name}
              onClick={() => reset({ ...p, count: recipe.count, seed: recipe.seed })}
            >
              {name}
            </button>
          ))}
        </div>
        <Range
          label="B / A 质量比"
          value={recipe.massRatio}
          min={0.25}
          max={2}
          step={0.05}
          onChange={(massRatio) => patch({ massRatio })}
        />
        <Range
          label="初始横向偏移"
          value={recipe.offset}
          min={0}
          max={30}
          step={1}
          unit=" kpc"
          onChange={(offset) => patch({ offset })}
        />
        <Range
          label="初始相对速度"
          value={recipe.speed}
          min={100}
          max={400}
          step={10}
          unit=" km/s"
          onChange={(speed) => patch({ speed })}
        />
        <Range
          label="B 盘面倾角"
          value={recipe.tilt}
          min={0}
          max={90}
          step={5}
          unit="°"
          onChange={(tilt) => patch({ tilt })}
        />
        <label className="galaxy-toggle">
          <input
            type="checkbox"
            checked={recipe.reverse}
            onChange={(e) => patch({ reverse: e.target.checked })}
          />{' '}
          B 星系逆向自转
        </label>
        <label className="galaxy-select">
          恒星示踪粒子
          <select
            aria-label="恒星示踪粒子"
            value={recipe.count}
            onChange={(e) => patch({ count: +e.target.value as GalaxyRecipe['count'] })}
          >
            {galaxyCounts.map((n) => (
              <option key={n} value={n}>
                {n.toLocaleString()}
              </option>
            ))}
          </select>
        </label>
        <label className="galaxy-select">
          随机种子
          <input
            type="number"
            aria-label="星系随机种子"
            min={0}
            max={999999}
            value={recipe.seed}
            onChange={(e) =>
              patch({
                seed: Math.max(0, Math.min(999999, Math.floor(+e.target.value) || 0)),
              })
            }
          />
        </label>
        <button className="primary galaxy-apply" onClick={() => reset()}>
          {dirty ? '应用初值并重置' : '重置初值'}
        </button>
        <details className="galaxy-model">
          <summary>物理模型与边界</summary>
          <p>
            两座星系采用移动的球对称 Plummer
            引力势；示踪恒星只受力、不提供引力。计算核心相互引力与每颗粒子轨道，使用固定步长 0.5 Myr
            的跃蛙积分。没有计算气体、星际物质碰撞、动力摩擦、恒星诞生或最终并合。颜色仅区分来源，超出原盘范围不等于已逃逸。此实验独立于主沙盒。
          </p>
          <p>核心 A 有效质量 5×10¹¹ M☉，B 按质量比变化。模拟最多 15 亿年，可用低粒子档减轻负载。</p>
        </details>
      </aside>
      <div className="galaxy-time">
        <button
          title={playing ? '暂停星系模拟' : '播放星系模拟'}
          disabled={!frame || !!error}
          onClick={toggle}
        >
          {playing ? <Pause /> : <Play />}
          {playing ? '暂停' : complete ? '重播' : '播放'}
        </button>
        <button title="重新开始星系实验" onClick={() => reset(run.recipe)}>
          <RotateCcw /> 重播
        </button>
        <select aria-label="星系时间流速" value={rate} onChange={(e) => setRate(+e.target.value)}>
          {[10, 30, 60, 120].map((n) => (
            <option key={n} value={n}>
              {n} 百万年/秒
            </option>
          ))}
        </select>
        <progress max={maxTime} value={frame?.t ?? 0} aria-label="星系演化进度" />
        <small>
          {playing ? '实际 ' + fmt(actual, 0) + ' 百万年/秒' : '已暂停'} · 计算{' '}
          {frame ? fmt(frame.ms) : '—'} ms
        </small>
      </div>
    </section>
  )
}
