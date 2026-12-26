import { smallBodies } from './smallBodies'
import { stats } from './performance'
import { trackAt } from './lifecycle'
import { novaRenderer } from './nova'
import { nebulaRenderer, type CloudView } from './nebula'
import { streams, type Pull } from './streams'
import { scarRadiance } from './impactMotion'
import { ejectaRenderer, type Plume } from './ejecta'
import { belts } from './weather'
import { appearance } from './climate'
import * as THREE from 'three'
import { norm, sub, unit, type Vec, type Body } from './physics'
import { planets } from './scenes'

const maps = [
  'sun',
  'mercury',
  'venus_atmosphere',
  'earth_daymap',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
]
export function textureName(b: Body) {
  if (b.kind === '恒星') return 'sun'
  if (b.kind === '行星') return (b.seed > 0 && maps[b.seed]) || 'earth_daymap'
  return 'moon'
}
export function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
}
export function paintSky(c: CanvasRenderingContext2D, w: number, h: number) {
  const rand = random(433)
  c.clearRect(0, 0, w, h)
  for (let i = 0; i < (w * h) / 235; i++) {
    const x = rand() * w,
      y = rand() * h,
      r = 0.25 + rand() ** 6 * 0.94
    const color = ['#c7daff', '#eaf2ff', '#8eafff', '#ffdbb5'][i % 4]
    c.globalAlpha = 0.19 + rand() * 0.7
    c.fillStyle = color
    c.beginPath()
    c.arc(x, y, r, 0, 7)
    c.fill()
    if (i % 84 === 0) {
      const g = c.createRadialGradient(x, y, 0, x, y, 8)
      g.addColorStop(0, color)
      g.addColorStop(0.2, color + '55')
      g.addColorStop(1, color + '00')
      c.fillStyle = g
      c.fillRect(x - 8, y - 8, 16, 16)
      c.fillStyle = color + '90'
      c.fillRect(x - 4, y, 8, 0.55)
      c.fillRect(x, y - 4, 0.55, 8)
    }
  }
  c.globalAlpha = 1
}
export function halo(
  ctx: CanvasRenderingContext2D,
  b: Body,
  x: number,
  y: number,
  r: number,
  film: boolean,
) {
  const black = b.kind === '黑洞'
  const reach = black ? 2 : film ? 4.2 : 1.6
  const grad = ctx.createRadialGradient(x, y, 0.92 * r, x, y, reach * r)
  const base = black ? '#ff8641' : b.color
  grad.addColorStop(0, '#fff7cf')
  grad.addColorStop(0.024, base + 'e6')
  grad.addColorStop(0.086, base + '70')
  grad.addColorStop(0.25, base + '2a')
  grad.addColorStop(0.55, base + '0c')
  grad.addColorStop(1, base + '00')
  ctx.fillStyle = grad
  ctx.fillRect(x - r * reach, y - r * reach, 2 * r * reach, 2 * r * reach)
  if (!film || black) return
  const rand = random(110)
  ctx.save()
  ctx.translate(x, y)
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 490; i++) {
    const a = rand() * Math.PI * 2
    const length = r * (1.08 + rand() ** 3 * 0.8)
    ctx.rotate(a)
    ctx.fillStyle = base + '0b'
    ctx.beginPath()
    ctx.moveTo(0.92 * r, -1.5)
    ctx.lineTo(length, 0)
    ctx.lineTo(0.92 * r, 1.5)
    ctx.fill()
    ctx.rotate(-a)
  }
  ctx.restore()
}

const vertex = `
 uniform vec3 stretchAxis;
 uniform float stretch, jagged, impactHeat;
 uniform vec3 pullAxis;
 uniform float pull;
 varying float neck;
 varying vec3 globe;
 varying vec2 vUv;
 varying vec3 vNormal;
 void main(){
  vUv=uv; globe=position;
  vNormal=normalize(normalMatrix*normal);
  vec3 p=mat3(modelViewMatrix)*position;
  neck=0.;
  if(pull>.0){
    float x=dot(pullAxis,vNormal);
    float tip=max(0.,x);
    float flank=1.-pull*(.175+.14*tip*tip);
    float bulge=pull*(.23*x+.23*tip*tip+.63*pow(tip,8.));
    vec3 lateral=p-pullAxis*dot(p,pullAxis);
    p=lateral*flank+pullAxis*(dot(p,pullAxis)+bulge*length(p));
    vec3 side=vNormal-x*pullAxis;
    float slope=1.+pull*(.23+.46*tip+5.04*pow(tip,7.));
    vNormal=normalize(side/flank+pullAxis*(x+.28*tip*pull*dot(side,side)/flank)/slope);
    neck=pull*smoothstep(.28,1.,x);
  }
  if(jagged>0.){
    float rough=sin(7.*position.x+jagged)*sin(5.*position.y+1.)*cos(6.*position.z);
    vec3 splitAxis=normalize(vec3(sin(jagged*2.),cos(jagged),sin(jagged*.43)));
    vec3 fracture=normalize(mat3(modelViewMatrix)*splitAxis);
    float stretchRock=.14+.31*abs(cos(jagged*.7));
    p=p*(1.-.35*stretchRock)+fracture*dot(fracture,p)*stretchRock;
    p*=.94+.14*rough+.10*cos(4.*position.z+jagged)+.04*sin(dot(position,splitAxis)*16.);
  }
  if(impactHeat>.001&&jagged<.01){
    float wave=sin(9.*position.x+3.*position.z)*cos(position.y*8.+impactHeat*2.);
    float ripple=sin(16.*position.z+3.*wave)*sin(12.*position.x-8.*position.y);
    float facing=dot(stretchAxis,vNormal);
    p*=1.+impactHeat*(.064*wave+.031*ripple)*(.77+.45*facing);
  }
  if(stretch!=1.){
    float side=inversesqrt(stretch);
    p=p*side+stretchAxis*dot(p,stretchAxis)*(stretch-side);
    vNormal=normalize(vNormal/side+stretchAxis*dot(vNormal,stretchAxis)*(1./stretch-1./side));
  }
  gl_Position=projectionMatrix*(modelViewMatrix*vec4(0.,0.,0.,1.)+vec4(p,0.));
 }`
const fragment = `
 varying vec3 globe;
 varying vec2 vUv;
 varying vec3 vNormal;
 uniform sampler2D surfaceMap, cloudsMap;
 uniform vec3 tint, lightsDir[8], craterAxis;
 uniform float craterSize, impactHeat,jagged,scar,cooling;
 varying float neck;
 uniform float flowTime, pull;
 uniform vec3 impactFace,hotSide;
 uniform float wave,irradiance;
 uniform bool sun, blackHole, earth, luminous, loaded, film;
 uniform int count;
 uniform float terrain,ice,ocean,clouds,air,iron,drift,thermal,gas;
 uniform bool detailed;
 uniform bool zonal;
 uniform float evolving;
 uniform vec4 layers[${belts}];
 uniform float mapMode, marker, wind;
 vec3 temperatureColor(float t){
   vec3 low=mix(vec3(.22,.16,.54),vec3(.12,.67,.91),smoothstep(225.,273.,t));
   vec3 mid=mix(low,vec3(1.,.84,.39),smoothstep(273.,300.,t));
   return mix(mid,vec3(.88,.13,.06),smoothstep(300.,350.,t));
 }
 float hash(vec3 p){
   p=fract(p*.1031);
   p+=dot(p,p.zyx+33.33);
   return fract((p.x+p.y)*p.z);
 }
 float noise3(vec3 p){
   vec3 i=floor(p), f=fract(p);
   f=f*f*(3.-2.*f);
   return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
              mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1)),f.x),f.y),f.z);
 }
 float relief(vec3 p){
   float total=0., a=.5;
   for(int i=0;i<7;i++){
    total+=a*noise3(p);
    p=mat3(.0,.8,.6,-.8,.36,-.48,-.6,-.48,.64)*p*2.07+vec3(11.,4.,9.);
    a*=.5;
   }
   return total;
 }
 void main(){
  vec3 n=normalize(vNormal);
  vec3 surface=loaded?texture2D(surfaceMap,vUv).rgb:vec3(0.8);
  float limb=1.0-max(0.,n.z);
  vec3 col=surface*tint;
  vec3 coord=normalize(globe);
  float oceanMask=0.;
  vec4 localState=vec4(thermal,clouds,ice,ocean);
  if(zonal){
    float pos=clamp((coord.y+1.)*${belts / 2}.-.5,0.,${belts - 1}.);
    int j=int(floor(pos));
    localState=mix(layers[j],layers[min(j+1,${belts - 1})],fract(pos));
  }
  float frozen=localState.z;
  float sea=localState.w;
  float cloudiness=localState.y;
  float melt=zonal?clamp((localState.x-1360.)/590.,0.,1.):0.;
  if(!sun&&!blackHole){
    float latitude=abs(coord.y);
    if(gas>.5){
      if(terrain>0.||earth){
        float stripe=.5+.5*sin(55.*coord.y+9.*noise3(coord*4.+terrain));
        col=mix(vec3(.25,.38,.55),vec3(.84,.79,.63),stripe*.55+.35*noise3(coord*18.));
      }
    }else{
      float h=0.;
      if(terrain>0.){
        vec3 point=coord*3.65+mod(vec3(terrain)*vec3(.73,.11,.417),127.);
        h=relief(point+noise3(point*1.5)*.52);
        float grain=noise3(point*50.);
        float seaLevel=.25+.51*sea;
        oceanMask=smoothstep(.0,.07,sea)*(1.-smoothstep(seaLevel-.008,seaLevel+.008,h));
        float elevation=max(0.,h-seaLevel);
        vec3 rock=mix(vec3(.80,.69,.48),vec3(.27,.30,.27),smoothstep(.0,.18,elevation));
        rock=mix(rock,vec3(.44,.24,.16),smoothstep(.38,.95,iron));
        rock*=.67+.38*grain+.31*noise3(point*14.);
        if(detailed)rock*=clamp(1.-dFdx(h)*11.+dFdy(h)*8.,.62,1.35);
        vec3 water=mix(vec3(.025,.155,.34),vec3(.15,.74,.77),exp(-max(0.,seaLevel-h)*23.));
        col=mix(rock,water,oceanMask);
      }else if(earth){
        float blue=smoothstep(-.04,.075,surface.b-max(surface.r,surface.g));
        oceanMask=mix(blue*smoothstep(.05,.65,sea),1.,smoothstep(.73,1.,sea));
        col=mix(mix(vec3(.51,.37,.26)*(.6+surface.r),col,smoothstep(.0,.65,sea)),vec3(.04,.24,.46),max(0.,oceanMask-blue));
        col=mix(col,col.brg*vec3(.78,.67,.42),smoothstep(.48,.99,iron)*.65);
      }else if(sea>0.){
        oceanMask=1.-smoothstep(sea-.05,sea+.05,surface.r);
        col=mix(col,vec3(.06,.31,.52),oceanMask);
      }
      float frost=smoothstep(1.-ice,1.12-ice,latitude*.58+.21*surface.r+.17*h+.12);
      vec3 snow=mix(vec3(.39,.63,.81),vec3(.99,.99,1.),clamp(surface.r*.65+h*.73+.15,0.,1.));
      if(zonal){
        float edge=smoothstep(.16,.77,frozen+.38*(h-.5)+.19*(surface.g-.5));
        col=mix(col,snow,max(edge,frozen*oceanMask));
      }else col=mix(col,snow,ice>0.?max(frost,ice*oceanMask):0.);
      if(cloudiness>0.){
        vec2 uv=vec2(fract(vUv.x+drift),vUv.y);
        if(zonal){
          uv.x=fract(uv.x+.018*sin(wind+coord.y*13.)+.026*sin(coord.y*8.));
          float high=texture2D(cloudsMap,uv).r;
          float low=texture2D(cloudsMap,vec2(fract(uv.x*2.-drift*1.5),uv.y)).r;
          float shadow=texture2D(cloudsMap,uv+vec2(.004,-.002)).r;
          col*=1.-.57*shadow*cloudiness;
          col=mix(col,vec3(.94,.97,1.),clamp((high*1.55+low*.48)*cloudiness,0.,.98));
        }else col=mix(col,vec3(.99),clamp(texture2D(cloudsMap,uv).r*1.12*clouds,0.,.96));
      }
    }
  }
  if(craterSize>0.){
    float d=length(normalize(globe)-craterAxis)/craterSize;
    d*=.90+.20*noise3(globe*29.);
    col=mix(col,vec3(.13,.08,.06)+col*.2,1.-smoothstep(.7,1.,d));
    col+=vec3(.55,.39,.19)*(1.-smoothstep(.02,.19,abs(d-.94)));
  }
  if(luminous){
    if(sun){
      float heat=surface.r*.54+surface.g*.54;
      col=tint*vec3(1.38,1.1,.76)*heat+vec3(.14,.13,.09)*pow(heat,3.);
      if(evolving>0.){
        float cells=relief(coord*5.+noise3(coord*8.)*.5);
        vec3 plasma=mix(tint*tint*.53,tint*1.38,smoothstep(.27,.71,cells*.65+heat*.48));
        col=plasma*(1.-.56*limb)+vec3(.46,.39,.37)*smoothstep(.72,.95,heat);
        col+=tint*.5*pow(limb,3.);
      }else col+=vec3(.52,.35,.12)*pow(limb,2.);
    } else if(gas>.5 && pull>0.){
      float bands=.5+.5*sin(37.*coord.y+4.*noise3(4.*coord+flowTime*.18));
      vec3 heated=col*(.50+.34*bands)+tint*.28;
      col=mix(col+tint*.42,heated,smoothstep(.0,.77,pull));
    } else col+=tint*.42;
  }else{
    float light=count==0?.73:.19;
    for(int i=0;i<8;i++){if(i>=count)break; light+=.98*pow(max(0.,dot(n,lightsDir[i])),.64);}
    col*=min(light,1.32);
    col+=pow(limb,2.8)*vec3(.34,.60,1.)*(.13+air*.91);
    if(!zonal&&thermal>750.)col+=vec3(1.,.23,.04)*smoothstep(750.,1900.,thermal)*surface.r;
    if(detailed&&oceanMask>0.&&count>0)col+=vec3(.4,.57,.64)*oceanMask*(1.-frozen)*pow(max(0.,dot(n,normalize(lightsDir[0]+vec3(0,0,1)))),55.);
  }
  if(zonal && localState.x>750.){
    vec3 p=coord*4.+mod(terrain,51.);
    float flow=noise3(p*1.3+vec3(.1*sin(wind),.14*cos(wind),.15*sin(wind)));
    float rock=relief(p*1.47+flow*.93);
    float eddies=detailed?relief(p*6.+flow*2.4+rock*2.4):flow;
    float vein=1.-smoothstep(.0,.016,abs(rock-.426));
    float cracks=1.-smoothstep(.0,.021,abs(eddies-.48));
    float pools=smoothstep(.69,.94,.81*rock+.19*eddies+melt*.31);
    float fire=clamp((pools*(.58+.55*eddies)+.62*vein+.38*cracks)*smoothstep(.0,.75,melt),0.,1.);
    vec3 lava=mix(vec3(.12,.018,.011),vec3(1.,.136,.013),smoothstep(0.,.52,fire));
    lava=mix(lava,vec3(1.18,.76,.245),smoothstep(.53,1.,fire));
    col=mix(col,lava*(.78+.32*eddies),smoothstep(.0,.25,melt));
    col+=vec3(.21,.021,.001)*smoothstep(750.,1650.,localState.x)*rock;
    col+=pow(limb,2.)*vec3(.74,.17,.015)*melt;
  }
  if(zonal && mapMode>.5){
    vec3 hue=mapMode<1.5?temperatureColor(localState.x):
      mix(mix(vec3(.035,.079,.17),vec3(.12,.49,.79),smoothstep(0.,.45,cloudiness)),vec3(.81,1.,1.),smoothstep(.45,.97,cloudiness));
    col=hue*(.64+.36*max(0.,n.z))+.12*col;
    float span=max(.0015,fwidth(coord.y));
    float trace=1.-smoothstep(.2*span,1.5*span,abs(coord.y-marker));
    col=mix(col,vec3(1.),trace*.96);
  }
  if(jagged>0.&&film){
    float basalt=noise3(coord*5.+jagged)*.58+noise3(coord*19.)*.42;
    float sunward=clamp(.36+.66*dot(n,normalize(vec3(.5,.6,.45))),.08,1.);
    col=mix(col,col*vec3(.92,.74,.62)*(.34+basalt)*sunward,1.-ice);
  }
  if(irradiance>.001){
    float facing=max(0.,dot(n,hotSide));
    float fringe=pow(limb,2.)*(.23+.77*facing);
    col+=vec3(1.,.39,.095)*irradiance*(.58*facing*facing+1.32*fringe);
    col+=vec3(1.,.79,.45)*irradiance*pow(facing,6.)*.52;
  }
  if(sun&&wave>=0.){
    // Follow the spherical surface outward from the physical impact normal.
    float sep=acos(clamp(dot(n,impactFace),-1.,1.));
    float cells=noise3(coord*18.+wave*1.8);
    float front=sep-3.7*pow(wave,.73)+.095*(cells-.5);
    float crest=exp(-abs(front)*21.);
    float wake=exp(-abs(front+.16)*6.);
    float core=exp(-sep*sep/(.042+.32*wave));
    float fade=smoothstep(0.,.034,wave)*(1.-smoothstep(.38,.97,wave))*min(1.,impactHeat*12.);
    col*=1.-fade*.31*wake;
    col+=vec3(1.,.67,.29)*(1.4*core+crest)*(.54+.91*cells)*fade;
    col+=vec3(.53,.77,1.)*fade*(core+crest)*.65;
  }else if(impactHeat>.001||scar>.001){
    vec3 location=coord*(jagged>0.?2.6:5.3)+jagged;
    float warp=noise3(location*1.8);
    float field=relief(location+warp*.68);
    float incident=clamp(.43+.68*dot(n,impactFace),.035,1.);
    incident=mix(incident,.76,scar);
    float h=impactHeat*incident;
    float cracks=1.-smoothstep(.003,.031,abs(field-.475));
    float fractures=1.-smoothstep(.001,.013,abs(warp-.57));
    float melt=smoothstep(.52,.77,field+.39*h);
    float line=max(cracks,fractures*.47);
    float scarMask=scar*smoothstep(.11,.5,scar+.42*dot(coord,craterAxis)+.21*field);
    float pools=smoothstep(.51,.8,field+.085*warp);
    float relic=scarMask*cooling*(.048+.79*line+.67*pools);
    float temp=max(relic,(.17+.85*melt+.66*line)*smoothstep(.018,.64,h));
    vec3 lava=mix(vec3(.52,.037,.004),vec3(1.08,.29,.013),smoothstep(.04,.68,temp));
    lava=mix(lava,vec3(1.3,1.,.52),smoothstep(.79,1.54,temp));
    vec3 crust=vec3(.085,.043,.032)*(.41+field)+col*.13;
    float halfLight=clamp(.5+.5*dot(n,normalize(vec3(.5,.6,.25))),.0,1.);
    vec3 crustColor=vec3(.29,.207,.165)*(.12+field*1.2)*(.46+halfLight*.56)+.055*col;
    col=mix(col,crustColor,scarMask);
    col=mix(col,crust,smoothstep(.01,.28,h));
    col+=lava*min(1.,temp*1.56);
    col+=vec3(1.,.29,.035)*pow(limb,2.3)*max(h*.68,scarMask*cooling*.42);
  }
  if(neck>.001){
    float streak=relief(coord*9.+vec3(0.,flowTime,0.)*.79);
    float bright=smoothstep(.31,.76,streak);
    col+=neck*(.23+.71*bright)*mix(tint,vec3(1.,.91,.76),neck);
  }
  if(blackHole)col=vec3(.004,.005,.012);
  gl_FragColor=vec4(col,1.);
 }`
function rings() {
  const group = new THREE.Group()
  for (const [inner, outer, opacity] of [
    [1.23, 1.5, 0.28],
    [1.5, 1.72, 0.85],
    [1.72, 1.84, 0.76],
    [1.84, 1.89, 0.92],
    [1.97, 2.13, 0.56],
    [2.14, 2.24, 0.45],
    [2.27, 2.3, 0.35],
  ]) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 120),
      new THREE.MeshBasicMaterial({
        color: 0xe4cba9,
        side: THREE.DoubleSide,
        transparent: true,
        opacity,
        depthWrite: false,
      }),
    )
    group.add(ring)
  }
  group.rotation.set(1.2, -0.31, 0.23, 'ZXY')
  return group
}
export type Disc = {
  marker?: number
  size?: number
  pull?: Pull
  nova?: { phase: number; size: number }
  map?: number
  band?: number
  spinOffset?: number
  wave?: number
  heat?: number
  face?: Vec
  stretch?: number
  label?: number
  target?: string
  b: Body
  x: number
  y: number
  z: number
  r: number
}
export function skyRenderer(canvas: HTMLCanvasElement, invalidate: () => void) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  const scene = new THREE.Scene(),
    camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400000)
  camera.position.z = 200000
  let nebula: ReturnType<typeof nebulaRenderer> | undefined
  const gasStreams = streams(scene, random(512))
  const ejecta = ejectaRenderer(scene, random(7083))
  const nova = novaRenderer(scene)
  const rocks = smallBodies(scene)
  const mediumSphere = new THREE.SphereGeometry(1, 32, 20)
  const sphere = new THREE.SphereGeometry(1, 80, 48)
  const textures = new Map<string, THREE.Texture>(),
    loader = new THREE.TextureLoader()
  function texture(name: string) {
    if (!textures.has(name))
      textures.set(name, loader.load('./maps/' + name + '.jpg', invalidate, undefined, invalidate))
    return textures.get(name)!
  }
  const objects = new Map<string, THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>>()
  function dispose(id: string) {
    const obj = objects.get(id)!
    obj.material.dispose()
    obj.children.forEach((g) =>
      g.children.forEach((r) => {
        if (r instanceof THREE.Mesh) {
          r.geometry.dispose()
          r.material.dispose()
        }
      }),
    )
    scene.remove(obj)
    objects.delete(id)
  }
  const yAxis = new THREE.Vector3(0, 1, 0)
  return {
    resize(w: number, h: number, dpr: number) {
      renderer.setPixelRatio(dpr)
      renderer.setSize(w, h, false)
      camera.left = -w / 2
      camera.right = w / 2
      camera.top = h / 2
      camera.bottom = -h / 2
      camera.updateProjectionMatrix()
    },
    draw(
      discs: Disc[],
      w: number,
      h: number,
      time: number,
      rotate: (a: Vec) => Vec,
      film: boolean,
      focused?: string,
      yaw = 0,
      plumes: Plume[] = [],
      quality = true,
      flowScale = 0,
      cloud?: CloudView,
      enhanced = false,
    ) {
      const starsInView = discs.filter((d) => d.b.glow)
      const live = new Set(discs.map((d) => d.b.id))
      for (const id of objects.keys()) if (!live.has(id)) dispose(id)
      const distant: Disc[] = []
      const detailed: Disc[] = []
      for (const d of discs) {
        const { b, r, x, y } = d
        if (
          !focused &&
          r <= (quality ? 6 : 10) &&
          !d.heat &&
          !d.pull &&
          !b.glow &&
          !b.crater &&
          !b.strain &&
          !b.debris &&
          (b.kind === '小行星' || b.kind === '彗星')
        ) {
          const mesh = objects.get(b.id)
          if (mesh) mesh.visible = false
          if (x >= -r && x <= w + r && y >= -r && y <= h + r) distant.push(d)
        } else detailed.push(d)
      }
      rocks.update(distant, starsInView, w, h, rotate, film)
      stats.batched = distant.length
      for (const {
        x,
        y,
        z,
        r,
        b,
        pull,
        heat = 0,
        wave,
        face,
        stretch = 1,
        spinOffset = 0,
        map = 0,
        band = 8,
      } of detailed) {
        const name = textureName(b)
        let mesh = objects.get(b.id)
        if (!mesh) {
          const mat = new THREE.ShaderMaterial({
            vertexShader: vertex,
            fragmentShader: fragment,
            uniforms: {
              evolving: { value: 0 },
              zonal: { value: false },
              layers: { value: Array.from({ length: belts }, () => new THREE.Vector4()) },
              mapMode: { value: 0 },
              marker: { value: 0 },
              wind: { value: 0 },
              surfaceMap: { value: null },
              cloudsMap: { value: null },
              tint: { value: new THREE.Vector3() },
              stretchAxis: { value: new THREE.Vector3() },
              stretch: { value: 1 },
              pull: { value: 0 },
              pullAxis: { value: new THREE.Vector3() },
              flowTime: { value: 0 },
              jagged: { value: 0 },
              craterAxis: { value: new THREE.Vector3() },
              craterSize: { value: 0 },
              scar: { value: 0 },
              cooling: { value: 0 },
              impactFace: { value: new THREE.Vector3() },
              wave: { value: -1 },
              hotSide: { value: new THREE.Vector3() },
              irradiance: { value: 0 },
              impactHeat: { value: 0 },
              sun: { value: false },
              earth: { value: false },
              blackHole: { value: false },
              luminous: { value: false },
              loaded: { value: false },
              film: { value: false },
              count: { value: 0 },
              ...Object.fromEntries(
                [
                  'ice',
                  'ocean',
                  'clouds',
                  'terrain',
                  'air',
                  'iron',
                  'drift',
                  'thermal',
                  'gas',
                  'detailed',
                ].map((key) => [key, { value: 0 }]),
              ),
              lightsDir: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
            },
          })
          mesh = new THREE.Mesh(sphere, mat)
          if (name === 'saturn') mesh.add(rings())
          objects.set(b.id, mesh)
          scene.add(mesh)
        }
        mesh.geometry = r < (quality ? 16 : 50) ? mediumSphere : sphere
        mesh.visible = !focused || focused === b.id
        if (!mesh.visible) continue
        mesh.position.set(x - w / 2, h / 2 - y, Math.max(-140000, Math.min(140000, z)))
        mesh.scale.setScalar(r)
        const axis = rotate(unit(b.axis))
        mesh.quaternion.setFromUnitVectors(yAxis, new THREE.Vector3(...axis))
        // Close-up is surface-locked so rapid time warp does not strobe the texture.
        mesh.rotateY(
          (focused
            ? 0
            : b.life
              ? (trackAt(b.life, time).ratio * 9) % (2 * Math.PI)
              : ((time % b.spin) / b.spin) * Math.PI * 2) +
            0.7 -
            yaw +
            spinOffset,
        )
        if (mesh.children[0]) {
          mesh.children[0].rotation.set(1.2, -0.31, 0.23, 'ZXY')
          mesh.children[0].quaternion.premultiply(mesh.quaternion.clone().invert())
        }
        const u = mesh.material.uniforms
        u.jagged.value =
          film && b.debris
            ? 1 + ((parseInt(b.id.replaceAll('-', '').slice(0, 5), 16) || 0) % 997) * 0.071
            : 0
        const scar = film && b.crater?.melt
        u.scar.value = scar ? scar.extent : 0
        u.cooling.value = scar && scar.extent ? scarRadiance(b, time) / scar.extent : 0
        u.wave.value = enhanced && wave !== undefined ? wave : -1
        u.impactHeat.value = u.wave.value >= 0 ? heat * 0.34 : heat
        u.impactFace.value.set(...(face ? rotate(face) : ([0, 0, 0] as Vec)))
        u.stretch.value = stretch
        u.pull.value = pull?.amount ?? 0
        if (pull) {
          u.pullAxis.value.set(...pull.axis)
          u.flowTime.value = pull.phase % 10000
        }
        if (face) u.stretchAxis.value.copy(u.impactFace.value)
        if (b.strain && !focused) {
          let force = 0
          for (const other of discs) {
            if (other.b.m < 50 * b.m || other.b.kind === '黑洞') continue
            const offset = sub(other.b.p, b.p),
              gradient = other.b.m / norm(offset) ** 3
            if (gradient <= force) continue
            force = gradient
            u.stretchAxis.value.set(...rotate(unit(offset)))
            u.stretch.value = 1 + 1.2 * b.strain
          }
        }
        u.craterSize.value = b.crater?.size ?? 0
        if (b.crater) u.craterAxis.value.set(...b.crater.direction).normalize()
        u.surfaceMap.value = texture(name)
        u.loaded.value = !!u.surfaceMap.value.image
        u.earth.value = name === 'earth_daymap'
        const atm = b.surface ? appearance(b) : null
        u.cloudsMap.value = atm?.clouds ? texture('earth_clouds') : null
        u.terrain.value = b.surface?.terrain || 0
        u.detailed.value = r > 90
        u.ice.value = atm?.ice || 0
        u.ocean.value = atm?.ocean || 0
        u.clouds.value = atm?.clouds || 0
        u.air.value = atm?.atmosphere || 0
        u.zonal.value = !!atm?.weather
        u.mapMode.value = map
        u.marker.value = ((band + 0.5) * 2) / belts - 1
        u.wind.value = (time / 280000) % (2 * Math.PI)
        u.drift.value = (time / (atm?.weather ? 6912000 : 8640000)) % 1
        atm?.weather?.bands.forEach((a, i) => {
          const wet = a.ocean + a.ice
          u.layers.value[i].set(
            a.t,
            a.cover,
            wet > 0 ? (Math.min(1, wet / 20) * a.ice) / wet : 0,
            Math.min(
              1,
              0.6 * Math.min(1, Math.log1p(wet) / 6.5) + (0.4 * Math.max(0, Math.log1p(wet) - 6.5)) / 12,
            ),
          )
        })
        u.iron.value = b.surface?.mix.iron || 0
        u.thermal.value = b.surface?.temperature ?? 0
        u.gas.value = b.surface ? b.surface.mix.hydrogen + b.surface.mix.helium : 0
        u.evolving.value = b.life ? 1 : 0
        u.sun.value = b.kind === '恒星'
        u.luminous.value = b.glow
        u.blackHole.value = b.kind === '黑洞'
        u.film.value = film
        const rgb = new THREE.Color(b.color).convertLinearToSRGB()
        const original = planets[b.seed - 1]?.[5]
        if (b.kind === '行星' && original === b.color) u.tint.value.set(1.14, 1.14, 1.14)
        else u.tint.value.set(rgb.r, rgb.g, rgb.b).multiplyScalar(b.kind === '恒星' ? 1.2 : 1.45)
        const stars = starsInView
          .filter((d) => d.b !== b)
          .sort((a, c) => norm(sub(a.b.p, b.p)) - norm(sub(c.b.p, b.p)))
          .slice(0, 8)
        u.irradiance.value = 0
        if (enhanced && b.kind !== '恒星' && b.kind !== '黑洞' && stars.length) {
          const host = stars[0].b
          const delta = sub(host.p, b.p)
          const gap = Math.max(0, norm(delta) - b.r - host.r)
          u.irradiance.value = 1 - THREE.MathUtils.smoothstep(gap / host.r, 0, 3.5)
          u.hotSide.value.set(...rotate(unit(delta)))
        }
        u.count.value = stars.length
        stars.forEach((s, i) => {
          const [dx, dy, dz] = rotate(unit(sub(s.b.p, b.p)))
          u.lightsDir.value[i].set(dx, dy, film ? 0.33 + dz * 0.46 : dz).normalize()
        })
      }
      gasStreams.update(flowScale ? discs : [], w, h, time, rotate, flowScale, quality, enhanced)
      ejecta.update(plumes, discs, w, h, rotate, quality)
      if (cloud) nebula ??= nebulaRenderer(renderer, scene, camera, random(623))
      nebula?.update(cloud, w, h, rotate, quality)
      nova.update(discs, w, h, enhanced)
      renderer.render(scene, camera)
      stats.calls = renderer.info.render.calls
    },
    destroy() {
      for (const id of objects.keys()) dispose(id)
      nebula?.dispose()
      nova.dispose()
      ejecta.dispose()
      gasStreams.dispose()
      sphere.dispose()
      rocks.dispose()
      mediumSphere.dispose()
      textures.forEach((t) => t.dispose())
      renderer.dispose()
    },
  }
}
