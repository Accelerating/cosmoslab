import { bodyId } from './identity.ts'
import { trackAt, yearLabel } from './lifecycle'
import { Layers } from './Layers'
import { layerIssue } from './interior'
import { overflow } from './accretion'
import { tide, susceptible } from './encounters'
import { EnvironmentFields } from './Environment'
import { inspectClimate, openNotebook } from './store'
import { useState, type ReactNode } from 'react'
import { Check, Copy, Focus, Pencil, Trash2, X } from 'lucide-react'
import {
  add,
  AU,
  DAY,
  EARTH,
  G,
  mul,
  norm,
  schwarz,
  sub,
  SUN,
  volume,
  zero,
  type Body,
  type Vec,
} from './physics'
import {
  byId,
  draftError,
  finish,
  observe,
  openEditor,
  openInterior,
  remove,
  select,
  set,
  updateDraft,
  useGame,
  type Draft,
} from './store'
import { textureName } from './sky'

export function fmt(x: number, n = 5) {
  if (!Number.isFinite(x)) return '—'
  return Math.abs(x) >= 1e10 ? x.toExponential(n - 1) : +x.toPrecision(n) + ''
}
export const dist = (m: number) => (m >= AU * 0.1 ? fmt(m / AU) + ' AU' : fmt(m / 1000) + ' km')
export function Badge({ b }: { b: Body }) {
  return (
    <span
      className={'badge ' + (b.glow ? 'lit' : '')}
      style={{
        backgroundColor: b.color,
        backgroundImage:
          b.kind === '黑洞'
            ? 'radial-gradient(#000 47%,#f9914c 60%,#000 68%)'
            : 'url(./maps/' + textureName(b) + '.jpg)',
      }}
    />
  )
}
function NumberField({
  value,
  onChange,
  label,
  disabled = false,
}: {
  value: number
  onChange: (value: number) => void
  label: string
  disabled?: boolean
}) {
  const [local, write] = useState<string | null>(null)
  return (
    <input
      type="number"
      step="any"
      disabled={disabled}
      aria-label={label}
      value={local ?? (Number.isFinite(value) ? fmt(value, 12) : '')}
      onChange={(e) => {
        write(e.target.value)
        onChange(e.target.valueAsNumber)
      }}
      onBlur={() => write(null)}
    />
  )
}
function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <label className="row">
      <span>{name}</span>
      {children}
    </label>
  )
}
function Reference({
  id,
  onChange,
  exclude,
}: {
  id: string
  onChange: (id: string) => void
  exclude: string
}) {
  const bodies = useGame((s) => s.w.bodies)
  return (
    <Row name="参考系">
      <select aria-label="参考系" value={id} onChange={(e) => onChange(e.target.value)}>
        <option value="">惯性系</option>
        {bodies
          .filter((b) => b.id !== exclude)
          .map((b) => (
            <option value={b.id} key={b.id}>
              {b.name}
            </option>
          ))}
      </select>
    </Row>
  )
}
function Relative({ b, id }: { b: Body; id: string }) {
  const { w, paths, forecast, reason } = useGame(),
    a = byId(w, id),
    r = norm(sub(b.p, a?.p || zero())),
    v = norm(sub(b.v, a?.v || zero()))
  return (
    <>
      <Row name={a ? '相对距离' : '距原点'}>{dist(r)}</Row>
      {a && <Row name="直径比（天体 / 参考）">{fmt(b.r / a.r, 4)} 倍</Row>}
      {a && a.kind !== '黑洞' && b.kind !== '黑洞' && (
        <Row name="球面间距">{dist(Math.max(0, r - a.r - b.r))}</Row>
      )}
      <Row name={a ? '相对速度' : '惯性系速度'}>{fmt(v / 1000, 7)} km/s</Row>
      {a && <Row name="二体轨道比能">{fmt(((v * v) / 2 - (G * (b.m + a.m)) / r) / 1e6)} km²/s²</Row>}
      {paths && forecast.length > 0 && (
        <small className="key">
          <i />
          历史 · 最近 850 帧　
          <b /> 预测至第 {fmt(forecast.at(-1)!.t / DAY)} 天 {reason}
        </small>
      )}
    </>
  )
}
function Lineage({ b }: { b: Body }) {
  const w = useGame().w
  const ids = new Set([b.id])
  const records = []
  for (let i = w.events.length - 1; i >= 0; i--) {
    const e = w.events[i],
      c = e.encounter
    if (!c?.products.some((id) => ids.has(id))) continue
    records.push(
      <small key={i}>
        第 {fmt(e.t / DAY, 3)} 天 · {c.kind}
        <br />
        {c.parents
          .map(
            (n, j) =>
              n +
              (c.parents.length > 1 && c.kind !== '擦碰'
                ? ' ' + fmt((100 * c.masses[j]) / (c.masses[0] + c.masses[1]), 3) + '%'
                : ''),
          )
          .join(' + ')}
        {c.products.length > 1 ? ' → ' + c.products.length + ' 个产物' : ''}
      </small>,
    )
    if (c.kind !== '擦碰') e.from?.forEach((id) => ids.add(id))
  }
  if (!records.length) return null
  return (
    <details className="lineage">
      <summary>来源与演化 · {records.length} 次相遇</summary>
      {records}
    </details>
  )
}
export function Inspector() {
  const s = useGame(),
    b = byId(s.w, s.selected)
  if (!b) return null
  const host = byId(s.w, s.ref)
  const flow = !s.w.simple && overflow(b, s.w.bodies)
  const stress =
    host && host.kind !== '黑洞' && host.m >= 50 * b.m && susceptible(b) && !s.w.simple
      ? tide(b, host)
      : null
  return (
    <aside className="panel right inspect">
      <div className="heading">
        <Badge b={b} />
        <div>
          <h2>{b.name}</h2>
          <small>
            {b.kind} {b.fixed ? ' · 位置固定' : ''}
          </small>
        </div>
        <button title="关闭" onClick={() => select()}>
          <X />
        </button>
      </div>
      <div className="split">
        <button disabled={!!s.w.hydro} className="primary" onClick={() => openEditor(b)}>
          <Pencil />
          编辑
        </button>
        <button onClick={() => (s.follow === b.id ? set({ follow: '' }) : select(b, true))}>
          <Focus />
          {s.follow === b.id ? '解除跟随' : '跟随'}
        </button>
      </div>
      {b.kind === '彗星' && <small>彗尾示意最强恒星辐射的背光方向，未模拟升华和喷气推力。</small>}
      {!s.w.hydro && b.kind !== '黑洞' && (
        <button className="wide env-link" onClick={() => inspectClimate(b)}>
          {b.surface ? '物质与环境' : '恒星辐射'}　{fmt(b.surface?.temperature ?? b.stellarK!, 5)} K　›
        </button>
      )}
      {(b.kind === '恒星' || b.kind === '黑洞') && (
        <button
          className="wide env-link"
          onClick={() => observe(b.kind === '恒星' ? '恒星演化' : '黑洞观测', b)}
        >
          {b.kind === '恒星' ? '用此质量对比演化' : '观测吸积盘与光线弯曲'}　›
        </button>
      )}
      {!s.w.hydro && b.surface && !layerIssue(b) && (
        <button className="wide env-link" onClick={() => openInterior(b)}>
          内部结构　{b.interior ? '查看分层' : '探索剖面'}　›
        </button>
      )}
      {b.life && (
        <div className="lab-data">
          <strong>
            {trackAt(b.life, s.w.t).stage} · {yearLabel(trackAt(b.life, s.w.t).age)}
          </strong>
          <small>
            初始质量 {fmt(b.life.initial)} M☉ · {b.kind === '黑洞' ? '已形成黑洞' : '随沙盒时间演化'}
          </small>
        </div>
      )}
      {b.proto && (
        <div className="lab-data">
          <strong>原恒星 · {fmt(b.m / SUN, 4)} M☉</strong>
          <small>
            第 {fmt(b.proto.born / DAY / 365, 4)}{' '}
            年形成。质量包含未分辨内盘，半径、温度和表面自转使用示意值。
          </small>
          <small>未分辨角动量 {fmt(norm(b.proto.angular), 4)} kg·m²/s</small>
        </div>
      )}
      <Lineage b={b} />
      <button className="wide env-link" onClick={() => openNotebook('演化档案')}>
        查看演化档案　›
      </button>
      <h4>物理属性</h4>
      <Row name="质量">{fmt(b.m, 7)} kg</Row>
      <Row name={b.kind === '黑洞' ? '史瓦西半径' : '半径'}>{fmt(b.r / 1000)} km</Row>
      {b.kind !== '黑洞' ? (
        <>
          <Row name="体积">{fmt(volume(b.r) / 1e9)} km³</Row>
          <Row name="平均密度">{fmt(b.m / volume(b.r) / 1000)} g/cm³</Row>
          <Row name="表面重力">{fmt((G * b.m) / b.r ** 2)} m/s²</Row>
        </>
      ) : (
        <small>
          {s.w.hydro
            ? '牛顿远场模型，流体进入 ' + fmt(s.w.hydro.sink / 1000, 4) + ' km 吸积区时并入中心质量。'
            : '牛顿远场模型，接近 100 倍史瓦西半径时暂停。'}
        </small>
      )}
      <h4>运动状态</h4>
      <Reference id={s.ref} exclude={b.id} onChange={(ref) => set({ ref, forecast: [] })} />
      <Relative b={b} id={s.ref} />
      {flow && flow.fill > 0.6 && (
        <>
          <Row name="洛希瓣填充率">{fmt(flow.fill * 100, 4)}%</Row>
          <Row name="流向黑洞">{fmt(flow.rate * b.m, 4)} kg/s</Row>
        </>
      )}
      {!!b.shed && <Row name="已剥离质量">{fmt(b.shed)} kg</Row>}
      {stress && (
        <>
          <Row name="解体临界距离">{dist(stress.radius)}</Row>
          <Row name="潮汐累积">{fmt((b.strain ?? 0) * 100, 3)}%</Row>
        </>
      )}
      {s.w.hydro ? (
        <small>流体实验仅支持预设初值。返回快速模拟可编辑天体。</small>
      ) : (
        <div className="split tail">
          <button
            onClick={() => openEditor({ ...b, name: b.name.slice(0, 60) + ' 副本', id: bodyId() }, true)}
          >
            <Copy />
            复制
          </button>
          <button
            className="danger"
            onClick={() => {
              if (confirm('删除「' + b.name + '」？')) remove(b)
            }}
          >
            <Trash2 />
            删除
          </button>
        </div>
      )}
    </aside>
  )
}
export function Editor() {
  const s = useGame(),
    d = s.draft!,
    b = d.b,
    a = byId(s.w, d.ref),
    error = draftError(d, s.w)
  const [massUnit, M] = useState(1),
    [lengthUnit, L] = useState(1000),
    [lock, hold] = useState('自动')
  const update = (fields: Partial<Body>) => updateDraft({}, fields)
  const density = b.m / volume(b.r) / 1000
  function alter(key: string, x: number) {
    const keep = lock === '自动' ? (key === '尺寸' ? '质量' : '尺寸') : lock
    let m = b.m,
      r = b.r
    if (key === '质量') {
      m = x
      if (keep === '密度') r = Math.cbrt((3 * m) / (4 * Math.PI * density * 1000))
    }
    if (key === '尺寸') {
      r = x
      if (keep === '密度') m = density * 1000 * volume(r)
    }
    if (key === '密度') {
      if (keep === '质量') r = Math.cbrt((3 * m) / (4 * Math.PI * x * 1000))
      else m = x * 1000 * volume(r)
    }
    update({ r: b.kind === '黑洞' ? schwarz(m) : r, m })
  }
  function vector(key: 'p' | 'v' | 'axis', title: string, factor: number) {
    const offset = key === 'axis' ? zero() : a?.[key] || zero(),
      vals = sub(b[key], offset)
    return (
      <div className="vector">
        <small>{title}</small>
        <div>
          {vals.map((x, i) => (
            <label key={i}>
              {'XYZ'[i]}
              <NumberField
                label={title + 'XYZ'[i]}
                disabled={key === 'v' && b.fixed}
                value={x / factor}
                onChange={(val) => {
                  const arr: Vec = [...vals]
                  arr[i] = val * factor
                  updateDraft(key === 'v' ? { mode: '手动' } : {}, { [key]: add(arr, offset) })
                }}
              />
            </label>
          ))}
        </div>
      </div>
    )
  }
  if (d.interior) return <Layers d={d} error={error} />
  return (
    <aside className="panel right editor">
      <div className="heading">
        <h2>
          {d.isNew ? '放置' : '编辑'}
          {b.kind}
        </h2>
        <button onClick={() => finish()} title="取消编辑">
          <X />
        </button>
      </div>
      {b.kind !== '黑洞' && (
        <div className="choices tabs">
          <button
            className={!d.climate ? 'selected' : ''}
            onClick={() => updateDraft({ climate: false })}
          >
            基础与轨道
          </button>
          <button className={d.climate ? 'selected' : ''} onClick={() => updateDraft({ climate: true })}>
            {b.surface ? '物质与环境' : '恒星辐射'}
          </button>
          {b.surface && <button onClick={() => updateDraft({ interior: true })}>内部结构</button>}
        </div>
      )}
      <div className="fields" key={d.climate ? 'env' : 'orbit'}>
        {d.climate ? (
          <EnvironmentFields b={b} />
        ) : (
          <>
            <Row name="名称">
              <input maxLength={64} value={b.name} onChange={(e) => update({ name: e.target.value })} />
            </Row>
            <Reference
              id={d.ref}
              exclude={b.id}
              onChange={(ref) => updateDraft({ ref, mode: '手动' })}
            />
            <Row name="速度方式">
              <select
                value={d.mode}
                disabled={b.fixed}
                onChange={(e) => updateDraft({ mode: e.target.value as Draft['mode'] })}
              >
                {['静止', '继承', '发射', '入轨', '手动'].map((v) => (
                  <option value={v} key={v} disabled={!a && ['继承', '入轨'].includes(v)}>
                    {
                      {
                        静止: '惯性系静止',
                        继承: '继承参考速度',
                        发射: '拖动发射',
                        入轨: '自动入轨',
                        手动: '手动速度',
                      }[v]
                    }
                  </option>
                ))}
              </select>
            </Row>
            {d.mode === '入轨' && (
              <>
                <Row name="轨道倾角 °">
                  <NumberField
                    label="轨道倾角"
                    value={d.tilt}
                    onChange={(tilt) => updateDraft({ tilt })}
                  />
                </Row>
                <Row name="反向入轨">
                  <input
                    type="checkbox"
                    checked={d.reverse}
                    onChange={() => updateDraft({ reverse: !d.reverse })}
                  />
                </Row>
                <small>按二体圆轨道估算，多体引力会改变实际轨迹。</small>
              </>
            )}
            <small>
              {d.mode === '发射' ? '拖动发射，每像素 0.16 km/s。' : '点击空间定位，用 Z 调整高度。'}
            </small>
            <Row name="位置单位">
              <select value={lengthUnit} onChange={(e) => L(+e.target.value)}>
                <option value={1000}>km</option>
                <option value={AU}>AU</option>
              </select>
            </Row>
            {vector('p', '位置', lengthUnit)}
            {vector('v', '速度 km/s', 1000)}
            {!b.fixed && (
              <div className="split">
                {[1.2, 1.5].map((k) => (
                  <button
                    key={k}
                    onClick={() => {
                      const base = a?.v || zero()
                      updateDraft({ mode: '手动' }, { v: add(base, mul(sub(b.v, base), k)) })
                    }}
                  >
                    速度 ×{k}
                  </button>
                ))}
              </div>
            )}
            <Relative b={b} id={d.ref} />
            {(b.kind === '恒星' || b.kind === '黑洞') && (
              <button
                className="wide env-link"
                onClick={() => observe(b.kind === '恒星' ? '恒星演化' : '黑洞观测', b)}
              >
                {b.kind === '恒星' ? '用此质量对比演化' : '观测吸积盘与光线弯曲'}　›
              </button>
            )}
            {b.surface && !layerIssue(b) && (
              <button className="wide env-link" onClick={() => openInterior(b)}>
                内部结构　{b.interior ? '查看分层' : '探索剖面'}　›
              </button>
            )}
            {b.proto && (
              <div className="lab-data">
                <strong>原恒星 · {fmt(b.m / SUN, 4)} M☉</strong>
                <small>
                  第 {fmt(b.proto.born / DAY / 365, 4)}{' '}
                  年形成。质量包含未分辨内盘，半径、温度和表面自转使用示意值。
                </small>
                <small>未分辨角动量 {fmt(norm(b.proto.angular), 4)} kg·m²/s</small>
              </div>
            )}
            <Lineage b={b} />
            <button className="wide env-link" onClick={() => openNotebook('演化档案')}>
              查看演化档案　›
            </button>
            {b.life && (
              <small>
                恒星演化已接管质量、半径和颜色。{b.kind === '恒星' ? '请在「恒星辐射」中调整。' : ''}
              </small>
            )}
            <h4>物理属性</h4>
            {b.kind !== '黑洞' && (
              <Row name="保持不变">
                <select value={lock} onChange={(e) => hold(e.target.value)}>
                  {['自动', '质量', '尺寸', '密度'].map((l) => (
                    <option key={l}>{l}</option>
                  ))}
                </select>
              </Row>
            )}
            <Row name="质量单位">
              <select value={massUnit} onChange={(e) => M(+e.target.value)}>
                <option value={1}>kg</option>
                <option value={EARTH}>地球质量</option>
                <option value={SUN}>太阳质量</option>
              </select>
            </Row>
            <Row name="质量">
              <NumberField
                label="质量"
                value={b.m / massUnit}
                disabled={!!b.life || lock === '质量'}
                onChange={(x) => alter('质量', x * massUnit)}
              />
            </Row>
            {b.kind === '黑洞' ? (
              <Row name="史瓦西半径">{dist(b.r)}</Row>
            ) : (
              <>
                <Row name="半径 km">
                  <NumberField
                    label="半径"
                    value={b.r / 1000}
                    disabled={!!b.life || lock === '尺寸'}
                    onChange={(x) => alter('尺寸', x * 1000)}
                  />
                </Row>
                <Row name="体积 km³">
                  <NumberField
                    label="体积"
                    value={volume(b.r) / 1e9}
                    disabled={!!b.life || lock === '尺寸'}
                    onChange={(x) => alter('尺寸', Math.cbrt((x * 3e9) / (4 * Math.PI)))}
                  />
                </Row>
                <Row name="密度 g/cm³">
                  <NumberField
                    label="密度"
                    value={density}
                    disabled={!!b.life || lock === '密度'}
                    onChange={(x) => alter('密度', x)}
                  />
                </Row>
              </>
            )}
            {s.w.god && (
              <Row name="固定惯性系位置">
                <input
                  type="checkbox"
                  checked={b.fixed}
                  onChange={() => updateDraft({ mode: '手动' }, { fixed: !b.fixed, v: zero() })}
                />
              </Row>
            )}
            <h4>自转与外观</h4>
            <Row name="自转周期 · 天">
              <NumberField
                label="周期"
                value={b.spin / DAY}
                onChange={(x) => update({ spin: x * DAY })}
              />
            </Row>
            {vector('axis', '自转轴', 1)}
            <Row name="颜色">
              <input
                type="color"
                disabled={!!b.life}
                value={b.color}
                onChange={(e) => update({ color: e.target.value })}
              />
            </Row>
            <Row name="发光">
              <input type="checkbox" checked={b.glow} onChange={() => update({ glow: !b.glow })} />
            </Row>
            <small>发光仅影响外观，恒星辐射由有效温度决定。</small>
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="split tail">
        <button onClick={() => finish()}>取消</button>
        <button disabled={!!error} className="primary" onClick={() => finish(true)}>
          <Check />
          {d.isNew ? '确认放置' : '应用修改'}
        </button>
      </div>
    </aside>
  )
}
