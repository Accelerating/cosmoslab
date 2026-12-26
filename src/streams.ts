import * as THREE from 'three'
import type { Disc } from './sky'
import { diskLight, overflow } from './accretion'
import { cross, norm, sub, unit, type Vec } from './vectors'

export type Pull = {
  host: Disc
  axis: Vec
  amount: number
  front: number
  power: number
  phase: number
}
const ramp = (x: number) => THREE.MathUtils.smoothstep(x, 0, 1)
export function markFlows(discs: Disc[], time: number, rotate: (a: Vec) => Vec, marks: boolean) {
  const holes = discs.filter((d) => d.b.kind === '黑洞')
  if (!holes.length) return
  const masses = holes.map((d) => d.b)
  for (const d of discs) {
    const flow = overflow(d.b, masses)
    if (!flow || flow.fill <= 0.63) continue
    const { host: b, fill, dyn } = flow
    const host = holes.find((o) => o.b === b)!
    const distance = Math.hypot(d.x - host.x, d.y - host.y, d.z - host.z)
    const amount = ramp((fill - 0.63) / 0.82)
    const retained = d.b.m / (d.b.m + (d.b.shed ?? 0))
    const front = ramp(Math.sqrt(Math.max(0, fill - 1) * 2.4))
    const power = front * ramp(Math.sqrt(Math.max(0, retained - 0.0001) * 160))
    // Reduce enlarged markers as the physical source loses mass.
    if (marks) {
      const fraction = Math.cbrt(retained)
      const max = distance * 0.245 * fraction
      d.r += ramp((fill - 0.63) / 0.36) * (Math.min(d.r, max) - d.r)
    }
    d.pull = { host, axis: rotate(unit(sub(b.p, d.b.p))), amount, front, power, phase: time / dyn }
  }
}

const common = `
varying vec2 coord;
uniform float clock, power;
uniform bool enhanced;
uniform sampler2D grain;
float noise(vec2 p){return texture2D(grain,p/128.).r;}
float field(vec2 p){
  float f=.54*noise(p);
  mat2 turn=mat2(1.78,1.04,-1.04,1.78);
  p=turn*p;
  f+=.26*noise(p);
  p=turn*p;
  return f+.13*noise(p)+.07*noise(turn*p);
}
`
// Wind around the orbital normal, then descend onto the inner disk. The
// transverse offsets face the camera, keeping the gas visible edge-on.
const ribbon = `
varying vec2 coord;
uniform vec3 radial, sideways;
uniform float source, rim, power, bend;
vec3 path(float t){
  float a=bend*(.31*t*t*t+1.38*t*t*t*t*t);
  float d=mix(length(radial)-source*.90,rim,pow(t,1.1));
  return (normalize(radial)*cos(a)+sideways*sin(a))*d;
}
void main(){
  coord=uv;
  float t=uv.x, s=uv.y*2.-1.;
  vec3 p=path(t);
  vec2 dir=-radial.xy;
  vec2 across=normalize(vec2(-dir.y,dir.x)+vec2(.000001));
  float pinch=.18+.43*exp(-6.*t)+.14*t;
  float width=(source*pinch+length(radial)*.023+1.)*(.35+.65*power);
  p.xy+=across*width*s*2.2;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`
const plasma =
  common +
  `
uniform vec3 tint;
uniform float front;
void main(){
  float t=coord.x,s=2.*coord.y-1.;
  float x=1.45*t-.45*t*t;
  float travel=x*12.-clock*7.5;
  float eddy=field(vec2(travel*.48,2.6*s+.19*clock))-.5;
  float y=s+.21*eddy+.052*sin(travel*1.9+eddy*4.);
  float v=field(vec2(travel*1.7,11.*y+2.*eddy));
  float thread=noise(vec2(travel*2.3+v,43.*y+eddy*5.+v*2.));
  float hot=field(vec2(travel*4.5,17.*y+3.*v));
  float width=.12+.19*v;
  float core=exp(-pow(abs(y)/width,2.));
  float filaments=pow(thread,3.)*smoothstep(.25,.74,v)*exp(-y*y*6.);
  float spray=smoothstep(.69,.85,hot)*smoothstep(.36,.64,v);
  float body=core*(.11+.59*v+.34*thread+.34*hot)+filaments*.87;
  float wing=(y+.06*sin(travel+3.*s))*(1.+.32*sin(t*6.+2.));
  float tendril=abs(abs(wing)-.39+.21*eddy+.1*sin(1.2*travel+4.*s));
  body+=exp(-27.*tendril)*(.12+.47*thread)*smoothstep(.22,.51,v);
  float outer=exp(-4.5*s*s)*(.105+.58*pow(v,3.)+1.12*spray);
  float fade=smoothstep(0.,.16,t)*(1.-smoothstep(.72,1.,t))*(1.-smoothstep(.65,1.,abs(s)));
  fade*=1.-smoothstep(.04+.97*sqrt(front),.23+1.05*sqrt(front),t);
  vec3 col=mix(tint,vec3(1.,.31,.045),smoothstep(.25,.85,t));
  vec3 light=mix(col,vec3(1.,.94,.83),smoothstep(.54,1.24,body+.3*t));
  if(enhanced){
    // Heated, accelerating threads in the neck and a wider, dimmer envelope.
    float knot=pow(noise(vec2(1.8*travel,36.*y+3.*eddy)),5.)*exp(-9.*y*y);
    light+=vec3(.47,.38,.27)*smoothstep(.11,.52,t);
    outer+=.16*exp(-3.6*s*s)+knot*1.38;
  }
  gl_FragColor=vec4((light*body+col*outer)*fade*sqrt(power),body*fade*power*.45);
}`
const disk = `
varying vec2 coord;
void main(){
  coord=2.*uv-1.;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
const swirl =
  common +
  `
uniform float inner;
void main(){
  float r=length(coord);
  if(r>1.||r<inner*.91)discard;
  float t=(r-inner)/(1.-inner);
  float a=atan(coord.y,coord.x);
  float speed=clock*5.;
  float angle=a-speed-9.*log(r);
  vec2 arc=vec2(cos(angle),sin(angle));
  float wisps=field(arc*2.+r*14.+.37*clock);
  float y=t+.03*wisps+.015*sin(angle*3.+wisps*2.);
  float dust=field(vec2(y*37.,2.4*arc.y+wisps*2.+clock*.63));
  float fine=noise(vec2(y*143.,arc.x*2.+dust*1.5+clock));
  float edge=smoothstep(-.05,.01,t)*(1.-smoothstep(.49,1.,t));
  float streak=pow(.5+.5*cos(angle+wisps*2.),4.);
  float heat=(.62*dust+.38*fine)*(.75+.56*streak+.34*wisps);
  vec3 col=mix(vec3(1.,.24,.043),vec3(1.,.72,.34),exp(-3.*max(t,0.)));
  col+=vec3(.6,.8,1.)*exp(-13.*abs(t-.085));
  col*=edge*(.24+.8*heat+heat*heat)*exp(-1.55*t);
  if(enhanced){
    // Differential winding gives arcs at different radii distinct speeds.
    float orbit=a-speed/(.43+1.24*r);
    vec2 spin=vec2(cos(orbit),sin(orbit));
    float band=field(spin*1.37+r*18.);
    float track=t+.034*(band-.5)+.019*sin(3.*angle);
    float curl=noise(vec2(track*91.,spin.x*2.+spin.y+band*.83));
    float hot=pow(curl,4.)*smoothstep(.24,.72,band);
    float contrast=.68+.77*pow(.5+.5*cos(a+.5),2.);
    col*=contrast;
    col+=vec3(1.,.47,.14)*edge*(.12+1.83*hot)*contrast;
    col+=vec3(1.,.81,.53)*exp(-29.*abs(t-.17))*edge*(.25+band);
  }
  gl_FragColor=vec4(col*power,col.r*power*.38);
}`
const planeNormal = new THREE.Vector3(0, 0, 1)
type Sheet = THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
export function streams(scene: THREE.Scene, random: () => number) {
  const map = new THREE.DataTexture(
    Uint8Array.from({ length: 128 * 128 }, () => random() * 256),
    128,
    128,
    THREE.RedFormat,
  )
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.minFilter = map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  const strip = new THREE.PlaneGeometry(1, 1, 128, 1),
    fast = new THREE.PlaneGeometry(1, 1, 36, 1),
    plane = new THREE.PlaneGeometry(2, 2)
  const objects = new Map<string, Sheet>()
  function place(d: Disc, w: number, h: number, isDisk: boolean) {
    const key = d.b.id
    let obj = objects.get(key)
    if (!obj) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: isDisk ? disk : ribbon,
        fragmentShader: isDisk ? swirl : plasma,
        uniforms: {
          enhanced: { value: false },
          grain: { value: map },
          clock: { value: 0 },
          power: { value: 0 },
          front: { value: 0 },
          inner: { value: 0 },
          tint: { value: new THREE.Color() },
          radial: { value: new THREE.Vector3() },
          sideways: { value: new THREE.Vector3() },
          bend: { value: 1 },
          source: { value: 0 },
          rim: { value: 0 },
        },
      })
      mat.forceSinglePass = true
      obj = new THREE.Mesh(isDisk ? plane : strip, mat)
      obj.frustumCulled = false
      objects.set(key, obj)
      scene.add(obj)
    }
    obj.visible = true
    const host = d.pull?.host ?? d
    obj.position.set(host.x - w / 2, h / 2 - host.y, THREE.MathUtils.clamp(host.z, -140000, 140000))
    return obj
  }
  function clear(all = false) {
    for (const [key, o] of objects)
      if (all || !o.visible) {
        scene.remove(o)
        o.material.dispose()
        objects.delete(key)
      }
  }
  return {
    update(
      discs: Disc[],
      w: number,
      h: number,
      t: number,
      rotate: (a: Vec) => Vec,
      scale: number,
      quality: boolean,
      enhanced: boolean,
    ) {
      for (const o of objects.values()) o.visible = false
      for (const d of discs) {
        const state = d.b.disk
        if (state && d.b.kind === '黑洞' && diskLight(state, t) > 0.003) {
          const o = place(d, w, h, true),
            u = o.material.uniforms
          u.enhanced.value = enhanced
          const outer = Math.max(d.r * 4.25, state.radius * scale)
          o.quaternion.setFromUnitVectors(planeNormal, new THREE.Vector3(...rotate(state.normal)))
          o.scale.setScalar(outer)
          u.inner.value = Math.max(0.045, (1.18 * d.r) / outer)
          u.clock.value = ((3 * t) / state.lifetime) % 10000
          u.power.value = diskLight(state, t)
        }
        if (!d.pull?.power) continue
        const { host, power, phase } = d.pull
        const o = place(d, w, h, false),
          u = o.material.uniforms
        u.enhanced.value = enhanced
        o.geometry = quality ? strip : fast
        const r = sub(d.b.p, host.b.p),
          v = sub(d.b.v, host.b.v)
        const tangent = unit(cross(cross(r, v), r))
        u.radial.value.set(d.x - host.x, host.y - d.y, d.z - host.z)
        u.sideways.value.set(...rotate(tangent))
        u.bend.value = norm(tangent)
        u.source.value = d.r
        u.rim.value = Math.max(1.14 * host.r, 0.012 * u.radial.value.length())
        u.clock.value = phase % 10000
        u.front.value = d.pull.front
        u.power.value = power
        u.tint.value.set(d.b.color).convertLinearToSRGB()
      }
      clear()
    },
    dispose() {
      clear(true)
      strip.dispose()
      fast.dispose()
      plane.dispose()
      map.dispose()
    },
  }
}
