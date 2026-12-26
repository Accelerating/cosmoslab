import { picture, detail, governor, stats } from './performance'
import { fieldModel } from './gravity'
import { fieldRenderer, drawMarkers, cometTail } from './fieldMap'
import { fluidStats, scaleSpeed } from './hydro'
import { trackAt } from './lifecycle'
import { diskStats } from './formation'
import { parameters, remaining } from './matter'
import { diskLight } from './accretion'
import { fluidFlash, scatter } from './radiance'
import { markFlows } from './streams'
import { fitMarkers, fitRelative } from './projection'
import { impactPlayer } from './impactMotion'
import { effects, glowCrust } from './effects'
import { tide } from './encounters'
import { useEffect, useRef, useState } from 'react'
import {
  AU,
  orbitalMu,
  add,
  sub,
  zero,
  norm,
  mul,
  unit,
  cross,
  dot,
  type Body,
  type Vec,
  type Track,
} from './physics'
import { skyRenderer, paintSky, halo, random, type Disc } from './sky'
import {
  set,
  sizeMode,
  get,
  byId,
  updateField,
  configureCloud,
  candidate,
  select,
  updateDraft,
  useGame,
} from './store'

// Osculating two-body conics are only visual guides. Forecasts come from the N-body worker.
function conic(b: Body, ref: Body, segments = 200) {
  const p = sub(b.p, ref.p),
    v = sub(b.v, ref.v),
    h = cross(p, v),
    mu = orbitalMu(b, ref)
  if (!norm(h)) return []
  const eccentric = sub(mul(cross(v, h), 1 / mu), unit(p)),
    e = norm(eccentric)
  if (e >= 1 || !Number.isFinite(e)) return []
  const u = e > 1e-7 ? unit(eccentric) : unit(p),
    t = unit(cross(h, u)),
    l = dot(h, h) / mu
  return Array.from({ length: segments + 1 }, (_, i) => {
    const a = (i * 2 * Math.PI) / segments
    return add(ref.p, mul(add(mul(u, Math.cos(a)), mul(t, Math.sin(a))), l / (1 + e * Math.cos(a))))
  })
}
function init(root: HTMLDivElement, unsupported: () => void, onLoss: () => void, onRestore: () => void) {
  const [stars, lines, gl, labels] = Array.from(root.querySelectorAll('canvas'))
  const ctx = lines.getContext('2d'),
    top = labels.getContext('2d')
  if (!ctx || !top || !gl.getContext('webgl2', { alpha: true, antialias: true })) {
    unsupported()
    return
  }
  let dirty = true
  let sky: ReturnType<typeof skyRenderer>
  try {
    sky = skyRenderer(gl, () => {
      dirty = true
    })
  } catch {
    unsupported()
    return
  }
  let lost = false
  function lose(event: Event) {
    event.preventDefault()
    lost = true
    set({ running: false, until: undefined, actual: 0, hidden: false })
    onLoss()
  }
  function restore() {
    lost = false
    dirty = true
    onRestore()
  }
  gl.addEventListener('webglcontextlost', lose)
  gl.addEventListener('webglcontextrestored', restore)
  let width = 0,
    height = 0,
    dpr = 1,
    span = AU,
    closeZoom = 1,
    zoom = 1,
    pan = [0, 0],
    yaw = 0,
    pitch = 0.57,
    roll = 0.145,
    raf = 0
  const labelRects = new Map<string, { x: number; y: number; hw: number }>()
  let camera: unknown = null,
    discs: Disc[] = [],
    scale = 1,
    origin = zero(),
    compress = false,
    cx = 0,
    cy = 0
  const drawField = fieldRenderer()
  let lastWorld: ReturnType<typeof get>['w'] | undefined
  let lastModel: ReturnType<typeof fieldModel> | undefined
  let previewFamily = '',
    previewZoom = 1,
    previewPan = [0, 0]
  let groupOrigin = zero()
  let fieldMode = false,
    groupCamera = false,
    fieldZoom = 1,
    fieldPan = [0, 0]
  const rand = random(115)
  const belt = Array.from({ length: 1900 }, () => {
    const a = rand() * Math.PI * 2,
      r = AU * (2.15 + rand() * 1.23)
    return { p: [Math.cos(a) * r, Math.sin(a) * r, (rand() - 0.5) * AU * 0.26] as Vec, k: rand() }
  })
  function rotate([x, y, z]: Vec): Vec {
    if (fieldMode) return [x, y, z]
    const u = x * Math.cos(yaw) + y * Math.sin(yaw),
      v = y * Math.cos(yaw) - x * Math.sin(yaw)
    const t = v * Math.sin(pitch) + z * Math.cos(pitch)
    return [
      u * Math.cos(roll) - t * Math.sin(roll),
      t * Math.cos(roll) + u * Math.sin(roll),
      z * Math.sin(pitch) - v * Math.cos(pitch),
    ]
  }
  const radialGain = 5
  function project(p: Vec) {
    let diff = sub(p, origin)
    const d = norm(diff)
    if (compress && d)
      diff = mul(
        diff,
        ((Math.log1p((radialGain * d) / AU) / Math.log1p((radialGain * span) / AU)) * span) / d,
      )
    const [x, y, z] = rotate(diff)
    return [cx + x * scale, cy - y * scale, z * scale]
  }
  function screenToPlane(x: number, y: number, z: number): Vec {
    const a = (x - cx) / scale,
      b = (cy - y) / scale
    if (fieldMode) return [origin[0] + a, origin[1] + b, z]
    const u = a * Math.cos(roll) + b * Math.sin(roll),
      v = b * Math.cos(roll) - a * Math.sin(roll)
    const dz = z - origin[2],
      s = Math.sin(pitch)
    let k = 1
    if (compress && dz === 0) {
      const display = Math.hypot(u, v / s)
      if (display)
        k =
          (Math.expm1((display / span) * Math.log1p((radialGain * span) / AU)) * AU) /
          (radialGain * display)
    } else if (compress) {
      // Intersect the inverse radial display transform with the requested height.
      for (let i = 0; i < 18; i++) {
        const d = Math.hypot(u * k, (v * k - dz * Math.cos(pitch)) / s, dz)
        if (!d) break
        k = (d * Math.log1p((radialGain * span) / AU)) / (Math.log1p((radialGain * d) / AU) * span)
      }
    }
    const vy = (v * k - dz * Math.cos(pitch)) / s
    return [
      origin[0] + u * k * Math.cos(yaw) - vy * Math.sin(yaw),
      origin[1] + u * k * Math.sin(yaw) + vy * Math.cos(yaw),
      z,
    ]
  }
  const motion = impactPlayer()
  let frameBirth = false
  let previousFollow = ''
  function draw() {
    if (get().draft?.interior) return
    const s = get(),
      w = candidate(s),
      real = s.w.bodies
    const focus =
      (s.draft ? s.draft.climate : s.environment) && !s.draft?.isNew
        ? s.draft?.b || byId(w, s.selected)
        : undefined
    const single =
      s.panel !== '引力场' &&
      !s.batch &&
      s.sceneName === '恒星一生' &&
      real.length === 1 &&
      !!real[0].life &&
      !w.cloud &&
      !s.draft
    fieldMode = s.panel === '引力场'
    if (fieldMode && lastWorld !== w) lastModel = fieldModel(w)
    lastWorld = fieldMode ? w : undefined
    const model = fieldMode ? lastModel : undefined
    if (previewFamily !== (s.batch?.recipe.family ?? '')) {
      previewFamily = s.batch?.recipe.family ?? ''
      previewZoom = 1
      previewPan = [0, 0]
    }
    const sidebar =
      fieldMode ||
      !!s.batch ||
      ((w.experiment || w.cloud || single) && !s.foldLab && !s.panel) ||
      s.panel === '设置' ||
      s.panel === '编辑' ||
      s.panel === '查看'
    const level = picture(s.device, s.autoLevel),
      quality = level === '高清',
      budget = detail[level]
    const pixelRatio = Math.min(budget.resolution, window.devicePixelRatio || 1)
    stats.ratio = pixelRatio
    stats.visual = 0
    if (width !== root.clientWidth || height !== root.clientHeight || pixelRatio !== dpr) {
      width = root.clientWidth
      height = root.clientHeight
      dpr = pixelRatio
      for (const c of [stars, lines, labels]) {
        // Keep label glyphs legible even at sub-native scene resolution.
        const ratio = c === labels ? Math.max(1, dpr) : dpr
        c.width = width * ratio
        c.height = height * ratio
        c.getContext('2d')!.scale(ratio, ratio)
      }
      sky.resize(width, height, dpr)
      paintSky(stars.getContext('2d')!, width, height)
    }
    const mode = sizeMode(s)
    const marks = mode !== '真实比例'
    const relative = mode === '等比大小'
    const central = real.reduce<Body | undefined>((m, b) => (!m || b.m > m.m ? b : m), undefined)
    const pair =
      !w.hydro &&
      !w.cloud &&
      s.sceneName === '黑洞吸积' &&
      w.experiment &&
      w.experiment.ids.map((id) => byId(w, id))
    const proto = w.cloud?.taken ? real.find((b) => b.id === w.cloud!.starId && b.proto) : undefined
    const disk = proto && w.cloud ? diskStats(w.cloud, proto) : undefined
    const solar = s.sceneName === '太阳系' && real.length > 1 && !w.cloud
    if (camera !== s.camera && s.camera.action === 'home') {
      groupCamera = false
      fieldPan = [0, 0]
      fieldZoom = 1
    }
    if (camera !== s.camera && s.camera.action === 'group') groupCamera = true
    compress = solar && marks && !fieldMode && !s.batch && !groupCamera
    if (groupCamera) groupOrigin = byId(w, s.follow)?.p ?? groupOrigin
    // A newly added massive black hole must not move the logarithmic map's
    // centre away from the Sun and squeeze all the inner orbits together.
    const mapCenter = solar ? (real.find((b) => b.kind === '恒星') ?? central) : undefined
    origin = groupCamera ? groupOrigin : (mapCenter?.p ?? zero())
    if (camera !== s.camera) {
      camera = s.camera
      if (s.camera.action === 'home') {
        frameBirth = !!(w.cloud?.recipe.formation && !w.t && !real.length && !s.cloudDraft)
        pan = [0, 0]
        yaw = pair ? 0.94 : 0
        pitch = w.cloud?.recipe.formation
          ? 0.48
          : solar
            ? 0.57
            : s.sceneName === '潮汐解体'
              ? 0.49
              : 0.72
        zoom = 1
        closeZoom = 1
        roll = 0.145
        span = real.length ? Math.max(...real.map((b) => norm(sub(b.p, origin)) + b.r * 3)) : AU * 2
        if (!solar) span *= 1.17
        if (pair && pair[0] && pair[1]) span = 0.81 * norm(sub(pair[1].p, pair[0].p))
        else if (pair && pair[0]?.disk) span = pair[0].disk.radius * 2.6
        if (real.length === 1 && span < real[0].r * 5) span = real[0].r * 8
        if (w.cloud) {
          const extent = Math.max(...w.cloud.particles.map((b) => norm(sub(b.p, origin))))
          span = Math.max(real.length ? span : 0, extent * 1.07, parameters(w.cloud.recipe).h * 2)
        }
      } else if (s.camera.action === 'disk' && disk && w.cloud) {
        frameBirth = false
        const n = disk.axis[2] < 0 ? mul(disk.axis, -1) : disk.axis
        yaw = Math.atan2(n[0], -n[1]) + (s.camera.value ? 0 : Math.PI / 2)
        pitch = s.camera.value ? Math.asin(Math.min(1, n[2])) : 0.13
        pan = [0, 0]
        zoom = 1
        span = Math.max(disk.radius * (s.camera.value ? 1.68 : 1.31), parameters(w.cloud.recipe).h * 1.1)
      } else if (s.camera.action === 'group') {
        zoom = 1
        pan = [0, 0]
        span = s.camera.value * 1.13
      } else if (s.camera.action === 'zoom') {
        if (fieldMode) fieldZoom = Math.max(0.0001, Math.min(1e12, fieldZoom * s.camera.value))
        else zoom = Math.max(0.0001, Math.min(1e12, zoom * s.camera.value))
      } else pan = [0, 0]
    }
    const space = width - (sidebar && width > 760 && !s.hidden ? (s.batch ? 370 : 335) : 0)
    scale =
      (zoom *
        Math.min(space * 0.444, height * (w.cloud ? (w.cloud.recipe.twin ? 0.63 : 0.38) : 0.684))) /
      span
    if (frameBirth && proto?.proto && real.length === 1 && !s.draft && !s.follow) {
      const t = Math.max(0, Math.min(1, (w.t - proto.proto.born) / (16 * 365 * 86400)))
      scale *= 1 + 1.25 * t * t * (3 - 2 * t)
    }
    if (pair && pair[0] && (pair[1] || pair[0].disk) && !s.draft && !s.follow && real.length <= 2) {
      const [hole, donor] = pair
      const delta = donor && sub(donor.p, hole.p)
      const share = donor ? donor.m / (donor.m + (donor.shed ?? 0)) : 0
      const weight = Math.min(1, Math.max(0, Math.log10(share / 0.0001) / 1.56))
      origin = delta ? add(hole.p, mul(delta, 0.53 * weight)) : hole.p
      const extent = delta ? norm(delta) : 0
      const diskRadius = hole.disk?.radius ?? 0
      scale *= span / Math.max(0.87 * extent * weight, 2.88 * diskRadius, span * 0.32)
    }
    const fluid = w.hydro
    if (fluid) {
      const { center, rms } = fluidStats(fluid)
      const focusFluid = s.follow === w.experiment?.ids[1] && fluid.particles.length
      const impact = fluid.mode === '行星碰撞'
      const size = focusFluid
        ? Math.max(fluid.radius * 1.65, rms * 2.12)
        : impact
          ? Math.max(fluid.radius * 3.4, rms * 1.47)
          : fluid.gap * (fluid.mode === '潮汐解体' ? 1.48 : 1)
      origin = focusFluid ? center : fluid.mode === '黑洞吸积' ? mul(center, 0.37) : zero()
      scale = (zoom * Math.min(space * 0.43, height * (impact ? 0.55 : 0.48))) / size
    }
    cx = space * 0.5 + pan[0]
    cy = height * (single && width <= 760 && !s.foldLab && !s.hidden ? 0.29 : 0.492) + pan[1]
    if (model?.mass) {
      origin = [model.center[0], model.center[1], 0]
      cx = space / 2 + fieldPan[0]
      cy = height * (width > 760 ? 0.49 : 0.28) + fieldPan[1]
      scale = (fieldZoom * Math.min(space * 0.4, height * (width > 760 ? 0.37 : 0.2))) / model.extent
    }
    if (s.batch && !s.batch.error) {
      origin = s.batch.center.p
      cx = space / 2 + previewPan[0]
      cy = height * (width > 760 ? 0.5 : 0.245) + previewPan[1]
      scale =
        (previewZoom * Math.min(space * 0.43, height * (width > 760 ? 0.495 : 0.205))) / s.batch.span
    }
    const film = s.look === '电影' && !model
    const { bodies, bursts } = motion(w, s.speed, film && !focus && !s.draft)
    const enhanced = film && s.device.enhanced && !focus && !s.draft && !s.batch && !s.cloudDraft
    const flash = enhanced && fluid ? fluidFlash(fluid, w.t) : undefined
    if (flash) bursts.push(flash)
    const retiring = s.follow && bodies.find((o) => o.target === s.follow && o.b.id === previousFollow)
    const following = retiring || bodies.find((o) => o.b.id === s.follow)
    if (!retiring) previousFollow = s.follow
    if (following && !model && !s.batch) {
      const [fx, fy] = project(following.p)
      cx += cx - fx
      cy += cy - fy
    }
    ctx!.clearRect(0, 0, width, height)
    top!.clearRect(0, 0, width, height)
    function path(pts: Vec[], color: string, dashed = false, lineWidth = 1) {
      if (!pts.length) return
      ctx!.beginPath()
      ctx!.strokeStyle = color
      ctx!.lineWidth = lineWidth
      ctx!.setLineDash(dashed ? [5, 5] : [])
      for (const p of pts) {
        const [x, y] = project(p)
        ctx!.lineTo(x, y)
      }
      ctx!.stroke()
    }
    if (focus) {
      const weatherView = focus.weather && !s.draft && !s.hidden
      const x = weatherView
        ? width * (width < 760 ? 0.5 : width <= 1000 ? 0.42 : 0.446)
        : width * (s.hidden ? 0.5 : width < 760 ? 0.28 : s.draft ? 0.34 : 0.446)
      const y = height * (weatherView && width < 760 ? 0.29 : 0.49)
      const r = weatherView
        ? closeZoom *
          Math.min(width * (width < 760 ? 0.32 : 0.18), height * (width < 760 ? 0.13 : 0.278))
        : closeZoom * Math.min(width * (width < 760 ? 0.2 : 0.18), height * 0.323)
      const target = { b: focus, x, y, r, z: 0, map: weatherView ? s.weatherMap : 0, band: s.probeBelt }
      discs = [target]
      labelRects.clear()
      if (focus.glow) halo(ctx!, focus, x, y, r, film)
      else if (focus.surface?.pressure) {
        const air = Math.min(1, Math.log1p(focus.surface.pressure / 500) / 5.31)
        const g = ctx!.createRadialGradient(x, y, 0.99 * r, x, y, 1.26 * r)
        const hot = focus.weather && focus.surface.temperature > 1250 && !target.map
        g.addColorStop(0, hot ? '#ffb452e9' : '#69caffc9')
        g.addColorStop(0.09, hot ? '#ff5b175f' : '#449bff55')
        g.addColorStop(0.32, hot ? '#e632092a' : '#236bda24')
        g.addColorStop(1, '#194db000')
        ctx!.save()
        ctx!.globalAlpha = air
        ctx!.fillStyle = g
        ctx!.fillRect(x - r * 1.3, y - r * 1.3, r * 2.6, r * 2.6)
        ctx!.restore()
      }
      const sources = w.bodies.filter((b) => b.id !== focus.id && b.glow).map((b) => ({ ...target, b }))
      sky.draw([target, ...sources], width, height, w.t, rotate, film, focus.id, yaw, [], quality)
      return
    }
    const view = { width, height, scale, project }
    if (model) drawField(ctx!, model, s.field, view)
    if (!model && (s.look === '科学' || s.draft || s.cloudDraft)) {
      const length = 10 ** Math.floor(Math.log10(85 / scale))
      for (let i = -18; i <= 18; i++) {
        const d = i * length,
          l = 18 * length
        path([add(origin, [d, -l, 0]), add(origin, [d, l, 0])], i ? '#9cf2ff14' : '#9cf2ff45')
        path([add(origin, [-l, d, 0]), add(origin, [l, d, 0])], i ? '#9cf2ff14' : '#9cf2ff45')
      }
    }
    if (solar && central && film && marks && !s.batch && !groupCamera && central.name === '太阳') {
      stats.visual += budget.belt
      for (let i = 0; i < budget.belt; i++) {
        const { p, k } = belt[i]
        const [x, y] = project(add(p, origin))
        ctx!.fillStyle = k > 0.75 ? '#d7c5ad70' : '#9eaecc51'
        ctx!.fillRect(x, y, 0.45 + k, 0.45 + k)
      }
    }
    const active = s.draft?.b.id || s.selected,
      ref = s.draft ? s.draft.ref : s.ref
    if (s.batch) {
      for (const b of s.batch.members)
        path(
          conic(b, s.batch.center, budget.segments),
          b.kind === '彗星' ? '#75eaff60' : '#78cdff52',
          false,
          1.1,
        )
    }
    if (s.paths && !s.hidden && !s.batch && !model) {
      if (s.sceneName === '潮汐解体' && !w.simple && w.experiment) {
        const [host, moon] = w.experiment.ids.map((id) => byId(w, id))
        if (moon && host) {
          const r = tide(moon, host).radius
          const radial = unit(sub(moon.p, host.p)),
            tangent = unit(cross(cross(radial, sub(moon.v, host.v)), radial))
          path(
            Array.from({ length: 181 }, (_, i) =>
              add(
                host.p,
                add(
                  mul(radial, r * Math.cos((i * Math.PI) / 90)),
                  mul(tangent, r * Math.sin((i * Math.PI) / 90)),
                ),
              ),
            ),
            '#ffbc76b8',
            true,
          )
        }
      }
      if (central)
        for (const b of real) {
          if ((b.debris && b.id !== active) || b.fixed || b.id === s.draft?.b.id) continue
          let a: Body | undefined,
            best = 0
          for (const other of real) {
            if (other === b) continue
            const delta = sub(other.p, b.p)
            const attraction = other.m / dot(delta, delta)
            if (attraction > best) {
              best = attraction
              a = other
            }
          }
          if (!a) continue
          if (b === central && a.m < b.m * 0.01) continue
          let points = conic(b, a, b.id === active ? 200 : budget.segments)
          // Comparable masses orbit the shared centre, not a stationary primary.
          if (!a.fixed && real.length === 2) {
            const f = b.m / (b.m + a.m)
            const center = add(a.p, mul(sub(b.p, a.p), f))
            points = points.map((p) => add(center, mul(sub(p, a!.p), 1 - f)))
          }
          path(points, b.id === active ? '#f7b267a1' : '#a8bdd94d', false, b.id === active ? 1.3 : 0.85)
        }
      const refBody = byId(w, ref)
      function relativeTracks(tracks: Track[]) {
        const arr: Vec[] = []
        for (const f of tracks) {
          if (!f.points[active]) continue
          arr.push(
            refBody && f.points[ref]
              ? add(sub(f.points[active], f.points[ref]), refBody.p)
              : f.points[active],
          )
        }
        return arr
      }
      path(relativeTracks(s.history), '#60d5ec', false, 2)
      path(relativeTracks(s.forecast), '#ffc06b', true, 1.7)
    }
    const factor = Math.min(width / 1350, height / 760, 1.42)
    discs = bodies
      .filter(({ b, p }) => p.every(Number.isFinite) && b.r > 0 && Number.isFinite(b.r))
      .map(({ b, p, size: factor3D, ...pose }) => {
        const [x, y, z] = project(p)
        // The overview compresses the radius range, but still responds to
        // the actual size of an edited body, independent of its texture.
        const size = b.debris
          ? 3.6
          : b.kind === '黑洞'
            ? 24
            : b.proto
              ? (s.look === '科学' ? 7 : 16) *
                (0.25 + 0.75 * Math.min(1, Math.max(0, (w.t - b.proto.born) / (2 * 365 * 86400))))
              : Math.max(
                  b.kind === '小行星' || b.kind === '彗星' ? 4 : 6,
                  Math.min(96, 68 * Math.pow(b.r / 696340000, 0.62)),
                )
        let visual = marks
          ? size *
            Math.max(0.6, factor) *
            Math.min(2.6, (model ? fieldZoom : s.batch ? previewZoom : zoom) ** 0.26)
          : 0
        if (model && marks) {
          // Scale down dense clusters of schematic markers on the linear field map.
          let gap = Infinity
          for (const other of real) {
            if (other.id === b.id) continue
            gap = Math.min(gap, Math.hypot(p[0] - other.p[0], p[1] - other.p[1]) * scale)
          }
          visual = Math.min(visual, Math.max(b.kind === '恒星' ? 6 : 2.5, gap * 0.38))
        }
        visual *= pose.marker ?? 1
        const star = b.life ? trackAt(b.life, w.t) : undefined
        const unitSize = Math.min(height * (width <= 760 ? 0.18 : 0.36), space * 0.36) * zoom
        const contract = star ? Math.max(0, Math.min(1, (star.ratio - 1.093) / 0.007)) : 0
        const display = star?.remnant
          ? star.ending === '白矮星'
            ? 0.094
            : 0.053
          : (0.37 + 0.31 * (star?.giant ?? 0)) * (1 - 0.79 * contract ** 3)
        const r = Math.min(
          30000,
          factor3D *
            (single && marks
              ? unitSize * display
              : Math.max(star?.remnant ? visual * 0.39 : visual, b.r * scale)),
        )
        let nova
        if (star?.remnant && film && marks) {
          const event = w.events.find((e) => e.ejection && e.subjects?.[0].id === b.id)
          if (event) {
            const phase = single ? star.burst : (w.t - event.t) / (100 * 86400)
            if (phase >= 0 && phase < 1)
              nova = { phase, size: single ? unitSize * 1.86 : Math.min(height * 0.7, 18 * r) }
          }
        }
        return { x, y, z, r, b, nova, size: factor3D, ...pose }
      })
      .filter((d) => [d.x, d.y, d.r, d.z].every(Number.isFinite))
      .sort((a, b) => a.z - b.z)
    if (relative)
      fitRelative(
        discs,
        scale,
        84 *
          Math.max(0.6, factor) *
          Math.min(6, (model ? fieldZoom : s.batch ? previewZoom : zoom) ** 0.63),
        fluid?.radius,
      )
    if (!w.simple) markFlows(discs, w.t, rotate, mode === '示意比例')
    if (mode === '示意比例' && !model && !single) fitMarkers(discs, scale)
    const plumes = effects(
      w,
      ctx!,
      top!,
      project,
      scale,
      quality,
      bursts,
      enhanced,
      !!flash,
      discs,
      rotate,
      marks,
    )
    const c = top!
    if (fluid) {
      const speed = scaleSpeed(fluid)
      const scientific = s.look === '科学'
      c.save()
      c.lineWidth = 1.3
      if (scientific && fluid.sink && !s.hidden) {
        const [x, y] = project(w.bodies[0].p)
        c.beginPath()
        c.setLineDash([5, 6])
        c.strokeStyle = '#ffbe77bb'
        c.arc(x, y, fluid.sink * scale, 0, Math.PI * 2)
        c.stroke()
        c.setLineDash([])
      }
      if (!scientific) c.globalCompositeOperation = 'lighter'
      const feed = enhanced && fluid.mode === '黑洞吸积' ? w.bodies[0] : undefined
      const diskCenter = feed && project(feed.p)
      for (const sample of fluid.particles) {
        const [x, y] = project(sample.p),
          [vx, vy] = rotate(sample.v)
        const hot = sample.heat > speed ** 2 * (fluid.first ? 0.5 : 0.08)
        const tint = fluid.first && sample.tag >= fluid.first ? '#ff975c' : '#7edcff'
        if (scientific) {
          c.fillStyle = tint
          c.strokeStyle = tint + 'aa'
          const f = 29 / Math.max(speed, Math.hypot(vx, vy))
          c.beginPath()
          c.moveTo(x, y)
          c.lineTo(x + vx * f, y - vy * f)
          c.stroke()
          c.beginPath()
          c.arc(x, y, 2.1, 0, Math.PI * 2)
          c.fill()
        } else if (film) {
          const rand = random(331 + sample.tag * 7687)
          const len = Math.hypot(vx, vy) || 1
          const width = fluid.h * scale
          const hue = hot
            ? '#fff0ba'
            : fluid.mode === '黑洞吸积' && fluid.gap / fluid.radius < 10
              ? '#ffbb66'
              : tint
          // Stretch only moving, disrupted gas. Bend each short tracer back
          // towards the projected well, never draw a line to the singularity.
          const shear = feed
            ? Math.min(1, Math.max(0, (len / speed) * 0.29)) *
              Math.min(1, (fluid.sink * 2) / norm(sub(sample.p, feed.p)))
            : 0
          c.strokeStyle = hue
          stats.visual += budget.fluid
          for (let j = 0; j < budget.fluid; j++) {
            const d = width * (0.12 + rand() * 0.94),
              angle = rand() * Math.PI * 2
            const px = x + Math.cos(angle) * d,
              py = y + Math.sin(angle) * d
            const trail =
              Math.min(38, width * 0.53) * rand() ** 3 * Math.min(1, len / speed) * (hot ? 1 : 0.26)
            c.globalAlpha = 0.05 + 0.55 * rand() ** 5
            c.lineWidth = 0.5 + rand() * 0.8
            c.beginPath()
            c.moveTo(px, py)
            if (shear && diskCenter) {
              const dx = diskCenter[0] - x,
                dy = diskCenter[1] - y
              const dist = Math.hypot(dx, dy)
              const run = trail + Math.min(96, width * 3.9, 0.44 * dist) * shear * rand() ** 2
              const bend = (0.46 * run * run) / Math.max(1, dist * dist)
              c.lineWidth *= 0.7
              c.globalAlpha *= 0.53 + 0.79 * shear
              if (j === 0) {
                c.fillStyle = hue
                c.fillRect(px - 0.75, py - 0.75, 1.5, 1.5)
              }
              c.quadraticCurveTo(
                px - ((0.5 * vx) / len) * run,
                py + ((0.5 * vy) / len) * run,
                px - (vx / len) * run + dx * bend,
                py + (vy / len) * run + dy * bend,
              )
            } else c.lineTo(px - (vx / len) * trail, py + (vy / len) * trail)
            c.stroke()
          }
        }
      }
      c.restore()
    }
    if (w.cloud) {
      const { gas, speed, h } = remaining(w.cloud)
      const scientific = s.look === '科学'
      const baseNoise = random(7715)
      if (proto && disk && scientific) {
        const axis = disk.axis
        const a = unit(cross(axis, Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])),
          b = cross(axis, a)
        path(
          Array.from({ length: 121 }, (_, i) => {
            const theta = (i * Math.PI) / 60
            return add(proto.p, mul(add(mul(a, Math.cos(theta)), mul(b, Math.sin(theta))), 0.4 * h))
          }),
          '#ffc475cc',
          true,
          1.3,
        )
      }
      c.save()
      c.lineWidth = 1
      c.globalCompositeOperation = scientific ? 'source-over' : proto ? 'screen' : 'lighter'
      for (const [i, { p, v, tag }] of w.cloud.particles.entries()) {
        const noise = tag === undefined ? baseNoise : random(7715 + tag * 2357)
        const inDisk = disk?.members.has(i)
        const [x, y] = project(p),
          [vx, vy] = rotate(v)
        const dust = i >= gas
        const color = dust ? '#ffb658' : '#79daff'
        if (scientific) {
          c.strokeStyle = color + '99'
          c.fillStyle = color
          c.beginPath()
          c.moveTo(x, y)
          const length = 27 / Math.max(speed, Math.hypot(vx, vy))
          c.lineTo(x + vx * length, y - vy * length)
          c.stroke()
          c.beginPath()
          c.arc(x, y, dust ? 2.4 : 1.75, 0, 2 * Math.PI)
          c.fill()
          if (inDisk) {
            c.strokeStyle = '#74ffda9e'
            c.beginPath()
            c.arc(x, y, 4.5, 0, 2 * Math.PI)
            c.stroke()
          }
        } else if (film) {
          c.fillStyle = dust ? '#ffb24c' : '#bfe6ff'
          // Short arcs follow each resolved particle's orbital plane. The
          // additional samples are visual only and stay attached to its tag.
          if (inDisk && proto) {
            const dp = sub(p, proto.p),
              r = norm(dp)
            const u = unit(dp),
              normal = unit(cross(dp, sub(v, proto.v))),
              tangent = cross(normal, u)
            const hot = Math.min(1, h / r)
            c.strokeStyle = dust ? '#ffb26f' : '#a3eaff'
            const strands = budget.strands
            for (let j = 0; j < strands; j++) {
              const dr = r * (1 + (noise() - 0.5) * 0.22),
                z = (noise() - 0.5) * dr * 0.08
              const arc = 0.28 + noise() * 0.68
              c.globalAlpha =
                (0.035 + noise() * 0.1) *
                Math.min(1, (h * scale) / 155) *
                Math.min(1, (w.t - proto.proto!.born) / (3 * 365 * 86400))
              c.lineWidth = 0.4 + noise() ** 3 * 1.5
              c.beginPath()
              for (let k = 0; k <= 15; k++) {
                const theta = (-arc * k) / 15
                const d = dr * (1 + 0.04 * theta)
                const q = add(
                  proto.p,
                  add(
                    mul(normal, z),
                    add(mul(u, Math.cos(theta) * d), mul(tangent, Math.sin(theta) * d)),
                  ),
                )
                const [sx, sy] = project(q)
                c.lineTo(sx, sy)
              }
              c.stroke()
            }
            c.fillStyle = dust ? '#ffd17a' : hot > 0.8 ? '#ffdbba' : '#caf5ff'
          }
          const spread = h * scale * (inDisk ? 0.37 : 1)
          const n = budget.cloud
          stats.visual += n
          for (let j = 0; j < n; j++) {
            const u = noise() + noise() - 1,
              l = (noise() + noise() - 1) * 0.27
            const size = 0.5 + noise() ** 5 * (dust ? 1.65 : 1.1)
            const px = x + spread * (l + (u * 0.53 * vx) / Math.max(speed, Math.hypot(vx, vy)))
            const py =
              y +
              spread *
                ((noise() + noise() - 1) * 0.27 - (u * 0.53 * vy) / Math.max(speed, Math.hypot(vx, vy)))
            c.globalAlpha = (dust ? 0.62 : 0.34) * (inDisk ? 0.64 : 1) * Math.min(1, spread / 30)
            c.fillRect(px, py, size, size)
          }
        }
      }
      c.restore()
    }
    if (model && !s.hidden) drawMarkers(c, model, s.field, view, w.bodies.length)
    labelRects.clear()
    for (const { x, y, r, b, pull, nova, label = 1, heat = 0 } of discs) {
      if (x < -5 * r || x > width + 5 * r || y < -5 * r || y > height + 5 * r || r <= 0) continue
      if (b.kind === '彗星' && film) cometTail(ctx!, b, w.bodies, x, y, r, project)
      if (pull && b.glow) {
        const [dx, dy] = pull.axis
        const f = pull.amount * Math.hypot(dx, dy)
        ctx!.save()
        ctx!.translate(x + dx * r * f * 0.19, y - dy * r * f * 0.19)
        ctx!.rotate(Math.atan2(-dy, dx))
        ctx!.scale(1 + 0.42 * f, 1 - 0.19 * f)
        halo(ctx!, b, 0, 0, r, film)
        ctx!.restore()
      } else if (b.glow || b.kind === '黑洞') halo(ctx!, b, x, y, r, film)
      if (enhanced && b.disk && b.kind === '黑洞' && !w.simple) {
        const power = diskLight(b.disk, w.t)
        const extent = Math.max(4.25 * r, b.disk.radius * scale)
        scatter(c, x, y, extent * 2.5, power * 0.43, false, r)
      }
      if (enhanced && nova && b.life && b.life.initial >= 8) {
        scatter(
          c,
          x,
          y,
          nova.size * 0.84,
          0.49 * Math.exp(-8 * nova.phase),
          true,
          b.kind === '黑洞' ? r : 0,
        )
      }
      if (film && b.proto && b.glow && r > 1) {
        const light = c.createRadialGradient(x, y, r * 0.45, x, y, r * 5.5)
        light.addColorStop(0, '#fff7cbba')
        light.addColorStop(0.16, '#ffc16960')
        light.addColorStop(0.5, '#ff8d3722')
        light.addColorStop(1, '#ff662200')
        c.save()
        c.globalCompositeOperation = 'screen'
        c.fillStyle = light
        c.fillRect(x - r * 6, y - r * 6, r * 12, r * 12)
        c.restore()
      }
      if (film && r > 2) glowCrust(ctx!, b, w.t, x, y, r, heat)
      if (s.hidden || (single && !s.panel && !s.foldLab)) continue
      if (relative && r < 3 && s.labels && !b.debris && label > 0) {
        c.save()
        c.globalAlpha = label * Math.min(1, 3 - r)
        c.strokeStyle = b.kind === '黑洞' ? '#ffbf7c' : '#bde1feac'
        c.shadowColor = '#000'
        c.shadowBlur = 3
        c.lineWidth = 1.2
        c.beginPath()
        c.arc(x, y, b.kind === '黑洞' ? 7 : 4.5, 0, Math.PI * 2)
        c.stroke()
        if (r < 1) {
          c.fillStyle = b.kind === '黑洞' ? '#ffbf7c' : b.color
          c.fillRect(x - 1, y - 1, 2, 2)
        }
        c.restore()
      }
      if (b.id === active) {
        c.beginPath()
        c.arc(x, y, r + 7, 0, Math.PI * 2)
        c.strokeStyle = '#ffbb68'
        c.lineWidth = 1.3
        c.stroke()
      }
      if (
        !(
          model &&
          b.id !== active &&
          discs.some((other) => other.b.m > b.m && Math.hypot(other.x - x, other.y - y) < other.r + 22)
        ) &&
        !(s.batch && b.id !== s.batch.center.id && !s.batch.members.includes(b)) &&
        !(
          w.bodies.length > (b.kind === '彗星' ? 6 : 16) &&
          ['彗星', '小行星', '卫星'].includes(b.kind) &&
          b.id !== active
        ) &&
        s.labels &&
        label > 0 &&
        (!b.debris || b.id === active)
      ) {
        c.globalAlpha = label
        c.font = '500 13px system-ui, sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.shadowColor = '#020611'
        c.shadowBlur = 4
        c.lineWidth = 3.5
        c.lineJoin = 'round'
        c.strokeStyle = '#050a15aa'
        c.fillStyle = b.id === active ? '#ffc47d' : b.kind === '恒星' ? '#ffda94' : '#e3eaf6'
        const name = (b.fixed ? '⚓ ' : '') + (b.name.length > 14 ? b.name.slice(0, 13) + '…' : b.name)
        const hw = c.measureText(name).width / 2 + 4
        const offsets = [r + 19, -r - 19, r + 38, -r - 38, r + 57, -r - 57, r + 76, -r - 76]
        const dy = offsets.find(
          (dy) =>
            y + dy > 10 &&
            y + dy < height - 10 &&
            !discs.some(
              (other) =>
                other.b !== b &&
                (!other.b.debris || b.debris) &&
                Math.hypot(Math.max(0, Math.abs(other.x - x) - hw), other.y - y - dy) < other.r + 9,
            ) &&
            !Array.from(labelRects.values()).some(
              (q) => Math.abs(q.x - x) < hw + q.hw && Math.abs(q.y - y - dy) < 18,
            ),
        )
        if (dy !== undefined) {
          if (Math.abs(dy) > r + 20) {
            const sign = Math.sign(dy)
            c.save()
            c.shadowBlur = 0
            c.lineWidth = 1
            c.strokeStyle = b.id === active ? '#ffbb68ab' : '#b5c9df75'
            c.beginPath()
            c.moveTo(x, y + sign * (r + 3))
            c.lineTo(x, y + dy - sign * 10)
            c.stroke()
            c.restore()
          }
          labelRects.set(b.id, { x, y: y + dy, hw })
          c.strokeText(name, x, y + dy)
          c.fillText(name, x, y + dy)
        }
        c.shadowBlur = 0
        c.globalAlpha = 1
      }
      if (b.id === active && s.draft) {
        const velocity = sub(b.v, byId(w, ref)?.v || zero())
        const [vx, vy] = rotate(unit(velocity))
        if (norm(velocity)) {
          c.save()
          c.translate(x, y)
          c.rotate(Math.atan2(-vy, vx))
          c.fillStyle = '#7fe2fd'
          c.fillRect(r + 4, -1, 56, 2)
          c.beginPath()
          c.moveTo(r + 68, 0)
          c.lineTo(r + 58, -5)
          c.lineTo(r + 58, 5)
          c.fill()
          c.restore()
        }
      }
    }
    sky.draw(
      discs,
      width,
      height,
      w.t,
      rotate,
      film,
      undefined,
      yaw,
      plumes,
      quality,
      w.simple ? 0 : scale,
      w.hydro && s.look !== '科学'
        ? { hydro: w.hydro, project, scale, film }
        : w.cloud && s.look !== '科学'
          ? {
              cloud: w.cloud,
              project,
              scale,
              film,
              core: proto?.glow ? discs.find((d) => d.b === proto) : undefined,
              members: disk?.members,
            }
          : undefined,
      enhanced,
    )
  }
  let started = 0,
    frames = 0,
    adjust = governor()
  function frame(now = performance.now()) {
    const s = get()
    const active = s.running && !document.hidden && !s.observing && !s.notebook
    if (!active) {
      if (started) {
        started = frames = stats.fps = 0
        adjust = governor()
      }
    } else if (!started) started = now
    if (dirty && !lost) {
      dirty = false
      draw()
      if (active) frames++
    }
    if (started && now - started >= 1000) {
      stats.fps = Math.round((frames * 1000) / (now - started))
      started = now
      frames = 0
      if (s.device.quality === '自动') {
        const autoLevel = adjust(s.autoLevel, stats.fps)
        if (autoLevel !== s.autoLevel) set({ autoLevel })
      } else adjust = governor()
    }
    raf = requestAnimationFrame(frame)
  }
  const unsubscribe = useGame.subscribe(() => {
    dirty = true
  })
  const resize = () => (dirty = true)
  window.addEventListener('resize', resize)
  const zoomAt = (k: number) => {
    if (fieldMode) fieldZoom = Math.max(0.0001, Math.min(1e12, fieldZoom * k))
    else if (get().batch) previewZoom = Math.min(1000, Math.max(0.1, previewZoom * k))
    else if (get().draft?.climate || get().environment)
      closeZoom = Math.max(0.45, Math.min(2, closeZoom * k))
    else zoom = Math.min(1e12, Math.max(0.0001, zoom * k))
    dirty = true
  }
  const hit = (x: number, y: number) => {
    // Small crowded markers should not steal a click on another body's face.
    let nearest: Disc | undefined,
      best = Infinity
    for (let i = discs.length - 1; i >= 0; i--) {
      const d = discs[i],
        label = labelRects.get(d.b.id)
      if (label && Math.abs(x - label.x) < label.hw && Math.abs(y - label.y) < 10) return d
      const distance = Math.hypot(x - d.x, y - d.y)
      if (distance <= d.r) return d
      if (distance < Math.max(13, d.r + 3) && distance - d.r < best) {
        nearest = d
        best = distance - d.r
      }
    }
    return nearest
  }
  let click: { x: number; y: number; time: number; b: Body } | undefined
  let drag:
    | {
        x: number
        y: number
        originX: number
        originY: number
        right: boolean
        moved: boolean
        launch: boolean
      }
    | undefined
  labels.onpointerdown = (e) => {
    const d = get().draft
    labels.setPointerCapture(e.pointerId)
    drag = {
      x: e.clientX,
      y: e.clientY,
      originX: e.clientX,
      originY: e.clientY,
      right: e.button !== 0,
      moved: false,
      launch: !d?.climate && d?.mode === '发射' && e.button === 0,
    }
    if (d && d.isNew && drag.launch)
      updateDraft({}, { p: screenToPlane(e.clientX, e.clientY, d.b.p[2]) })
  }
  labels.onpointermove = (e) => {
    const x = e.clientX,
      y = e.clientY
    if (fieldMode && !drag && !get().field.pinned) updateField({ probe: screenToPlane(x, y, 0) })
    labels.style.cursor = fieldMode
      ? 'crosshair'
      : get().draft || get().cloudDraft
        ? 'crosshair'
        : drag
          ? 'grabbing'
          : hit(x, y)
            ? 'pointer'
            : 'grab'
    if (!drag) return
    const dx = x - drag.x,
      dy = y - drag.y
    drag.x = x
    drag.y = y
    if (Math.hypot(x - drag.originX, y - drag.originY) > 3) drag.moved = true
    if (fieldMode && drag.moved) {
      fieldPan[0] += dx
      fieldPan[1] += dy
    } else if (drag.right && get().batch) {
      previewPan[0] += dx
      previewPan[1] += dy
    } else if (drag.right && !get().environment && !get().draft?.climate) {
      pan[0] += dx
      pan[1] += dy
    } else if (drag.launch) {
      const d = get().draft!
      const from = screenToPlane(drag.originX, drag.originY, 0),
        to = screenToPlane(x, y, 0)
      const dir = unit(sub(to, from))
      updateDraft(
        {},
        {
          v: add(
            byId(get().w, d.ref)?.v || zero(),
            mul(dir, Math.hypot(x - drag.originX, y - drag.originY) * 160),
          ),
        },
      )
    } else if (drag.moved) {
      yaw -= dx * 0.006
      pitch = Math.min(3.02, Math.max(0.12, pitch + dy * 0.005))
    }
    dirty = true
  }
  labels.onpointerup = (e) => {
    if (drag && !drag.moved && !drag.right && !get().environment && !get().draft?.climate) {
      const d = get().draft
      if (fieldMode) updateField({ probe: screenToPlane(e.clientX, e.clientY, 0), pinned: true })
      else if (get().batch) {
        drag = undefined
        return
      } else if (get().cloudDraft) configureCloud({ center: screenToPlane(e.clientX, e.clientY, 0) })
      else if (d) updateDraft({}, { p: screenToPlane(e.clientX, e.clientY, d.b.p[2]) })
      else {
        const x = e.clientX,
          y = e.clientY,
          time = performance.now()
        if (click && time - click.time < 400 && Math.hypot(click.x - x, click.y - y) < 6) {
          select(byId(get().w, click.b.id), true)
          click = undefined
        } else {
          const picked = hit(x, y)
          const b = picked && byId(get().w, picked.target ?? picked.b.id)
          click = b ? { x, y, time, b } : undefined
          select(b)
        }
      }
    }
    drag = undefined
  }
  labels.onpointercancel = () => (drag = undefined)

  labels.oncontextmenu = (e) => e.preventDefault()
  labels.onwheel = (e) => {
    e.preventDefault()
    zoomAt(Math.exp(-Math.min(200, Math.max(-200, e.deltaY)) * 0.0018))
  }
  frame()
  return () => {
    unsubscribe()
    cancelAnimationFrame(raf)
    gl.removeEventListener('webglcontextlost', lose)
    gl.removeEventListener('webglcontextrestored', restore)
    sky.destroy()
    window.removeEventListener('resize', resize)
  }
}
export function Viewport() {
  const ref = useRef<HTMLDivElement>(null),
    [failed, fail] = useState<'' | 'lost' | 'unsupported'>(''),
    [generation, retry] = useState(0)
  useEffect(
    () =>
      init(
        ref.current!,
        () => fail('unsupported'),
        () => fail('lost'),
        () => fail(''),
      ),
    [generation],
  )
  return (
    <div className="viewport" key={generation} ref={ref}>
      <canvas />
      <canvas />
      <canvas />
      <canvas aria-label="三维宇宙视图" />
      {failed && (
        <div className="compat" role="alert">
          <p>
            {failed === 'lost'
              ? '图形连接已中断，模拟已暂停。等待浏览器恢复或重建视图，当前宇宙会保留。'
              : '三维视图需要 WebGL 2，请开启浏览器硬件加速。仍可通过天体列表管理场景。'}
          </p>
          <button
            className="wide"
            onClick={() => {
              fail('')
              retry(generation + 1)
            }}
          >
            重建三维视图
          </button>
        </div>
      )}
    </div>
  )
}
