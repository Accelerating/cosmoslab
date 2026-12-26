import { useMemo } from 'react'
import {
  Dices,
  Layers3,
  Magnet,
  X,
  Crosshair,
  Plus,
  Orbit,
  Moon,
  Sparkles,
  CircleDotDashed,
} from 'lucide-react'
import { fieldAt, fieldModel, limits, probePoint } from './gravity'
import { presets, distanceUnit } from './batch'
import { AU, norm, sub } from './physics'
import { configureBatch, finishBatch, set, useGame, updateField } from './store'
import { fmt, dist } from './Editor'
import './science.css'

export function GravityPanel() {
  const { w, field: f } = useGame()
  const m = useMemo(() => fieldModel(w), [w])
  const p = probePoint(m, f)
  const g = fieldAt(m, p[0], p[1], 0)
  const [lo, hi] = limits(m, f.layer)
  const unit = f.layer === '加速度' ? 'm/s²' : 'J/kg'
  const au = m.extent >= 0.1 * AU
  const coord = (x: number) => fmt(Math.abs(x) < m.extent * 1e-15 ? 0 : x / (au ? AU : 1000), 4)
  return (
    <aside className="panel right gravity-panel">
      <div className="heading">
        <Magnet />
        <h2>引力场</h2>
        <button title="关闭引力场" onClick={() => set({ panel: '' })}>
          <X />
        </button>
      </div>
      <div className="choices">
        {(['加速度', '引力势'] as const).map((layer) => (
          <button
            key={layer}
            aria-pressed={f.layer === layer}
            className={f.layer === layer ? 'selected' : ''}
            onClick={() => updateField({ layer })}
          >
            {layer}
          </button>
        ))}
      </div>
      {!m.mass ? (
        <p>添加天体或物质云后即可查看引力场。</p>
      ) : (
        <>
          <div className="field-key">
            <span>{fmt(lo, 3)}</span>
            <span>
              {f.layer === '引力势' ? '势的绝对值' : '合加速度'} · {unit}
            </span>
            <span>{fmt(hi, 3)}</span>
          </div>
          <div className="field-checks">
            {(
              [
                ['arrows', '引力方向'],
                ['contours', '等值线'],
                ['barycenter', '系统质心'],
                ['velocities', '天体速度'],
              ] as const
            ).map(([k, label]) => (
              <label key={k}>
                <input type="checkbox" checked={f[k]} onChange={() => updateField({ [k]: !f[k] })} />
                {label}
              </label>
            ))}
          </div>
          <section className="probe-data">
            <div>
              <strong>
                <Crosshair />
                {f.pinned ? '固定探针' : '实时探针'}
              </strong>
              <button onClick={() => updateField({ pinned: !f.pinned, probe: [p[0], p[1], 0] })}>
                {f.pinned ? '解除固定' : '固定位置'}
              </button>
            </div>
            <small>
              X {coord(p[0])}　Y {coord(p[1])} {au ? 'AU' : 'km'}
            </small>
            {g.excluded ? (
              <p>{g.excluded} 内部或保护区，暂无场强读数。</p>
            ) : (
              <>
                <b>
                  {f.layer === '加速度' ? fmt(g.strength) : fmt(g.potential)} <em>{unit}</em>
                </b>
                <div>
                  最大单项引力<span>{g.primary || '—'}</span>
                </div>
                <div>
                  距系统质心<span>{dist(norm(sub(p, m.center)))}</span>
                </div>
                <div>
                  垂直加速度<span>{fmt(g.az, 3)} m/s²</span>
                </div>
              </>
            )}
          </section>
          <small>
            XY 平面 · Z = 0 · 对数色阶
            <br />
            移动指针取样，单击固定，拖动平移。白箭头表示平面内引力方向，金色箭头为相对质心的速度。
          </small>
        </>
      )}
    </aside>
  )
}
export function BatchPanel() {
  const { w, batch } = useGame()
  if (!batch) return null
  const { recipe: r, added, error, center, members } = batch
  const mass = added.reduce((m, b) => m + b.m, 0)
  const unit = distanceUnit(r.family) === AU ? 'AU' : 'km'
  const value = (v: number) => (Number.isFinite(v) ? v : '')
  const ratio = members.reduce((m, b) => m + b.m, 0) / center.m
  return (
    <>
      <div className="batch-caption">
        <span>
          <Layers3 /> 放置预览
        </span>
        <h2>{r.family}</h2>
        <small>{error ? '请调整参数' : center.name + '　/　' + members.length + ' 条轨道'}</small>
      </div>
      <aside className="panel right batch-panel">
        <div className="heading">
          <Layers3 />
          <h2>批量生成</h2>
          <button title="取消批量生成" onClick={() => finishBatch()}>
            <X />
          </button>
        </div>
        <div className="families">
          {presets.map((family, i) => {
            const Icon = [Orbit, Moon, CircleDotDashed, Sparkles][i]
            return (
              <button
                key={family}
                aria-pressed={r.family === family}
                onClick={() => configureBatch({ family })}
              >
                <Icon />
                {family}
              </button>
            )
          })}
        </div>
        <div className="batch-fields">
          <label>
            中心天体
            <select
              aria-label="中心天体"
              value={r.host}
              onChange={(e) => configureBatch({ host: e.target.value })}
            >
              <option value="">新建{r.family === '卫星群' ? '母星' : '中央恒星'}</option>
              {w.bodies.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            数量{' '}
            <input
              type="number"
              min={1}
              max={64}
              aria-label="生成数量"
              value={value(r.count)}
              onChange={(e) => configureBatch({ count: e.target.valueAsNumber })}
            />
          </label>
          <div className="batch-bounds">
            <span>半长轴 · {unit}</span>
            {(['inner', 'outer'] as const).map((k, i) => (
              <input
                key={k}
                type="number"
                min={0}
                step="any"
                aria-label={i ? '外侧半长轴' : '内侧半长轴'}
                value={value(r[k])}
                onChange={(e) => configureBatch({ [k]: e.target.valueAsNumber })}
              />
            ))}
          </div>
          <label>
            偏心率{' '}
            <input
              type="range"
              min={0}
              max={0.9}
              step={0.01}
              aria-label="偏心率"
              value={r.ecc}
              onChange={(e) => configureBatch({ ecc: e.target.valueAsNumber })}
            />
            <b>{r.ecc.toFixed(2)}</b>
          </label>
          <label>
            最大倾角
            <input
              type="range"
              min={0}
              max={90}
              aria-label="最大倾角"
              value={r.inclination}
              onChange={(e) => configureBatch({ inclination: e.target.valueAsNumber })}
            />
            <b>{r.inclination}°</b>
          </label>
          <div className="batch-seed">
            <label>
              逆行
              <input
                type="checkbox"
                checked={r.reverse}
                onChange={() => configureBatch({ reverse: !r.reverse })}
              />
            </label>
            <label>
              种子
              <input
                aria-label="生成种子"
                type="number"
                min={0}
                max={999999}
                value={value(r.seed)}
                onChange={(e) => configureBatch({ seed: e.target.valueAsNumber })}
              />
            </label>
            <button
              title="换一组"
              onClick={() =>
                configureBatch({ seed: Number.isInteger(r.seed) ? (r.seed + 1) % 1000000 : 42 })
              }
            >
              <Dices />
            </button>
          </div>
        </div>
        <div className="batch-info">
          {error ? (
            <strong role="alert">{error}</strong>
          ) : (
            <>
              <div>
                新增 {added.length} 个天体 <span>{fmt(mass, 4)} kg</span>
              </div>
              <small>
                {ratio > 0.05
                  ? '成员总质量较大，轨道可能迅速变化。'
                  : '初始轨道按二体估算，放置后参与多体引力。'}
                {r.family === '彗星群' ? '彗尾仅作示意。' : ''}
              </small>
            </>
          )}
        </div>
        <div className="split">
          <button onClick={() => finishBatch()}>取消</button>
          <button className="primary" disabled={!!error} onClick={() => finishBatch(true)}>
            <Plus />
            确认生成
          </button>
        </div>
      </aside>
    </>
  )
}
