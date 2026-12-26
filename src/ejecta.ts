import { stats } from './performance'
import * as THREE from 'three'
import { cross, dot, type Vec } from './vectors'
import type { Burst } from './impactMotion'
import type { Disc } from './sky'

// One draw per collision. Positions are evaluated analytically from the
// simulation clock. Particle IDs pick the same paths at both quality levels.
const vertex = `
attribute vec4 sampleA, sampleB;
uniform float age, power, radius, inclination, seed, density;
uniform mat3 basis;
uniform bool enhanced, fluid;
uniform float outward;
uniform vec4 pieces[12];
varying vec2 local;
varying vec4 state;
varying vec3 detail;

float hash(float x){return fract(sin(x*13.149+seed)*4321.85);}
void main(){
  vec4 a=sampleA, b=sampleB;
  float i=float(gl_InstanceID);
  bool trail=mod(i,5.)<.5;
  bool cloud=mod(i,23.)<.5;
  bool rock=mod(i,31.)<.5&&!cloud;
  // Coherent fans of fragments within the expanding ejecta curtain.
  float jet=floor(a.x*26.);
  float jitter=hash(jet+30.);
  float angle=6.283185*(jet+.85*jitter)/26.+seed;
  float scatter=b.y<.4?.90:.065+.095*hash(jet+22.);
  angle+=scatter*(a.y+a.z-1.);
  float normalSpeed=(hash(jet+55.)-.5)*.9+(b.w-.5)*scatter*2.;
  vec3 dir=normalize(vec3(cos(angle),sin(angle),normalSpeed));
  float delay=.17*b.x*b.x+.045*jitter;
  float t=max(0.,age-delay);
  float drag=1.-.26*t;
  float reach=(.72+.83*jitter)*(2.9+6.5*pow(b.z,2.5));
  if(cloud)reach*=.67;
  // A narrow, corrugated leading edge of glowing spray in the impact plane.
  // Its projected direction follows the camera, including edge-on collisions.
  bool edge=enhanced&&mod(i,7.)<.5;
  if(edge){
    angle=6.283185*a.x;
    float warp=sin(angle*7.+seed)+.54*sin(angle*15.+seed)+.21*sin(angle*39.+seed);
    dir=vec3(cos(angle),sin(angle),.083*warp+.18*(b.w-.5));
    reach=(6.7+.52*warp+.28*a.w)*(1.-.16*pow(b.z,4.));
    t=age;
    trail=false;
    cloud=false;
    rock=false;
  }
  if(fluid)reach*=.91;
  // Tilt the sheet along the sliding tangent on an oblique hit.
  vec3 shift=dir*reach+vec3(inclination*(1.5+2.7*b.y),0.,0.);
  // A stellar surface throws a fan of incandescent material back out
  // along its local normal. It bends and cools as the eruption subsides.
  if(outward!=0.&&!edge){
    shift.xy*=.94;
    shift.z=outward*(abs(shift.z)*.55+(.42+1.8*jitter)*pow(a.y,1.8)*4.9);
    shift.z*=1.-.78*t;
    trail=false;
    rock=false;
  }
  vec3 p=basis*(shift*drag*t*sqrt(power));
  float heat=(1.-smoothstep(.09,.91,age))*(.61+.56*b.x);
  float fade=smoothstep(0.,.042,t)*(1.-smoothstep(.44+.22*b.w,1.,age));
  float sz=(.008+.036*pow(a.w,5.))*radius;
  if(fluid){
    // The density pass already draws the main mass of SPH ejecta.
    fade*=cloud?.032:(rock?.17:.45);
    sz*=.76;
    trail=false;
    heat*=1.04;
  }
  if(edge){
    fade=smoothstep(.01,.09,t)*(1.-smoothstep(.19,.65,t))*(.12+.43*b.x)*(fluid?.67:1.);
    heat=1.17-.87*t;
  }
  if(trail){
    vec4 body=pieces[int(mod(i,12.))];
    float tail=.1+.8*a.y;
    p=body.xyz*(1.-tail*.8)+basis*(dir*tail*(.16+.52*b.x)+.17*dir);
    heat*=1.2-.42*tail;
    fade*=smoothstep(.32,1.35,length(body.xyz))*smoothstep(.02,.16,body.w);
    sz*=1.18;
  }
  if(fade<=.0001){gl_Position=vec4(2.,2.,2.,1.);return;}
  vec2 axis=normalize(p.xy+vec2(.00001));
  vec2 dims=vec2(1.);
  float mode=0.;
  if(cloud){
    mode=1.;
    float spin=6.283*a.z+age*(b.y-.5)*1.8;
    axis=vec2(cos(spin),sin(spin));
    float plume=radius*(.045+(.36+.68*a.w)*sqrt(t))*(trail?.54:1.);
    dims=vec2(plume,plume*(.64+.4*b.x));
    fade*=(.34+.61*a.x)*density;
  }else if(rock){
    mode=2.;
    float spin=7.*a.y+age*12.*(b.x-.5);
    axis=vec2(cos(spin),sin(spin));
    dims=max(1.,sz*2.8)*vec2(1.,.38+.48*b.x);
  }else{
    float lengthPx=min(19.,radius*(.005+.017*reach)*(1.-age)*min(1.,length(p.xy))*(trail?.32:1.));
    if(enhanced)lengthPx*=(fluid?.63:1.)+1.05*pow(b.z,3.);
    dims=vec2(lengthPx,0.)+max(.85,sz*(enhanced?1.55:1.95));
    if(edge){
      vec2 along=(basis*vec3(-sin(angle),cos(angle),0.)).xy;
      axis=normalize(along+vec2(.00001));
      dims=vec2(max(1.,radius*.17*length(p)*length(along)),max(.8,sz*1.4));
    }
    fade*=(.28+.68*b.x)*density;
  }
  local=position.xy;
  vec2 offset=mat2(axis,vec2(-axis.y,axis.x))*(local*dims);
  state=vec4(mode,heat,fade*min(1.,power),a.w);
  detail=vec3(a.xy*36.,age);
  gl_Position=projectionMatrix*(modelViewMatrix*vec4(radius*p,1.)+vec4(offset,0.,0.));
}`

const fragment = `
uniform sampler2D noiseAtlas;
varying vec2 local;
varying vec4 state;
varying vec3 detail;
float noise(vec2 x){return texture2D(noiseAtlas,x/128.).r;}
float vapor(vec2 uv){
  mat2 m=mat2(1.71,1.18,-1.18,1.71);
  float h=.50*noise(uv);
  uv=m*uv;
  h+=.27*noise(uv+detail.z);
  uv=m*uv;
  h+=.14*noise(uv-detail.z);
  return h+.09*noise(m*uv);
}
vec3 ember(float t){
  vec3 a=mix(vec3(.20,.027,.012),vec3(1.,.24,.025),smoothstep(.06,.54,t));
  a=mix(a,vec3(1.4,.79,.21),smoothstep(.47,.87,t));
  return mix(a,vec3(1.7,1.49,1.05),smoothstep(.88,1.24,t));
}
void main(){
  float d=dot(local,local);
  if(d>=1.)discard;
  float heat=state.y, fade=state.z;
  if(state.x<.5){
    float core=exp(-d*11.);
    float halo=.17*exp(-d*3.8);
    gl_FragColor=vec4(ember(heat)*(core+halo)*fade,core*fade*.48);
  }else if(state.x<1.5){
    vec2 uv=local*3.6+detail.xy;
    float field=vapor(uv+1.2*noise(uv+detail.z*.75));
    float column=smoothstep(.19,.76,field-.38*d)*(1.-smoothstep(.35,1.,d));
    float temp=heat*(.42+.74*field);
    vec3 color=mix(vec3(.24,.158,.135),ember(temp),smoothstep(.13,.85,temp));
    float opacity=column*fade;
    gl_FragColor=vec4(color*opacity,opacity*(1.-.42*smoothstep(.3,.95,temp)));
  }else{
    float h=noise(detail.xy+local*2.8);
    float edge=1.-smoothstep(.48,.82,d+.47*(h-.5));
    float rim=smoothstep(.09,.85,h*.72+d*.55);
    vec3 col=mix(vec3(.05,.026,.017),ember(heat*.91),rim);
    gl_FragColor=vec4(col*fade*edge,edge*fade);
  }
}`

function geometry(count: number, rand: () => number) {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  )
  g.setIndex([0, 1, 2, 0, 2, 3])
  for (const name of ['sampleA', 'sampleB']) {
    const values = new Float32Array(count * 4)
    for (let j = 0; j < values.length; j++) values[j] = rand()
    g.setAttribute(name, new THREE.InstancedBufferAttribute(values, 4))
  }
  g.instanceCount = count
  return g
}

export type Plume = Burst & {
  x: number
  y: number
  z: number
  pixels: number
  enhanced: boolean
  fluid: boolean
}
export function ejectaRenderer(scene: THREE.Scene, rand: () => number) {
  const shared = geometry(9600, rand)
  const atlas = new THREE.DataTexture(
    Uint8Array.from({ length: 128 * 128 }, () => rand() * 256),
    128,
    128,
    THREE.RedFormat,
  )
  atlas.wrapS = atlas.wrapT = THREE.RepeatWrapping
  atlas.minFilter = atlas.magFilter = THREE.LinearFilter
  atlas.needsUpdate = true
  const pool: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>[] = []
  function create() {
    const mat = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        enhanced: { value: false },
        outward: { value: 0 },
        fluid: { value: false },
        age: { value: 0 },
        power: { value: 0 },
        radius: { value: 0 },
        seed: { value: 0 },
        inclination: { value: 0 },
        density: { value: 1 },
        basis: { value: new THREE.Matrix3() },
        noiseAtlas: { value: atlas },
        pieces: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 0, 0)) },
      },
    })
    const mesh = new THREE.Mesh(shared, mat)
    mesh.frustumCulled = false
    scene.add(mesh)
    pool.push(mesh)
    return mesh
  }
  return {
    update(
      bursts: Plume[],
      discs: Disc[],
      width: number,
      height: number,
      rotate: (v: Vec) => Vec,
      quality: boolean,
    ) {
      const count = bursts.length
      const budget = bursts[0]?.fluid ? (quality ? 5120 : 1920) : quality ? 9600 : 2880
      shared.instanceCount = Math.floor(budget / Math.max(1, count))
      stats.visual += count * shared.instanceCount
      for (const obj of pool) obj.visible = false
      bursts.forEach((burst, i) => {
        const obj = pool[i] ?? create()
        obj.visible = true
        const { x, y, z, normal, tangent, pixels } = burst
        obj.position.set(x - width / 2, height / 2 - y, z)
        const u = obj.material.uniforms
        const face = burst.contact?.face
        u.outward.value =
          burst.enhanced && burst.stellar && face ? Math.sign(dot(face, burst.normal)) : 0
        u.enhanced.value = burst.enhanced
        u.fluid.value = burst.fluid
        u.age.value = burst.phase
        u.radius.value = pixels
        u.seed.value = burst.seed * 0.78
        u.power.value = burst.strength
        u.inclination.value = burst.obliquity
        u.density.value = quality ? 1 : 1.35
        u.basis.value.fromArray([
          ...rotate(tangent),
          ...rotate(cross(normal, tangent)),
          ...rotate(normal),
        ])
        const pieces: THREE.Vector4[] = u.pieces.value
        pieces.forEach((point, j) => {
          const id = burst.fragments[j]
          const disc = id && discs.find((o) => o.b.id === id)
          if (!disc) point.set(0, 0, 0, 0)
          else point.set(disc.x - x, y - disc.y, disc.z - z, disc.r).multiplyScalar(1 / pixels)
        })
      })
    },
    dispose() {
      for (const obj of pool) {
        obj.material.dispose()
        scene.remove(obj)
      }
      shared.dispose()
      atlas.dispose()
    },
  }
}
