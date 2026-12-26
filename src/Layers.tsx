import { useMemo, useState } from 'react'
import { ArrowLeft, Check, Crosshair, Layers3, SlidersHorizontal } from 'lucide-react'
import { composition } from './climate'
import { Cutaway } from './Cutaway'
import { layerIssue, profile, standardInterior, temperatures, type Interior } from './interior'
import { finish, updateDraft, type Draft } from './store'
import { textureName } from './sky'
import './layers.css'

const fmt = (x: number, n = 4) => String(+x.toPrecision(n))
const pct = (x: number) => fmt(x * 100, 3) + '%'
const pressure = (pa: number) => (pa >= 1e6 ? fmt(pa / 1e9) + ' GPa' : fmt(pa) + ' Pa')

function Slider({
  label,
  value,
  min,
  max,
  step,
  write,
  unit = '',
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  write: (value: number) => void
  unit?: string
}) {
  return (
    <label className="slice-slider">
      <span>
        {label}
        <b>
          {fmt(value, 6)} {unit}
        </b>
      </span>
      <input
        aria-label={label}
        type="range"
        style={{ backgroundSize: ((value - min) / (max - min)) * 100 + '% 4px, 100% 4px' }}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => write(e.target.valueAsNumber)}
      />
    </label>
  )
}
export function Layers({ d, error }: { d: Draft; error: string }) {
  const { b } = d,
    s = b.surface!,
    i = b.interior ?? standardInterior
  const [x, move] = useState(0.49)
  const issue = layerIssue(b)
  const p = useMemo(() => (issue ? null : profile(b, i)), [b, i, issue])
  const sample = p?.probe(x)
  function update(patch: Partial<Interior>) {
    updateDraft({}, { interior: { ...i, ...patch } })
  }
  function reset() {
    updateDraft({ interior: false }, { interior: undefined })
  }
  return (
    <section className="slice" aria-label="内部结构编辑器">
      <div className="slice-top">
        <button title="返回天体编辑器" onClick={() => updateDraft({ interior: false })}>
          <ArrowLeft />
          返回编辑
        </button>
        <div>
          <strong>{b.name}</strong> <span> /　内部结构</span>
        </div>
        <button onClick={() => finish()}>取消</button>
        <button
          disabled={!!error || !!issue}
          className="primary"
          onClick={() => {
            if (!b.interior) update({})
            finish(true)
          }}
        >
          <Check />
          {d.isNew ? '确认放置' : b.interior ? '应用修改' : '应用分层'}
        </button>
      </div>
      {issue || !p || !sample ? (
        <div className="slice-empty">
          <Layers3 />
          <h2>暂时无法建立剖面</h2>
          <p role="alert">{issue}</p>
          <button onClick={() => updateDraft({ interior: false, climate: true })}>编辑物质与环境</button>
          {b.interior && (
            <button className="primary" onClick={reset}>
              取消分层
            </button>
          )}
        </div>
      ) : (
        <div className="slice-body">
          <div className="slice-read">
            <h3>
              <Crosshair />
              深度探针
            </h3>
            <div className="slice-km">
              {fmt(((1 - x) * b.r) / 1000, 5)} <small>km</small>
            </div>
            <div className="slice-phase">
              {sample.layer.name} · {sample.index === 0 ? '铁' : '岩石'} ·
              {sample.melt === 0 ? '固态' : sample.melt === 1 ? '熔融' : '部分熔融'}
            </div>
            <dl>
              <dt>温度</dt>
              <dd>{fmt(sample.temperature, 5)} K</dd>
              <dt>压力</dt>
              <dd>{pressure(sample.pa)}</dd>
              <dt>密度</dt>
              <dd>{fmt(sample.layer.density / 1000)} g/cm³</dd>
              <dt>重力</dt>
              <dd>{fmt(sample.gravity)} m/s²</dd>
              <dt>球内质量</dt>
              <dd>{fmt(sample.mass)} kg</dd>
              <dt>开始熔融</dt>
              <dd>{fmt(sample.solidus, 5)} K</dd>
              <dt>完全熔融</dt>
              <dd>{fmt(sample.liquidus, 5)} K</dd>
              <dt>局部熔融</dt>
              <dd>{pct(sample.melt)}</dd>
            </dl>
            <div className="slice-chart">
              <div>
                <span>温度</span>
                <span>压力</span>
                <small>各自归一化</small>
              </div>
              <svg
                viewBox="0 0 200 65"
                preserveAspectRatio="none"
                aria-label="从地心到地表的温度和压力曲线"
              >
                {p.layers.map((l) => (
                  <path
                    key={l.name}
                    d={'M' + l.hi * 200 + ' 0v65'}
                    stroke="#ffffff44"
                    strokeDasharray="2 3"
                  />
                ))}
                {(['temperature', 'pa'] as const).map((key) => {
                  const max =
                    key === 'pa'
                      ? p.centerPa || 1
                      : Math.max(1, i.centerK, i.mantleK, i.crustK, s.temperature)
                  const values = [
                    ...Array.from({ length: 101 }, (_, k) => k / 100),
                    ...p.layers.map((l) => l.hi),
                  ].sort((a, b) => a - b)
                  return (
                    <polyline
                      key={key}
                      fill="none"
                      stroke={key === 'pa' ? '#7dd8fd' : '#ffb357'}
                      strokeWidth="1.6"
                      points={values
                        .map((x) => [200 * x, 63 - (61 * p.probe(x)[key]) / max].join(','))
                        .join(' ')}
                    />
                  )
                })}
                <path d={'M' + x * 200 + ' 0v65'} stroke="#fff" />
              </svg>
              <input
                aria-label="探针半径"
                style={{ backgroundSize: x * 100 + '% 4px, 100% 4px' }}
                type="range"
                min={0}
                max={1}
                step={0.0001}
                value={x}
                onChange={(e) => move(e.target.valueAsNumber)}
              />
              <div>
                <button onClick={() => move(0)}>中心</button>
                <button onClick={() => move(1)}>表面</button>
              </div>
            </div>
          </div>
          <div className="slice-view">
            <div className="slice-summary">
              <span>
                中心压力 <b>{pressure(p.centerPa)}</b>
              </span>
              <span>
                整体熔融 <b>{pct(p.melt)}</b>
              </span>
            </div>
            <div className="slice-planet">
              <Cutaway name={textureName(b)} p={p} x={x} move={move} />
            </div>
            <div className="slice-keys">
              {p.layers.map((l, j) => (
                <button
                  key={l.name}
                  className={j === sample.index ? 'on' : ''}
                  onClick={() => move((l.lo + l.hi) / 2)}
                >
                  <strong>
                    <i />
                    {l.name}
                  </strong>
                  <span>
                    {fmt(((l.hi - l.lo) * b.r) / 1000)} km　·　{pct(l.fraction)}
                  </span>
                  <small>熔融 {pct(p.melts[j])}</small>
                </button>
              ))}
            </div>
          </div>
          <div className="slice-control">
            <h3>
              <SlidersHorizontal />
              分层参数
              {b.interior && <button onClick={reset}>取消分层</button>}
            </h3>
            <Slider
              label="铁核占总质量"
              value={s.mix.iron * 100}
              min={1}
              max={90}
              step={0.1}
              unit="%"
              write={(v) =>
                updateDraft(
                  {},
                  { interior: i, surface: { ...s, mix: composition(v / 100, s.mix.water) } },
                )
              }
            />
            <Slider
              label="外壳占全部岩石"
              value={i.crust * 100}
              min={0.5}
              max={35}
              step={0.1}
              unit="%"
              write={(v) => update({ crust: v / 100 })}
            />
            <Slider
              label="内核 / 地幔密度"
              value={i.coreDensity}
              min={1}
              max={4}
              step={0.01}
              unit="倍"
              write={(v) => update({ coreDensity: v })}
            />
            <Slider
              label="外壳 / 地幔密度"
              value={i.crustDensity}
              min={0.4}
              max={1}
              step={0.01}
              unit="倍"
              write={(v) => update({ crustDensity: v })}
            />
            <div className="choices">
              {Object.entries(temperatures).map(([name, t]) => (
                <button
                  key={name}
                  className={
                    i.centerK === t.centerK && i.mantleK === t.mantleK && i.crustK === t.crustK
                      ? 'selected'
                      : ''
                  }
                  onClick={() => update(t)}
                >
                  {name}
                </button>
              ))}
            </div>
            {(
              [
                ['centerK', '中心温度'],
                ['mantleK', '核幔边界温度'],
                ['crustK', '外壳底部温度'],
              ] as const
            ).map(([k, label]) => (
              <Slider
                key={k}
                label={label}
                value={i[k]}
                min={0}
                max={12000}
                step={10}
                unit="K"
                write={(v) => update({ [k]: v })}
              />
            ))}
            <button
              className="slice-surface"
              onClick={() => updateDraft({ interior: false, climate: true })}
            >
              表面温度　{fmt(s.temperature)} K　›
            </button>
          </div>
        </div>
      )}
      <div className="slice-foot">
        {error ? (
          <span role="alert">{error}</span>
        ) : (
          <>
            <span>拖动探针或点击各层定位。铁全部进入内核，水计入外壳，熔融比例只计算铁与岩石。</span>
            <span>
              {p?.extrapolated && <em>压力超出参考范围　</em>}静力平衡 · 温度剖面给定 · 熔融比例为估算
            </span>
          </>
        )}
      </div>
    </section>
  )
}
