import * as THREE from 'three'
import { angleStep, columns, extent, rayTable, rows } from './lightRays'
import { critical, tint, type Star, type Study } from './stellar'

const vertexShader = `
varying vec2 uv0;
void main(){
 uv0=uv;
 gl_Position=vec4(position.xy,0.,1.);
}
`
const fragmentShader = `
varying vec2 uv0;
uniform sampler2D sky,rays,grain;
uniform vec2 resolution;
uniform float seconds,phase,inc,feed,zoom;
uniform bool compact,lens,disk,beaming;
uniform vec3 colors[2];
uniform vec4 stars[2];
uniform vec2 collapse;
const float pi=3.14159265;
const float critical=${critical};
float noise(vec2 x){return texture2D(grain,x/256.).r;}
float fbm(vec2 p){
 float total=0.,a=.52;
 for(int i=0;i<5;i++){
   total+=a*noise(p);
   p=mat2(1.65,-1.2,1.2,1.65)*p;
   a*=.5;
 }
 return total;
}
vec3 skyAt(vec3 d){
 float y=clamp(.85*d.y+.44*d.x+.28*d.z,-.999,.999);
 vec2 uv=vec2(atan(d.x,-d.z)/(2.*pi)+.56,asin(y)/pi+.56);
 vec3 color=texture2D(sky,uv).rgb;
 return vec3(.008,.016,.043)+color*vec3(.84,.92,1.12);
}
// Row zero-column is the escape angle. Other columns are Rs/r.
float sampleRay(int col,float row){
 int r=int(row);
 return mix(texelFetch(rays,ivec2(col,r),0).r,texelFetch(rays,ivec2(col,r+1),0).r,fract(row));
}
float inverseRadius(float angle,float row){
 float j=angle/${angleStep};
 int i=int(j);
 float lo=i==0?0.:sampleRay(i,row);
 float hi=sampleRay(min(i+1,${columns - 1}),row);
 if(hi==0.&&lo>.5)return 0.;
 return mix(lo,hi,fract(j));
}
vec3 diskLight(float r,float a,float dx,float b,float layer){
 float angular=phase*pow(3./r,1.5);
 float rad=log(r);
 // Phase wraps only inside periodic coordinates so features never reset.
 vec2 swept=vec2(cos(a-angular),sin(a-angular));
 float drift=rad+.032*phase;
 float stream=noise(vec2(drift*83.,5.*sin(a)+.2*sin(phase)));
 float fine=noise(vec2(rad*340.,2.7*cos(a)));
 float knots=fbm(swept*3.+drift*7.);
 float structure=.29+.44*stream+.28*fine+.81*knots;
 float fall=pow(3./r,.92)*smoothstep(0.,.85,r-3.)*(1.-smoothstep(10.,15.,r));
 float shift=sqrt(max(.01,1.-1.5/r));
 if(beaming)shift/=max(.35,1.+sin(inc)*dx*b/sqrt(2.*r*r*r));
 float heat=pow(feed/.18,.21)*pow(fall,.38)*shift*structure;
 vec3 cold=mix(vec3(.54,.085,.01),vec3(1.,.46,.1),smoothstep(.1,.59,heat));
 vec3 hot=mix(cold,vec3(1.,.91,.62),smoothstep(.44,.94,heat));
 hot=mix(hot,vec3(.77,.92,1.),smoothstep(1.,1.53,heat));
 return hot*pow(fall,.66)*pow(shift,2.1)*structure*pow(feed/.18,.42)*(layer==0.?1.85:2.4);
}
vec3 hole(vec2 uv){
 float scale=min(resolution.x/29.,resolution.y/16.5)*zoom;
 vec2 p=uv/scale;
 p=mat2(.992,-.126,.126,.992)*p;
 float b=max(.0001,length(p));
 vec2 dir=p/b;
 float rel=b-critical;
 float q=sign(rel)*sqrt(abs(rel)/(rel<0.?critical:${extent}.0-critical));
 float row=clamp((q+1.)*.5*${rows - 1}.0,0.,${rows - 2}.999);
 float phi=lens?(b>${extent}.0?pi+2./b:sampleRay(0,row)):pi;
 bool captured=b<(lens?critical:1.);
 // A small angular field places the background on the observer's sky.
 float skyAngle=phi-atan(b*.044);
 vec3 col=captured?vec3(.002,.003,.007):skyAt(vec3(dir*sin(skyAngle),cos(skyAngle)));

 if(disk&&feed>0.&&b<24.){
   float angle=atan(cos(inc),-dir.y*sin(inc));
   for(int i=0;i<3;i++){
     float crossing=angle+float(i)*pi;
     if(!lens&&i>0)break;
     if(!captured&&crossing>=phi)break;
     float u=lens?inverseRadius(crossing,row):sin(crossing)/b;
     if(u<=1./15.||u>1./3.)continue;
     float r=1./u;
     float a=atan(dir.y*sin(crossing)*cos(inc)-cos(crossing)*sin(inc),dir.x*sin(crossing));
     vec3 diskCol=diskLight(r,a,dir.x,b,float(i));
     col=mix(col,diskCol,1.-smoothstep(13.,15.,r));

     break;
   }
   float boundary=abs(b-critical);
   float glow=(.014+.075*exp(-1.2*boundary))*exp(-.14*abs(p.x))*(.3+.7*smoothstep(2.,3.,b));
   float haze=exp(-.55*abs(p.y))*exp(-.095*abs(p.x))*.43*smoothstep(1.9,3.,b);
   if(lens)glow+=.63*exp(-boundary*53.)+.13*exp(-boundary*6.);
   col+=vec3(1.,.46,.11)*(glow+haze)*pow(feed/.18,.65)*(beaming?(1.-dir.x*.48):1.);
 }
 return pow(max(vec3(0.),1.-exp(-col*1.47)),vec3(.91));
}
vec3 sphere(vec2 pos,vec4 spec,vec3 tint,float collapsePhase){
 float size=spec.x,stage=spec.y,burst=spec.z,seed=spec.w;
 vec2 p=pos/size;
 float r=length(p),t=seconds*.14+seed;
 float a=atan(p.y,p.x);
 vec2 radial=vec2(cos(a),sin(a));
 float corona=fbm(radial*7.+t*.22+vec2(1.2*r,.2*r));
 float rim=abs(r-1.);
 vec3 light=vec3(0.);
 if(stage==3.){
   float ring=exp(-rim*12.);
   light=vec3(1.,.47,.13)*ring;
 }else{
   float edge=1.+(.035+.15*collapsePhase)*(corona-.5);
   light=tint*(.42*exp(-rim*2.65)+.085*exp(-rim*.7)+
    exp(-rim*(8.+17.*(1.-corona)))*(.76+corona*1.7));
   if(r<edge){
     vec3 n=normalize(vec3(p,sqrt(max(0.,1.-r*r))));
     vec2 coords=vec2(atan(n.x,n.z)+t*.17,asin(n.y))*(9.+2.*seed);
     float convection=fbm(coords+vec2(t*.15,0.));
     float cells=fbm(coords*4.3+convection*2.+t*.16);
     float flux=.49+.74*convection+.62*cells;
     flux*=.48+.52*sqrt(n.z);
     vec3 surface=mix(tint*tint,tint*1.22,smoothstep(.35,1.25,flux));
     light=surface*flux+vec3(.5)*smoothstep(1.21,1.57,flux)+light*.22;
   }
   if(stage==2.){
     float beam=p.x*.88+p.y*.46;
     light+=vec3(.31,.63,1.)*exp(-abs(beam)*2.3-r*.15)*(.55+.45*cos(t*23.));
   }
 }
 if(collapsePhase>0.){
   light+=vec3(1.,.63,.25)*exp(-length(pos)*9.)*collapsePhase*2.5;
 }
 if(stage>.5&&burst<1.){
   float d=length(pos);
   float outer=.09+.54*sqrt(burst);
   vec2 fixedPos=pos/outer;
   float knots=fbm(radial*4.7+seed);
   float grainA=fbm(fixedPos*6.+seed+knots);
   float dust=fbm(fixedPos*21.+grainA*2.);
   float ripples=.75+.29*knots+.36*(grainA-.5)+.16*(dust-.5);
   float x=d/outer;
   float shell=exp(-abs(x-ripples)*16.)+exp(-abs(x-ripples*.88)*28.)*.46;
   float filaments=pow(max(.0,1.2-abs(dust-.51)*6.),2.);
   float scatter=smoothstep(.35,.79,grainA+.24*(dust-.5))*(1.-smoothstep(.77,1.31,x));
   vec3 inner=vec3(.14,.56,1.);
   vec3 edge=stage==1.?vec3(.83,.16,.32):vec3(1.,.41,.095);
   vec3 nebula=mix(inner,edge,smoothstep(.48,1.02,x+.45*(knots-.5)));
   float rays=pow(noise(radial*101.+seed),9.)*exp(-x*2.2)*smoothstep(0.,.09,x);
   light+=(nebula*(.86*scatter+shell*(.27+filaments*.53)+.8*rays))*pow(1.-burst,1.4)*1.75;
   light+=vec3(.62,.82,1.)*exp(-d*13.)*pow(1.-burst,10.)*(stage>1.?5.:1.6);
   if(stage==3.)light*=smoothstep(.66,1.02,r);
 }
 return light;
}
void main(){
 vec2 screen=(uv0-.5)*resolution;
 vec3 col;
 if(compact)col=hole(screen);
 else{
   col=skyAt(normalize(vec3(screen/resolution.y,-1.)))*.82;
   float scale=min(resolution.x*.5,resolution.y*.9);
   for(int i=0;i<2;i++){
     vec2 d=(screen-vec2((float(i)-.5)*resolution.x*.5,resolution.y*.04))/scale;
     if(stars[i].y==3.&&length(d)<stars[i].x)col*=.01;
     col+=sphere(d,stars[i],colors[i],collapse[i]);
   }
 }
 gl_FragColor=vec4(col,1.);
}
`
export function observationRenderer(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: false, preserveDrawingBuffer: true })
  const scene = new THREE.Scene(),
    camera = new THREE.Camera()
  const table = new THREE.DataTexture(rayTable(), columns, rows, THREE.RedFormat, THREE.FloatType)
  table.needsUpdate = true
  let seed = 1278
  const grain = new THREE.DataTexture(
    Uint8Array.from({ length: 65536 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed >>> 24
    }),
    256,
    256,
    THREE.RedFormat,
  )
  grain.magFilter = grain.minFilter = THREE.LinearFilter
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping
  grain.needsUpdate = true
  const sky = new THREE.TextureLoader().load('./maps/stars_milky_way.jpg')
  sky.wrapS = THREE.RepeatWrapping
  const u = {
    collapse: { value: new THREE.Vector2() },
    sky: { value: sky },
    rays: { value: table },
    grain: { value: grain },
    resolution: { value: new THREE.Vector2() },
    colors: { value: [new THREE.Color(), new THREE.Color()] },
    stars: { value: [new THREE.Vector4(), new THREE.Vector4()] },
    phase: { value: 0 },
    seconds: { value: 0 },
    compact: { value: false },
    lens: { value: true },
    disk: { value: true },
    beaming: { value: true },
    inc: { value: 0 },
    feed: { value: 0 },
    zoom: { value: 1 },
  }
  const geometry = new THREE.PlaneGeometry(2, 2),
    material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: u })
  const quad = new THREE.Mesh(geometry, material)
  quad.frustumCulled = false
  scene.add(quad)
  let last: Study | undefined,
    previousTime = -1,
    previousSky = false
  return {
    draw(s: Study, stars: Star[], seconds: number, phase: number, compact: boolean, quality: boolean) {
      const ratio = quality ? Math.min(devicePixelRatio, 1.6) : 0.72
      const width = Math.round(canvas.clientWidth * ratio),
        height = Math.round(canvas.clientHeight * ratio)
      if (!width || !height) return
      const resized = canvas.width !== width || canvas.height !== height
      if (resized) renderer.setSize(width, height, false)
      if (
        !resized &&
        previousTime === seconds &&
        last === s &&
        compact === u.compact.value &&
        previousSky === !!sky.image
      )
        return
      previousTime = seconds
      last = s
      previousSky = !!sky.image
      u.resolution.value.set(width, height)
      u.seconds.value = seconds
      u.phase.value = phase
      u.compact.value = compact
      u.lens.value = s.lens
      u.disk.value = s.disk
      u.beaming.value = s.doppler
      u.inc.value = (s.inclination * Math.PI) / 180
      u.feed.value = s.feed
      u.zoom.value = s.zoom
      stars.forEach((star, i) => {
        const type = star.remnant ? (star.ending === '黑洞' ? 3 : star.ending === '中子星' ? 2 : 1) : 0
        const radius = star.remnant
          ? type === 1
            ? 0.049
            : 0.03
          : Math.min(0.32, 0.145 + 0.057 * Math.log10(star.radius / 696340000))
        const f = star.remnant ? 0 : Math.min(1, Math.max(0, (star.ratio - 1.093) / 0.007))
        const contraction = f * f * (3 - 2 * f)
        u.collapse.value.setComponent(i, contraction)
        u.stars.value[i].set(radius * (1 - 0.84 * contraction), type, star.burst, i + 1)
        u.colors.value[i].set(tint(star.temp)).convertLinearToSRGB()
      })
      renderer.render(scene, camera)
    },
    destroy() {
      geometry.dispose()
      material.dispose()
      sky.dispose()
      grain.dispose()
      table.dispose()
      renderer.dispose()
    },
  }
}
