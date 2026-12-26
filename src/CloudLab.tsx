import { Cloud, Play, Pause, ChevronDown, ChevronUp, RotateCcw, Pencil } from 'lucide-react'
import { cloudStats, parameters, remaining, counts, type Cloud as Material, type Recipe } from './matter'
import { change, configureCloud, editCloud, finishCloud, home, run, set, useGame } from './store'
import { centralGas, diskStats } from './formation'
import { AU, DAY, SUN } from './physics'
import { fmt } from './Editor'

const rotations = [
  { label: '缓慢旋转', spin: 0.4 },
  { label: '旋转云核', spin: 0.68 },
  { label: '高速旋转', spin: 1.45 },
]
const modes = [
  { label: '冷云旋转', spin: 0.65, temperature: 12, twin: false },
  { label: '热云扩散', spin: 0.65, temperature: 240, twin: false },
  { label: '双云相遇', spin: 0.2, temperature: 12, twin: true },
]
function Controls({ r }: { r: Recipe }) {
  function slider(
    key: 'mass' | 'radius' | 'spin' | 'temperature' | 'dust',
    name: string,
    unit: string,
    min: number,
    max: number,
    step = 1,
  ) {
    return (
      <label className="lab-range">
        {name}
        <strong>
          {r[key]} {unit}
        </strong>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          aria-label={name}
          value={r[key]}
          onChange={(e) => configureCloud({ [key]: +e.target.value })}
        />
      </label>
    )
  }
  return (
    <>
      <div className="split presets">
        {r.formation
          ? rotations.map(({ label, spin }) => (
              <button
                key={label}
                className={r.spin === spin ? 'chosen' : ''}
                onClick={() => configureCloud({ spin })}
              >
                {label}
              </button>
            ))
          : modes.map(({ label, ...mode }) => (
              <button
                key={label}
                className={
                  mode.twin === r.twin && mode.temperature === r.temperature && mode.spin === r.spin
                    ? 'chosen'
                    : ''
                }
                onClick={() => configureCloud({ ...mode })}
              >
                {label}
              </button>
            ))}
      </div>
      <div className="cloud-grid">
        {r.formation
          ? slider('mass', '总质量', 'M☉', 0.2, 2, 0.1)
          : slider('mass', '总质量', 'M♃', 1, 30)}
        {r.formation
          ? slider('radius', '云核半径', 'AU', 20, 150, 5)
          : slider('radius', r.twin ? '单云半径' : '云团半径', 'AU', 3, 30)}
        {slider('temperature', '气体温度', 'K', 5, 300)}
        {slider('dust', '尘埃占比', '%', 0, 30)}
      </div>
      {slider('spin', '赤道速度', '× 圆轨道速度', -1.5, 1.5, r.formation ? 0.01 : 0.05)}
      <div className="cloud-count">
        粒子数
        {counts.map((n) => (
          <button key={n} aria-pressed={n === r.count} onClick={() => configureCloud({ count: n })}>
            {n}
          </button>
        ))}
      </div>
    </>
  )
}

function FormationReadout({ c }: { c: Material }) {
  const { w } = useGame()
  const star = w.bodies.find((b) => b.id === c.starId)
  const { mass, h } = parameters(c.recipe)
  const rest = remaining(c)
  if (!c.taken) {
    const core = centralGas(c)
    return (
      <div className="lab-data core-status">
        <strong>中心气体 · {fmt(core.mass / SUN, 3)} M☉</strong>
        <div className="mass-band">
          <i style={{ width: 100 * Math.min(1, core.mass / core.threshold) + '%' }} />
        </div>
        <small>
          形成条件　中心 {fmt((0.6 * h) / AU, 3)} AU 内的气体达到 {fmt(core.threshold / SUN, 3)}{' '}
          M☉，同时向内汇聚且受自身引力束缚。
        </small>
      </div>
    )
  }
  if (!star?.proto) return <small>原恒星已离场。剩余物质仍参与模拟。</small>
  const disk = diskStats(c, star)
  const aim = (value: number) => set({ follow: star.id, camera: { action: 'disk', value } })
  const stellar = star.m / SUN
  const pct = (v: number) => (100 * v) / mass + '%'
  return (
    <>
      <div className="lab-data core-status">
        <strong>
          原恒星 <b>{fmt(stellar, 4)} M☉</b>
        </strong>
        <small>
          第 {fmt(star.proto.born / (365 * DAY), 4)} 年形成 · 初始 {fmt(c.taken.initial / SUN, 3)} M☉
          {star.fixed ? ' · 固定中，暂停吸积' : ''}
        </small>
        <div className="mass-band" title="金色为累计吸积，青色为盘区，灰色为其余物质">
          <i style={{ width: pct(mass - rest.mass) }} />
          <i style={{ width: pct(disk.mass) }} />
        </div>
        <div className="mass-legend">
          <span>已并入 {Math.round(100 * (1 - rest.mass / mass))}%</span>
          <span>盘区 {Math.round((100 * disk.mass) / mass)}%</span>
          <span>其余 {Math.round((100 * (rest.mass - disk.mass)) / mass)}%</span>
        </div>
        <strong className="disk-title">
          原行星盘候选区 <b>{fmt(disk.mass / SUN, 3)} M☉</b>
        </strong>
        <small>
          {disk.members.size
            ? '均方根半径 ' + fmt(disk.radius / AU, 3) + ' AU · ' + disk.members.size + ' 个粒子'
            : '暂未检测到符合判据的绕转粒子'}
        </small>
      </div>
      <div className="split cloud-actions">
        <button onClick={() => aim(1)}>俯视盘面</button>
        <button onClick={() => aim(0)}>侧看盘面</button>
        <button onClick={home}>全景</button>
      </div>
    </>
  )
}

export function CloudLab({ reset }: { reset: () => void }) {
  const { w, cloudDraft, cloudPanel, sceneName, foldLab, panel, environment, running, look, speed } =
    useGame()
  const c = cloudDraft ?? w.cloud
  if (!c || panel || environment || (!cloudDraft && w.experiment && !cloudPanel)) return null
  const r = c.recipe
  const cloudScene = sceneName === '星云实验' || sceneName === '恒星诞生'
  const pristine = cloudScene && !w.t && !w.events.length && !running && !w.bodies.length
  const { gas, dust, sound, h } = remaining(c)
  const { rms, radial } = cloudStats(c)
  const folded = !cloudDraft && foldLab
  const time = fmt(w.t / (365 * DAY), 4)
  return (
    <aside
      className={
        'panel right experiment cloud-lab' + (folded ? ' folded' : '') + (cloudDraft ? ' placing' : '')
      }
    >
      {cloudDraft ? (
        <h2>{w.cloud ? '重新放置物质云' : '放置物质云'}</h2>
      ) : (
        <button className="lab-head" onClick={() => set({ foldLab: !folded })}>
          <Cloud />
          {r.formation ? '恒星诞生' : '星云实验'}
          {folded ? <ChevronDown /> : <ChevronUp />}
        </button>
      )}
      {!folded && (
        <>
          {cloudDraft && (
            <small>
              单击画面设置中心，滚轮缩放，拖动旋转。{w.cloud && '将替换现有云团，保留已形成的天体。'}
            </small>
          )}
          {(cloudDraft || pristine) && <Controls r={r} />}
          {cloudDraft && (
            <>
              <small>中心坐标（AU）　{r.center.map((v) => fmt(v / AU, 3)).join(' / ')}</small>
              <button
                className="wide"
                onClick={() => {
                  configureCloud({ center: [0, 0, 0] })
                  home()
                }}
              >
                移回原点
              </button>
            </>
          )}
          {r.formation && !pristine && !cloudDraft && <FormationReadout c={c} />}
          <div className="lab-data">
            <strong>
              <span className="gas-key">气体 {gas}</span>　<span className="dust-key">尘埃 {dust}</span>
              　·　{r.temperature} K
            </strong>
            {!c.taken && (
              <small>
                均方根半径 {fmt(rms / AU, 4)} AU{'　'}
                {Math.abs(radial) < 0.01
                  ? '变化率 ≈ 0'
                  : (radial < 0 ? '收缩 ' : '扩散 ') + fmt(Math.abs(radial), 3) + ' m/s'}
              </small>
            )}
            {!pristine && !cloudDraft && (
              <small>
                第 {time} 年　
                {r.formation
                  ? '剩余云团 ' + fmt(remaining(c).mass / SUN, 4) + ' M☉'
                  : '总质量 ' + r.mass + ' M♃　尘埃 ' + r.dust + '%'}
              </small>
            )}
          </div>
          {cloudDraft ? (
            <div className="split lab-controls">
              <button onClick={() => finishCloud()}>取消</button>
              <button className="primary" onClick={() => finishCloud(true)}>
                {w.cloud ? '确认替换' : '确认放置'}
              </button>
            </div>
          ) : (
            <>
              <div className="split lab-controls">
                <button className="primary" onClick={run}>
                  {running ? <Pause /> : <Play />}
                  {running ? '暂停实验' : pristine ? '开始实验' : '继续实验'}
                </button>
                {!pristine && (
                  <button onClick={() => editCloud()}>
                    <Pencil />
                    重新放置
                  </button>
                )}
              </div>
              <div className="split cloud-actions">
                <button onClick={() => set({ look: look === '科学' ? '电影' : '科学' })}>
                  {look === '科学' ? '电影视图' : '查看速度场'}
                </button>
                {!pristine && cloudScene && (
                  <button onClick={reset}>
                    <RotateCcw />
                    重做实验
                  </button>
                )}
                {speed < 3650 * DAY && !w.bodies.length && (
                  <button onClick={() => set({ speed: 3650 * DAY, dirty: true })}>10 年 / 秒</button>
                )}
              </div>
              {w.experiment && (
                <button className="wide" onClick={() => set({ cloudPanel: false })}>
                  返回{sceneName}实验
                </button>
              )}
              {!pristine && (
                <button
                  className="wide remove-cloud"
                  onClick={() => {
                    if (!confirm('移除全部气体和尘埃粒子？')) return
                    const next = { ...w }
                    delete next.cloud
                    change(next, '移除物质云')
                    home()
                  }}
                >
                  移除物质云
                </button>
              )}
            </>
          )}
          <small>
            {r.formation ? (
              pristine || cloudDraft ? (
                'M☉ 表示太阳质量。中心气体须汇聚且自引力足够强，才会形成原恒星。'
              ) : (
                '等温 SPH · 吸积区半径 ' +
                fmt((h * 0.4) / AU, 3) +
                ' AU。原恒星包含未分辨内盘。未模拟核聚变。'
              )
            ) : (
              <>
                等温 SPH · 声速 {Math.round(sound)} m/s · 平滑长度 {fmt(h / AU, 3)} AU。M♃ 表示木星质量。
                {look === '科学' ? '线段从粒子出发，表示速度方向。' : '颜色与细丝为示意。'}暂不模拟成星。
              </>
            )}
          </small>
        </>
      )}
    </aside>
  )
}
