import { useState, useSyncExternalStore } from 'react'
import { Activity, Atom, Monitor, Volume2, Settings2, X, Play, VolumeX } from 'lucide-react'
import { change, configureDevice, set, tell, useGame } from './store'
import { levels, precision, settings, steps, type Precision } from './precision'
import { stats, picture, detail, qualities } from './performance'
import { sounds, sound } from './sound'
import './settings.css'

export function Switch({
  name,
  checked,
  action,
}: {
  name: string
  checked: boolean
  action: () => void
}) {
  return (
    <label className="row">
      {name}
      <input type="checkbox" checked={checked} onChange={action} />
    </label>
  )
}
const descriptions = {
  性能: '适合大型系统初探。放宽轨道步长，保留接触检查和流体稳定性限制。',
  标准: '适合日常模拟，按天体间距与相对速度自动细分步长。',
  高精度: '减小轨道、流体和气候步长，适合近距离交会和长期轨道观察。',
  科学实验: '步长限制最严格，适合检验结果是否收敛。实际流速可能下降。',
}
function Physics() {
  const s = useGame(),
    level = precision(s.w),
    profile = steps[level]
  const choose = (next: Precision) => {
    if (level !== next) change({ ...s.w, ...settings(next) }, '物理精度切换至' + next, [], [], true)
  }
  return (
    <>
      <h4>
        物理精度 <span>步长倍数相对标准档</span>
      </h4>
      <div className="choices levels">
        {levels.map((name) => (
          <button
            key={name}
            aria-pressed={level === name}
            className={level === name ? 'selected' : ''}
            onClick={() => choose(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="precision-readout">
        <div>
          轨道步长上限 <b>×{+(profile.orbit / steps.标准.orbit).toFixed(3)}</b>
        </div>
        <div>
          流体步长上限 <b>×{profile.fluid}</b>
        </div>
        <small>{descriptions[level]}</small>
      </div>
      <h4>运行模式</h4>
      <Switch
        name="上帝模式"
        checked={s.w.god}
        action={() => {
          if (
            s.w.god &&
            s.w.bodies.some((b) => b.fixed) &&
            !confirm('进入自然模式将解除全部固定，是否继续？')
          )
            return
          change(
            { ...s.w, god: !s.w.god, bodies: s.w.bodies.map((b) => ({ ...b, fixed: false })) },
            s.w.god ? '进入自然模式，解除固定' : '开启上帝模式',
            s.w.bodies.filter((b) => b.fixed),
          )
        }}
      />
      <small>上帝模式允许在编辑面板固定位置。固定期间系统受外力干预。</small>
      <h4>碰撞与潮汐</h4>
      {s.w.hydro ? (
        <small>流体模拟以粒子计算压力和冲击。切回快速模拟可设置碎块和合并规则。</small>
      ) : (
        <>
          {' '}
          <Switch
            name="仅合并"
            checked={!!s.w.simple}
            action={() =>
              change(
                { ...s.w, simple: !s.w.simple, bodies: s.w.bodies.map((b) => ({ ...b, strain: 0 })) },
                s.w.simple ? '启用破碎与潮汐' : '切换为仅合并',
              )
            }
          />
          <small>仅合并模式关闭破碎、擦碰、撞击加热、潮汐解体和黑洞吸积。已有碎块继续运动。</small>
          <label className="row">
            碎块上限
            <select
              aria-label="碎块上限"
              value={s.w.limit ?? 32}
              onChange={(e) =>
                change(
                  { ...s.w, limit: +e.target.value },
                  '碎块上限改为 ' + e.target.value,
                  [],
                  [],
                  true,
                )
              }
            >
              {[16, 32, 64].map((n) => (
                <option key={n} disabled={s.w.bodies.filter((b) => b.debris).length > n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </>
  )
}
// The overlay and settings panel should report the same worker batch.
let sample = { ...stats },
  timer: number
const observers = new Set<() => void>()
function observeStats(onChange: () => void) {
  if (!observers.size) {
    sample = { ...stats }
    timer = window.setInterval(() => {
      sample = { ...stats }
      observers.forEach((update) => update())
    }, 400)
  }
  observers.add(onChange)
  return () => {
    observers.delete(onChange)
    if (!observers.size) window.clearInterval(timer)
  }
}
const useStats = () => useSyncExternalStore(observeStats, () => sample)
export function MonitorBar() {
  const { running, device, autoLevel } = useGame()
  const { fps, workerMs, batched, substeps } = useStats()
  return (
    <div className="meter-bar glass" aria-label="性能监视">
      <Activity /> <b>{running && fps ? fps + ' FPS' : running ? '采样中' : '暂停'}</b>
      <span>物理 {substeps ? workerMs.toFixed(2) + ' ms' : '—'}</span>
      <span>GPU 合批 {batched}</span>
      <span>{picture(device, autoLevel)}</span>
    </div>
  )
}
function Graphics() {
  const { device: d, autoLevel, w, running } = useGame()
  const current = picture(d, autoLevel)
  const m = useStats()
  const particles = w.cloud?.particles.length ?? w.hydro?.particles.length ?? 0
  return (
    <>
      <h4>渲染画质</h4>
      <div className="choices">
        {[...qualities, '自动' as const].map((quality) => (
          <button
            key={quality}
            aria-pressed={quality === d.quality}
            className={quality === d.quality ? 'selected' : ''}
            onClick={() => configureDevice({ quality })}
          >
            {quality}
          </button>
        ))}
      </div>
      <small>
        {d.quality === '自动'
          ? '按持续绘制帧率调节，当前为' + current + '。'
          : '像素比上限 ' +
            detail[current].resolution +
            ' 倍，轨道采样 ' +
            detail[current].segments +
            ' 段。'}
        画质只影响显示。
      </small>
      <Switch
        name="电影特效增强"
        checked={d.enhanced}
        action={() => configureDevice({ enhanced: !d.enhanced })}
      />
      <small>仅在电影视图增强撞击、吸积和超新星的光效与粒子。关闭可减弱闪光。</small>
      <Switch
        name="性能监视"
        checked={d.monitor}
        action={() => configureDevice({ monitor: !d.monitor })}
      />
      <div className="meter-grid">
        <div>
          绘制帧率
          <b>
            {running ? m.fps || '…' : '暂停'} <em>{running ? 'FPS' : ''}</em>
          </b>
        </div>
        <div>
          物理线程
          <b>
            {m.substeps ? m.workerMs.toFixed(2) : '—'} <em>ms</em>
          </b>
        </div>
        <div>
          GPU 合批
          <b>
            {m.batched} <em>个天体</em>
          </b>
        </div>
        <div>
          主场景绘制
          <b>
            {m.calls} <em>次 / 帧</em>
          </b>
        </div>
      </div>
      <small>
        WebGL 2 · 像素比 {m.ratio} · 最近一批 {m.substeps} 个物理步
      </small>
      <div className="counts">
        <div>
          引力源{' '}
          <b>
            {w.bodies.length} 天体 + {particles} 粒子
          </b>
        </div>
        <div>
          仅受力测试粒子 <b>0</b>
        </div>
        <div>
          纯视觉粒子 <b>{m.visual.toLocaleString()}</b>
        </div>
      </div>
    </>
  )
}
function Audio() {
  const { device: d } = useGame()
  const disabled = d.muted || !d.volume || !d.eventsAudio
  return (
    <>
      <div className="audio-status">
        <div>
          {d.muted ? <VolumeX /> : <Volume2 />}
          {d.muted ? '已静音' : d.volume + '%'}
        </div>
        <input
          type="range"
          aria-label="主音量"
          min={0}
          max={100}
          value={d.volume}
          onChange={(e) => configureDevice({ volume: e.target.valueAsNumber })}
        />
      </div>
      <Switch name="静音" checked={d.muted} action={() => configureDevice({ muted: !d.muted })} />
      <Switch name="播放与暂停提示" checked={d.cues} action={() => configureDevice({ cues: !d.cues })} />
      <Switch
        name="天体事件音效"
        checked={d.eventsAudio}
        action={() => configureDevice({ eventsAudio: !d.eventsAudio })}
      />
      <h4>试听事件</h4>
      <div className="sound-grid">
        {sounds.map((kind) => (
          <button
            key={kind}
            disabled={disabled}
            onClick={() => {
              if (!sound.play(d, kind, 1, true)) tell('浏览器暂时无法播放声音')
            }}
          >
            <Play />
            {kind}
          </button>
        ))}
      </div>
      <small>
        {disabled
          ? '解除静音、调高音量并开启事件音效即可试听。'
          : '音效根据模拟事件合成，帮助感知变化。真空中无法直接听到这些声音。'}
      </small>
    </>
  )
}
export function SettingsPanel() {
  const [tab, select] = useState('物理')
  return (
    <aside className="panel right settings-panel">
      <div className="heading">
        <Settings2 />
        <h2>模拟设置</h2>
        <button title="关闭" onClick={() => set({ panel: '' })}>
          <X />
        </button>
      </div>
      <div className="choices settings-tabs">
        {['物理', '画质', '声音'].map((name, i) => {
          const Icon = [Atom, Monitor, Volume2][i]
          return (
            <button
              key={name}
              aria-pressed={tab === name}
              className={tab === name ? 'selected' : ''}
              onClick={() => select(name)}
            >
              <Icon />
              {name}
            </button>
          )
        })}
      </div>
      {tab === '物理' ? <Physics /> : tab === '画质' ? <Graphics /> : <Audio />}
    </aside>
  )
}
