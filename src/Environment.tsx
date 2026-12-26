import { weatherIssue, makeWeather } from './weather'
import { LifeFields } from './LifePanel'
import { WeatherPanel } from './WeatherPanel'
import { layerIssue } from './interior'
import { ArrowLeft, Cloud, Droplets, Pencil, Snowflake, Sun, Thermometer, Waves, X } from 'lucide-react'
import { useState } from 'react'
import {
  appearance,
  climate,
  keys,
  materials,
  mixes,
  luminosity,
  type Surface,
  type Mix,
} from './climate'
import { DAY, type Body } from './physics'
import {
  change,
  byId,
  get,
  home,
  openEditor,
  openInterior,
  select,
  set,
  updateDraft,
  useGame,
} from './store'

const colors = ['#bc9674', '#879db4', '#509ef6', '#8adfdb', '#b397ed']
const fmt = (x: number, n = 4) =>
  !Number.isFinite(x) ? '—' : Math.abs(x) >= 1e8 ? x.toExponential(n - 1) : String(+x.toPrecision(n))
const percent = (x: number) =>
  x > 0 && x < 0.0001 ? '<0.01%' : x > 0.999 && x < 1 ? '>99.9%' : fmt(x * 100, 3) + '%'
const celsius = (t: number) => (Math.round(t * 10 - 2731.5) / 10).toFixed(1) + ' °C'
function Bar({ values, palette }: { values: number[]; palette: string[] }) {
  return (
    <div className="mixbar">
      {values.map((v, i) => (
        <i key={i} style={{ width: v * 100 + '%', background: palette[i] }} />
      ))}
    </div>
  )
}
function Trend({ b }: { b: Body }) {
  const { history, w } = useGame()
  const records = history.filter((f) => f.temp?.[b.id] != null).slice(-240)
  const current = b.surface!.temperature
  const samples = records.map((f) => f.temp![b.id]).concat(current)
  const lo = Math.min(...samples, current - 1),
    hi = Math.max(...samples, current + 1)
  const start = records[0]?.t ?? w.t,
    span = w.t - start
  const coords = samples.map((v, i) => [
    span ? (219 * ((records[i]?.t ?? w.t) - start)) / span : 219,
    53 - (48 * (v - lo)) / (hi - lo),
  ])
  const line = span ? 'M' + coords.map((p) => p.join(',')).join(' L') : 'M0 29H219'
  return (
    <div className="climate-readout">
      <div className="eyebrow">
        <Thermometer />
        平均温度
      </div>
      <div className="reading">{celsius(current)}</div>
      <span>{fmt(current, 5)} K</span>
      <svg className="thermal-chart" viewBox="0 0 224 62" aria-label="温度随时间变化">
        <defs>
          <linearGradient x2="0" y2="1" id="heatShade">
            <stop stopColor="#7cddfa" stopOpacity=".3" />
            <stop offset="1" stopColor="#7cddfa" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[5, 29, 53].map((y) => (
          <path key={y} d={'M0 ' + y + 'H220'} stroke="#829bc04d" strokeDasharray="2,4" />
        ))}
        <path d={line + ' V60 H0 Z'} fill="url(#heatShade)" />
        <path d={line} fill="none" stroke="#7cddfa" strokeWidth="2" />
        <circle cx="219" cy={coords.at(-1)![1]} r="3" fill="#9de8ff" />
      </svg>
      <small>{span ? '最近 ' + fmt(span / DAY, 3) + ' 天' : '播放后记录温度变化'}</small>
    </div>
  )
}
function adjustStar(id: string, stellarK: number) {
  const { w } = get(),
    star = byId(w, id)
  if (!star || star.stellarK === stellarK) return
  if (star.life) return
  const bodies = w.bodies.map((a) => (a === star ? { ...star, stellarK } : a))
  change(
    { ...w, bodies },
    star.name + ' 有效温度调至 ' + stellarK + ' K',
    [star],
    ['有效温度　' + star.stellarK + ' → ' + stellarK + ' K'],
    true,
  )
}
export function Environment() {
  const state = useGame(),
    b = byId(state.w, state.selected)
  if (!b) return null
  const a = state.w.bodies.find((x) => x.stellarK)
  const s = b.surface,
    c = s && !b.weather ? climate(b, state.w.bodies) : undefined
  const lab = state.sceneName === '冰海实验' && !!a && !!s
  function leave() {
    home()
    select()
  }
  return (
    <div className={b.weather ? 'weather-screen' : ''}>
      <div className="env-title">
        <button onClick={leave}>
          <ArrowLeft />
          返回全景
        </button>
        <h1>{b.name}</h1>
        <span>
          {b.kind}　/　{b.stellarK ? '恒星辐射' : '物质与环境'}
        </span>
        <small>锁定地表 · 拖动旋转</small>
      </div>
      {s && <Trend b={b} />}
      {b.weather ? (
        <WeatherPanel
          b={b}
          leave={leave}
          adjust={adjustStar}
          star={!a?.life && (state.sceneName === '气候实验' || lab) ? a : undefined}
        />
      ) : (
        <aside className="panel right climate-panel">
          <div className="heading">
            <h2>{s ? '环境观测' : '恒星辐射'}</h2>
            <button aria-label="退出近景" onClick={leave}>
              <X />
            </button>
          </div>
          {lab && !a.life && (
            <section className="star-control">
              <div className="climate-line">
                <span>
                  <Sun />
                  {a.name}有效温度
                </span>
                <strong>{a.stellarK} K</strong>
              </div>
              <div className="choices">
                {[3900, 6500, 8500].map((k, i) => (
                  <button
                    key={k}
                    className={a.stellarK === k ? 'selected' : ''}
                    onClick={() => adjustStar(a.id, k)}
                  >
                    {['冷却', '融冰', '汽化'][i]}
                  </button>
                ))}
              </div>
              <small>
                {state.running ? '切换温度可改变受热，水的总量不变。' : '选择受热条件，按空格开始模拟。'}
              </small>
            </section>
          )}
          {s && c && (
            <>
              <div className="climate-line">
                <span>
                  <Droplets />
                  水的物态
                </span>
                {s.mix.water ? fmt(b.m * s.mix.water) + ' kg' : '无水'}
              </div>
              {s.mix.water > 0 && (
                <>
                  <Bar values={[c.ice, c.liquid, c.vapor]} palette={['#b5e9ff', '#428ffc', '#c0ace5']} />
                  <div className="phases">
                    <span>
                      <Snowflake />冰 {percent(c.ice)}
                    </span>
                    <span>
                      <Waves />水 {percent(c.liquid)}
                    </span>
                    <span>
                      <Cloud />气 {percent(c.vapor)}
                    </span>
                  </div>
                  <small>
                    {c.l.thin ? '低压升华点' : '沸点'}约 {celsius(c.l.boiling)}
                    {s.progress > 0 && s.progress < 1 ? ' · 相变中' : ''}
                  </small>
                </>
              )}
              <div className="climate-line">
                <span>净热流</span>
                <strong className={c.net >= 0 ? 'hot' : 'cold'}>
                  {c.net > 0 ? '+' : ''}
                  {c.net.toFixed(1)} W/m²
                </strong>
              </div>
              <small>
                吸收 {fmt(c.absorbed)}　散热 {fmt(c.emission)} W/m²
              </small>
              <div className="climate-line">
                <span>当前平衡温度</span>
                {celsius(c.equilibrium)}
              </div>
              <div className="climate-line">
                <span>气压 / 反照率</span>
                {fmt(s.pressure / 1000)} kPa　{percent(c.albedo)}
              </div>
              <div className="climate-line">
                <span>云层强度示意</span>
                {percent(appearance(b).clouds)}
              </div>
            </>
          )}
          {b.stellarK && (
            <>
              <div className="climate-line">
                <span>有效温度</span>
                {fmt(b.stellarK, 6)} K
              </div>
              <div className="climate-line">
                <span>总光度</span>
                {fmt(luminosity(b))} W
              </div>
              <small>按恒星半径与有效温度计算黑体辐射。视觉发光开关不改变受热条件。</small>
            </>
          )}
          {s && !layerIssue(b) && (
            <button className="wide env-link" onClick={() => openInterior(b)}>
              内部结构　查看剖面　›
            </button>
          )}
          <button className="primary wide edit-climate" onClick={() => openEditor(b)}>
            <Pencil />
            {s ? '编辑物质与环境' : b.life ? '编辑恒星演化' : '调节恒星温度'}
          </button>
        </aside>
      )}
    </div>
  )
}
function Scalar({ name, value, write }: { name: string; value: number; write: (x: number) => void }) {
  const [draft, edit] = useState<string | null>(null)
  return (
    <label className="row">
      <span>{name}</span>
      <input
        aria-label={name}
        type="number"
        step="any"
        value={draft ?? (Number.isFinite(value) ? fmt(value, 10) : '')}
        onChange={(e) => {
          edit(e.target.value)
          write(e.target.valueAsNumber)
        }}
        onBlur={() => edit(null)}
      />
    </label>
  )
}
export function EnvironmentFields({ b }: { b: Body }) {
  const s = b.surface
  if (!s)
    return (
      <>
        <LifeFields b={b} />
        {!b.life && (
          <Scalar
            name="有效温度 K"
            value={b.stellarK!}
            write={(stellarK) => updateDraft({}, { stellarK })}
          />
        )}
        <div className="climate-line">
          <span>恒星光度</span>
          {fmt(luminosity(b))} W
        </div>
        <small>半径不变时，有效温度升高一倍，辐射功率增至 16 倍。周围天体会在运行后逐渐升温。</small>
      </>
    )
  const update = (patch: Partial<Surface>) =>
    updateDraft(
      {},
      {
        surface: {
          ...s,
          ...patch,
          ...('temperature' in patch || 'pressure' in patch || 'mix' in patch ? { progress: 0 } : {}),
        },
      },
    )
  function changeMix(key: keyof Mix, x: number) {
    const mix = { ...s!.mix, [key]: x / 100 }
    update({ mix })
  }
  const total = keys.reduce((sum, k) => sum + s.mix[k], 0)
  return (
    <>
      <label className="row">
        <span>纬带气候</span>
        <input
          aria-label="纬带气候"
          type="checkbox"
          checked={!!b.weather}
          disabled={!b.weather && !!weatherIssue(b)}
          onChange={(e) =>
            updateDraft(
              {},
              e.target.checked
                ? { weather: makeWeather(b), surface: { ...s, progress: 0 } }
                : { weather: undefined },
            )
          }
        />
      </label>
      {b.weather ? (
        <>
          <Scalar
            name="热交换 W/(m²·K)"
            value={b.weather.mixing}
            write={(mixing) => updateDraft({}, { weather: { ...b.weather!, mixing } })}
          />
          <Scalar
            name="降水时间尺度 h"
            value={b.weather.hours}
            write={(hours) => updateDraft({}, { weather: { ...b.weather!, hours } })}
          />
          <small>
            热交换 0–12，降水时间 1–72 小时。修改质量、尺寸、成分、表面温度或气压会重新初始化各纬带。
          </small>
        </>
      ) : (
        <small>{weatherIssue(b) || '按 16 个等面积纬带计算受热、蒸发和雨雪。'}</small>
      )}
      <div className="climate-line">
        <span>材料质量占比</span>
        <strong>{fmt(total * 100, 9)}%</strong>
      </div>
      <Bar values={keys.map((k) => Math.max(0, s.mix[k]))} palette={colors} />
      <div className="choices presets">
        {Object.entries(mixes).map(([name, mix]) => (
          <button key={name} onClick={() => update({ mix: { ...mix } })}>
            {name}
          </button>
        ))}
      </div>
      {keys.map((k, i) => (
        <div key={k} className="material">
          <i style={{ background: colors[i] }} />
          <Scalar name={materials[k] + ' %'} value={s.mix[k] * 100} write={(x) => changeMix(k, x)} />
        </div>
      ))}
      <button
        className="wide"
        disabled={!(total > 0) || keys.some((k) => s.mix[k] < 0)}
        onClick={() => {
          const mix = { ...s.mix }
          keys.forEach((k) => {
            mix[k] /= total
          })
          update({ mix })
        }}
      >
        按当前比例归一到 100%
      </button>
      <small>配比改变热容量和外观。总质量与半径保持原值。</small>
      <h4>热量与大气</h4>
      <Scalar name="表层温度 K" value={s.temperature} write={(temperature) => update({ temperature })} />
      <Scalar
        name="环境气压 kPa"
        value={s.pressure / 1000}
        write={(x) => update({ pressure: x * 1000 })}
      />
      <Scalar name="基础反照率 %" value={100 * s.albedo} write={(x) => update({ albedo: x / 100 })} />
      <Scalar
        name="温室截留率 %"
        value={100 * s.greenhouse}
        write={(x) => update({ greenhouse: x / 100 })}
      />
      <small>固定外压 0–10000 kPa。截留率上限 99.9%，真空时失效。冰会增加反照率。</small>
      <h4>地表</h4>
      <Scalar name="地形种子" value={s.terrain} write={(terrain) => update({ terrain })} />
      <button
        className="wide"
        onClick={() => update({ terrain: Math.floor(Math.random() * 999999) + 1 })}
      >
        生成新地形
      </button>
      <small>输入 0 使用原始贴图。其他整数生成可复现的地形。氢氦占比超过一半时显示气态云带。</small>
    </>
  )
}
