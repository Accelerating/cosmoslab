import { useState } from 'react'
import { CloudRain, Sun, Layers3, Pencil, X, Snowflake, Waves, Cloud, Wind, Flame } from 'lucide-react'
import { type Body } from './physics'
import { weatherReport, belts } from './weather'
import { layerIssue } from './interior'
import { openEditor, openInterior, useGame, set } from './store'
import './weather.css'

const fmt = (x: number) => (Math.abs(x) < 0.0001 ? '0' : String(+x.toPrecision(4)))
const pct = (x: number) => fmt(100 * x) + '%'
const location = (lat: number) => (lat > 0 ? '北纬' : '南纬') + Math.abs(lat).toFixed(1) + '°'
const heatColor = (t: number) =>
  t < 273
    ? 'hsl(' + Math.min(251, 194 + 273 - t) + ' 80% 64%)'
    : 'hsl(' + Math.max(6, 55 - (t - 273) * 0.82) + ' 92% 65%)'

function Row({ name, value }: { name: string; value: string }) {
  return (
    <div className="climate-line">
      <span>{name}</span>
      {value}
    </div>
  )
}
export function WeatherPanel({
  b,
  star,
  adjust,
  leave,
}: {
  b: Body
  star?: Body
  adjust: (id: string, t: number) => void
  leave: () => void
}) {
  const { w, weatherMap: map, probeBelt: index, running } = useGame()
  const report = weatherReport(b, w.bodies),
    { bands, l } = report
  const local = bands[index]
  const [tab, show] = useState(0)
  const phases = [
    { name: '地表冰', value: report.groundIce, icon: Snowflake, color: '#a2dcff' },
    { name: '海水', value: report.ocean, icon: Waves, color: '#448ffd' },
    { name: '水汽', value: report.steam, icon: Wind, color: '#c099ff' },
    { name: '云水', value: report.cloud, icon: Cloud, color: '#edf4ff' },
  ]
  const weather =
    local.magma > 0
      ? '岩浆'
      : local.rain > 0.05
        ? local.t < 273.15
          ? '降雪'
          : '降雨'
        : local.cover > 0.35
          ? '多云'
          : local.ice > 0
            ? '冰封'
            : '晴朗'
  return (
    <>
      <div className="weather-switch choices glass">
        {['自然', '温度', '云量'].map((name, j) => (
          <button
            key={name}
            aria-label={name + '图层'}
            className={map === j ? 'selected' : ''}
            onClick={() => {
              set({ weatherMap: j })
              if (j) show(1)
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {map > 0 && (
        <div className="weather-key">
          {map === 1 ? '225 K' : '0%'}
          <i className={map === 1 ? 'heat' : ''} />
          {map === 1 ? '350+ K' : '100%'}
        </div>
      )}
      <aside className="panel right climate-panel weather-panel">
        <div className="heading">
          <CloudRain size={19} />
          <h2>纬带气候</h2>
          <button aria-label="退出近景" onClick={leave}>
            <X />
          </button>
        </div>
        {star && (
          <section className="star-control">
            <div className="climate-line">
              <span>
                <Sun />
                {star.name}有效温度
              </span>
              <strong>{star.stellarK} K</strong>
            </div>
            <div className="choices">
              {[3900, 5772, 8200, 42000].map((k, j) => (
                <button
                  key={k}
                  className={star.stellarK === k ? 'selected' : ''}
                  onClick={() => adjust(star.id, k)}
                >
                  {['冰封', '温和', '炽热', '熔岩'][j]}
                </button>
              ))}
            </div>
          </section>
        )}
        <div className="weather-tabs">
          {['水循环', '纬带探针', '热平衡'].map((name, j) => (
            <button
              key={name}
              className={j === tab ? 'current' : ''}
              onClick={() => {
                show(j)
                if (j === 1 && !map) set({ weatherMap: 1 })
              }}
            >
              {name}
            </button>
          ))}
        </div>
        {tab === 0 ? (
          <div className="weather-data">
            <Row name="总水柱" value={fmt(l.water) + ' kg/m²'} />
            <div className="mixbar">
              {phases.map((a) => (
                <i
                  key={a.name}
                  style={{ width: pct(l.water ? a.value / l.water : 0), background: a.color }}
                />
              ))}
            </div>
            <div className="water-pools">
              {phases.map(({ name, value, icon: Icon, color }) => (
                <div key={name}>
                  <Icon style={{ color }} />
                  {name}
                  <b>{fmt(value)}</b>
                </div>
              ))}
            </div>
            <Row name="蒸发 / 升华" value={fmt(report.evap) + ' mm/天'} />
            <Row name="降水 · 水当量" value={fmt(report.rain) + ' mm/天'} />
            <Row name="平均云量" value={pct(report.cover)} />
            <small>
              {running || w.t
                ? '水柱按全球面积折算，四项单位均为 kg/m²。'
                : '按空格开始模拟，观察蒸发、云水与降水。'}
            </small>
          </div>
        ) : tab === 1 ? (
          <div className="weather-data">
            <div className="climate-line">
              <strong>
                {location(local.latitude)} · {weather}
              </strong>
              {fmt(local.t)} K
            </div>
            <div className="belt-chart">
              {bands.map((a, j) => (
                <button
                  key={j}
                  title={location(a.latitude) + ' · ' + fmt(a.t) + ' K'}
                  aria-label={location(a.latitude)}
                  className={index === j ? 'chosen' : ''}
                  onClick={() => set({ probeBelt: j })}
                >
                  <i
                    style={{
                      height:
                        (map === 2
                          ? Math.max(0.06, a.cover)
                          : Math.max(0.08, Math.min(1, (a.t - 200) / 130))) *
                          100 +
                        '%',
                      background: map === 2 ? '#92dcff' : heatColor(a.t),
                    }}
                  />
                </button>
              ))}
            </div>
            <div className="belt-labels">
              <button onClick={() => set({ probeBelt: 0 })}>南极侧</button>
              <span>赤道</span>
              <button onClick={() => set({ probeBelt: belts - 1 })}>北极侧</button>
            </div>
            <Row name="日均入射" value={fmt(local.sun) + ' W/m²'} />
            <Row name="云量 / 降水" value={pct(local.cover) + '　' + fmt(local.rain) + ' mm/天'} />
            <Row name="冰 / 海水" value={fmt(local.ice) + ' / ' + fmt(local.ocean) + ' kg/m²'} />
            <Row name="岩石熔融" value={pct(local.magma)} />
          </div>
        ) : (
          <div className="weather-data">
            <Row name="固定外压" value={fmt(b.surface!.pressure / 1000) + ' kPa'} />
            <Row name="有效反照率" value={pct(report.albedo)} />
            <Row
              name="吸收 / 散热"
              value={fmt(report.absorbed) + ' / ' + fmt(report.emission) + ' W/m²'}
            />
            <Row name="净热流" value={fmt(report.net) + ' W/m²'} />
            <Row name="水的沸点" value={fmt(l.boiling) + ' K'} />
            <Row name="表层岩石熔融" value={pct(report.magma)} />
            <small>仅模拟表层，深部温度由内部结构设定。</small>
          </div>
        )}
        <div className="weather-actions">
          {!layerIssue(b) && (
            <button onClick={() => openInterior(b)}>
              <Layers3 />
              内部结构
            </button>
          )}
          <button className="primary" onClick={() => openEditor(b)}>
            <Pencil />
            编辑气候
          </button>
        </div>
      </aside>
      {map === 0 && (
        <div className="weather-summary">
          <Flame />
          表层熔融 {pct(report.magma)}
          <span />
          南北温差 {fmt(Math.abs(bands[0].t - bands[belts - 1].t))} K
        </div>
      )}
    </>
  )
}
