import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { GalaxyFrame } from './galaxy.ts'

export function galaxyRenderer(canvas: HTMLCanvasElement, count: number, low: boolean) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'low-power',
  })
  let resolution = Math.min(devicePixelRatio || 1, low ? 0.8 : 1.25)
  renderer.setPixelRatio(resolution)
  renderer.setClearColor(0x03050c)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1500)
  camera.position.set(0, -65, 150)
  camera.up.set(0, 0, 1)
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = true
  controls.dampingFactor = 0.12
  controls.minDistance = 20
  controls.maxDistance = 600
  controls.enablePan = true
  controls.target.set(0, 0, 0)
  controls.update()
  let seed = 7919
  const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296
  const colors = new Float32Array(count * 3),
    sizes = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const t = rand(),
      a = i < count / 2
    // Two origin colors with a spread of stellar temperatures. Display, not stellar evolution.
    colors.set(
      a ? [0.28 + 0.65 * t, 0.49 + 0.48 * t, 1] : [1, 0.34 + 0.6 * t, 0.17 + 0.76 * t],
      i * 3,
    )
    sizes[i] = 0.65 + 1.25 * rand() ** 3
  }
  const geometry = new THREE.BufferGeometry()
  const attr = new THREE.BufferAttribute(new Float32Array(count * 3), 3)
  attr.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', attr)
  geometry.setAttribute('tint', new THREE.BufferAttribute(colors, 3))
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1))
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ratio: { value: renderer.getPixelRatio() },
      zoom: { value: 1 },
      intensity: { value: Math.min(1.6, Math.sqrt(12000 / count)) },
    },
    vertexShader: `
      attribute vec3 tint;
      attribute float size;
      uniform float ratio;
      uniform float zoom;
      varying vec3 color;
      void main(){
        color=tint;
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;
        gl_PointSize=clamp(size*4.0*ratio*zoom,1.5,12.0);
      }`,
    fragmentShader: `
      varying vec3 color;
      uniform float intensity;
      void main(){
        float r=length(gl_PointCoord-vec2(0.5))*2.;
        if(r>1.)discard;
        float core=exp(-r*r*17.);
        float haze=0.20*exp(-r*r*4.)*(1.-smoothstep(.65,1.,r));
        gl_FragColor=vec4(color,(core+haze)*0.72*intensity);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const points = new THREE.Points(geometry, material)
  points.frustumCulled = false
  points.visible = false
  scene.add(points)
  // Subtle procedural background. It is not part of the encounter calculation.
  const stars = new Float32Array(1200 * 3)
  for (let i = 0; i < stars.length; i += 3) {
    const z = 2 * rand() - 1,
      phase = rand() * Math.PI * 2,
      r = Math.sqrt(1 - z * z) * 750
    stars.set([r * Math.cos(phase), r * Math.sin(phase), 750 * z], i)
  }
  const back = new THREE.BufferGeometry()
  back.setAttribute('position', new THREE.BufferAttribute(stars, 3))
  const backMaterial = new THREE.PointsMaterial({
    color: 0x7184a2,
    size: 0.9,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.37,
    depthWrite: false,
  })
  scene.add(new THREE.Points(back, backMaterial))
  let width = 0,
    height = 0,
    dirty = true
  let first = true,
    extent = 58
  return {
    update(frame: GalaxyFrame) {
      extent =
        Math.max(
          24,
          Math.hypot(...frame.centers.slice(0, 3)),
          Math.hypot(...frame.centers.slice(3)),
        ) + 24
      attr.array.set(frame.positions)
      attr.needsUpdate = true
      if (first) {
        first = false
        points.visible = true
      }
      dirty = true
    },
    lowerResolution() {
      const next = Math.max(0.65, resolution - 0.15)
      if (next >= resolution) return
      resolution = next
      renderer.setPixelRatio(resolution)
      material.uniforms.ratio.value = resolution
      dirty = true
    },
    orbit(value: boolean) {
      controls.autoRotate = value
      controls.autoRotateSpeed = 0.7
      dirty = true
    },
    view(top: boolean) {
      controls.target.set(0, 0, 0)
      const distance = Math.min(580, Math.max(120, extent / (0.38 * Math.min(1, camera.aspect))))
      camera.position.set(0, top ? -0.01 : -distance * 0.38, distance)
      controls.update()
      dirty = true
    },
    draw() {
      const w = canvas.clientWidth,
        h = canvas.clientHeight
      if (!w || !h) return
      if (w !== width || h !== height) {
        width = w
        height = h
        renderer.setSize(w, h, false)
        camera.aspect = w / h
        camera.updateProjectionMatrix()
        dirty = true
      }
      const changed = controls.update()
      if (dirty || changed) {
        material.uniforms.zoom.value = Math.max(
          0.65,
          Math.min(2.8, 165 / camera.position.distanceTo(controls.target)),
        )
        renderer.render(scene, camera)
        dirty = false
      }
    },
    destroy() {
      controls.dispose()
      geometry.dispose()
      material.dispose()
      back.dispose()
      backMaterial.dispose()
      renderer.dispose()
    },
  }
}
