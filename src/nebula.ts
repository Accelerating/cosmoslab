import { scaleSpeed, type Hydro } from './hydro'
import * as THREE from 'three'
import type { Vec } from './vectors'
import { parameters, remaining, type Cloud } from './matter'

export type CloudView = ({ cloud: Cloud; hydro?: never } | { hydro: Hydro; cloud?: never }) & {
  scale: number
  project: (p: Vec) => number[]
  film: boolean
  core?: { x: number; y: number; r: number }
  members?: Set<number>
}

// Accumulate the two projected phases separately, then map their column
// densities to colour. Texture detail is attached to individual fluid samples.
const vertex = `
attribute float energy;
attribute vec3 center;
attribute vec4 flow;
varying vec2 uvLocal;
varying vec2 seed;
varying float dust;
varying float shock;
uniform float mode;
uniform float radius;
uniform bool film;
void main(){
  shock=energy;
  uvLocal=position.xy;
  seed=fract(vec2(.618034,.754878)*flow.w);
  dust=mod(flow.z,2.);
  float disk=step(1.5,flow.z);
  vec2 dir=normalize(flow.xy+vec2(.00001));
  float s=film?min(1.,length(flow.xy)):0.;
  vec2 offset=uvLocal*radius*vec2(1.+s*.35,1.-s*.46)*mix(1.,.61,dust);
  offset*=mix(vec2(1.),vec2(.72,.42),disk);
  if(mode>0.)offset=uvLocal*radius*vec2(1.+s*.31,1.-s*.15);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(center+vec3(mat2(dir,vec2(-dir.y,dir.x))*offset,0.),1.);
}`
const fragment = `
varying vec2 uvLocal;
varying vec2 seed;
varying float dust;
varying float shock;
uniform float mode;
uniform sampler2D noiseMap;
uniform bool film;
uniform float gain;
uniform float grains;
void main(){
  vec2 p=uvLocal;
  float d=dot(p,p);
  if(d>1.)discard;
  float f=exp(-4.8*d)*(1.-smoothstep(.67,1.,d));
  float detail=1.;
  if(film){
    vec2 uv=seed+p*vec2(.14,.27);
    vec2 warp=texture2D(noiseMap,uv*.76+seed).rg-.5;
    float n=texture2D(noiseMap,uv+warp*.17).r;
    float ridge=1.-smoothstep(.0,.13,abs(n-.45));
    detail=.23+2.2*n*n+.62*ridge*ridge;
    f*=.62+.74*texture2D(noiseMap,uv*.39).g;
  }
  if(mode>0.){
    float a=f*gain;
    gl_FragColor=vec4(a,a*dust,a*shock,a*detail);
    return;
  }
  gl_FragColor=vec4(vec3((1.-dust)*detail,dust*grains*detail,1.)*f*gain,1.);
}`
const tone = `
varying vec2 vUv;
uniform sampler2D density;
uniform float encoding;
uniform float mode;
uniform vec3 core;
uniform vec2 viewport;
uniform bool film;
void main(){
  vec4 value=texture2D(density,vUv);
  if(mode>0.){
    float d=value.r*encoding;
    if(d<.0003)discard;
    vec3 avg=value.gba/max(.00001,value.r);
    float grain=film?clamp((avg.z-.96)*2.2,-.85,1.):0.;
    float heat=smoothstep(.03,.92,avg.y);
    float depth=1.-exp(-1.94*d);
    vec2 stepUV=2./viewport;
    vec2 grad=vec2(texture2D(density,vUv-vec2(stepUV.x,0)).r-texture2D(density,vUv+vec2(stepUV.x,0)).r,
                   texture2D(density,vUv-vec2(0,stepUV.y)).r-texture2D(density,vUv+vec2(0,stepUV.y)).r);
    vec3 normal=normalize(vec3(grad*encoding*6.,d+.04));
    float light=clamp(dot(normal,vec3(-.68,.62,.4))+.12,.0,1.);
    vec3 cold=mode<1.5?mix(vec3(.09,.46,.98),vec3(.98,.29,.083),avg.x):
      mode<2.5?vec3(.35,.74,1.):mode<3.5?vec3(1.,.36,.054):vec3(.14,.54,1.);
    vec3 glow=mix(cold,vec3(1.,.21,.012),heat);
    glow=mix(glow,vec3(1.,.6,.2),smoothstep(.6,.96,avg.y));
    float flux=.19+depth*.43+light*.56+heat*.61;
    if(mode>2.5)flux+=.2;
    vec3 col=glow*flux;
    col+=vec3(.65,.78,1.)*pow(depth,2.)*(.09+.45*heat+.3*light);
    if(film){
      col*=1.+grain*.85;
      col+=glow*pow(max(.0,grain),3.);
      col+=vec3(.9,.66,.21)*heat*depth*.34;
    }
    gl_FragColor=vec4(col,1.-exp(-d*(5.+grain*3.+heat*3.)));
    return;
  }
  vec3 layer=value.rgb;
  layer*=encoding;
  float gas=layer.r, sand=layer.g;
  float a=1.-exp(-4.1*gas-5.*sand);
  vec3 base=mix(vec3(.18,.15,.42),vec3(.12,.67,.93),smoothstep(.0,.26,gas));
  base=mix(base,vec3(.85,.98,1.),smoothstep(.21,1.7,gas));
  float filament=(gas-.95*layer.b)/(1.+gas);
  if(film)base+=vec3(.64,.7,.82)*clamp(filament*3.,-.32,.5);
  vec3 gold=mix(vec3(.88,.32,.09),vec3(1.,.91,.67),sand/(sand+.3));
  vec3 col=mix(base,gold,sand/(sand+.08+.17*gas));
  if(core.z>0.){
    float d=length(vUv*viewport-core.xy)/core.z;
    a*=smoothstep(.88,2.4,d);
    if(film)col=mix(col,vec3(1.,.52,.19),.83*exp(-d*.17));
  }
  gl_FragColor=vec4(col,a*(film?.92:.67));
}`

function turbulence(rand: () => number) {
  const size = 256,
    data = new Uint8Array(size * size * 4)
  const smooth = (t: number) => t * t * (3 - 2 * t)
  for (let k = 0; k < 2; k++) {
    const field = new Float32Array(size * size)
    for (let n = 4; n <= size; n *= 2) {
      const knots = Float32Array.from({ length: n * n }, rand)
      const at = (x: number, y: number) => knots[(x % n) + (y % n) * n]
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const u = (x * n) / size,
            v = (y * n) / size,
            i = Math.floor(u),
            j = Math.floor(v)
          const a = smooth(u - i),
            b = smooth(v - j)
          const row = (t: number) => at(i, t) * (1 - a) + at(i + 1, t) * a
          field[y * size + x] += ((1 - b) * row(j) + b * row(j + 1) - 0.5) * Math.pow(4 / n, 0.51)
        }
    }
    field.forEach((v, i) => (data[i * 4 + k] = Math.max(0, Math.min(255, 127 + v * 148))))
  }
  const tex = new THREE.DataTexture(data, size, size)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

export function nebulaRenderer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  rand: () => number,
) {
  const noise = turbulence(rand)
  const hdr = renderer.extensions.has('EXT_color_buffer_float')
  const encoding = hdr ? 1 : 2
  const target = new THREE.WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
  })
  const plane = new THREE.PlaneGeometry(2, 2)
  const geo = new THREE.InstancedBufferGeometry()
  geo.index = plane.index
  geo.setAttribute('position', plane.attributes.position)
  const center = new THREE.InstancedBufferAttribute(new Float32Array(512 * 3), 3)
  const flow = new THREE.InstancedBufferAttribute(new Float32Array(512 * 4), 4)
  const energy = new THREE.InstancedBufferAttribute(new Float32Array(512), 1)
  geo.setAttribute('energy', energy)
  geo.setAttribute('center', center)
  geo.setAttribute('flow', flow)
  const uniforms = {
    mode: { value: 0 },
    noiseMap: { value: noise },
    radius: { value: 1 },
    film: { value: true },
    gain: { value: 0 },
    grains: { value: 1 },
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: fragment,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    premultipliedAlpha: true,
    blending: THREE.AdditiveBlending,
  })
  const splats = new THREE.Mesh(geo, material)
  splats.frustumCulled = false
  const field = new THREE.Scene()
  field.add(splats)
  const composite = new THREE.ShaderMaterial({
    uniforms: {
      core: { value: new THREE.Vector3() },
      viewport: { value: new THREE.Vector2() },
      density: { value: target.texture },
      mode: uniforms.mode,
      film: uniforms.film,
      encoding: { value: encoding },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: tone,
    transparent: true,
  })
  const sheet = new THREE.Mesh(plane, composite)
  sheet.frustumCulled = false
  sheet.renderOrder = -5
  scene.add(sheet)
  return {
    update(
      view: CloudView | undefined,
      width: number,
      height: number,
      rotate: (v: Vec) => Vec,
      quality: boolean,
    ) {
      sheet.visible = !!view
      if (!view) return
      const { cloud, project, scale, film, hydro } = view
      const { gas, h, speed } = hydro
        ? { gas: hydro.first, h: hydro.h, speed: scaleSpeed(hydro) }
        : remaining(cloud)
      uniforms.mode.value = hydro
        ? hydro.first
          ? 1
          : hydro.mode === '潮汐解体'
            ? 2
            : hydro.gap / hydro.radius < 10
              ? 3
              : 4
        : 0
      const core = view.core
      composite.uniforms.viewport.value.set(width, height)
      composite.uniforms.core.value.set(core?.x ?? 0, height - (core?.y ?? 0), core?.r ?? 0)
      const res = quality ? 1 : 0.5
      target.setSize(Math.ceil(width * res), Math.ceil(height * res))
      const particles = (cloud ?? hydro).particles
      geo.instanceCount = particles.length
      if (hydro) {
        hydro.particles.forEach((s, i) =>
          energy.setX(i, 1 - Math.exp(-s.heat / (speed ** 2 * (hydro.first ? 0.65 : 0.2)))),
        )
        energy.needsUpdate = true
      }
      particles.forEach(({ p, v, tag }, i) => {
        const [x, y, z] = project(p),
          [vx, vy] = rotate(v)
        center.setXYZ(i, x - width / 2, height / 2 - y, Math.min(145000, Math.max(-145000, z)))
        flow.setXYZW(
          i,
          vx / (speed * (hydro ? (hydro.first ? 4 : 10) : 1)),
          vy / (speed * (hydro ? (hydro.first ? 4 : 10) : 1)),
          (i < gas ? 0 : 1) + (view.members?.has(i) ? 2 : 0),
          (tag ?? i) + 1,
        )
      })
      center.needsUpdate = flow.needsUpdate = true
      uniforms.radius.value = Math.max(hydro ? 3.5 : 3, (hydro ? 1.85 : 1.65) * h * scale)
      uniforms.gain.value =
        (hydro
          ? 0.074 * Math.cbrt(128 / hydro.count)
          : 0.026 * Math.cbrt(192 / parameters(cloud.recipe).gas)) / encoding
      uniforms.film.value = film
      uniforms.grains.value = cloud ? Math.sqrt(cloud.recipe.dust / 10) * 2.9 : 0
      renderer.setRenderTarget(target)
      renderer.render(field, camera)
      renderer.setRenderTarget(null)
    },
    dispose() {
      geo.dispose()
      material.dispose()
      plane.dispose()
      composite.dispose()
      target.dispose()
      noise.dispose()
    },
  }
}
