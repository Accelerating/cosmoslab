import * as THREE from 'three'
import type { Disc } from './sky'

// Project two sides of the expanding shell. Sample turbulence in co-moving
// 3D coordinates, keeping the knots attached to the outflow as it expands.
const shader = `
varying vec2 point;
uniform float phase, seed, heavy, hole;
uniform bool enhanced;
float hash(vec3 p) {
 p=fract(p*.1031);
 p+=dot(p,p.zyx+33.33);
 return fract((p.x+p.y)*p.z);
}
float noise(vec3 p){
 vec3 q=floor(p),f=fract(p);
 f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(q),hash(q+vec3(1,0,0)),f.x),mix(hash(q+vec3(0,1,0)),hash(q+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash(q+vec3(0,0,1)),hash(q+vec3(1,0,1)),f.x),mix(hash(q+vec3(0,1,1)),hash(q+vec3(1)),f.x),f.y),f.z);
}
float fbm(vec3 p){
 float t=0.,amp=.53;
 for(int i=0;i<5;i++){
   t+=amp*noise(p);
   p=mat3(.0,.8,.6,-.8,.36,-.48,-.6,-.48,.64)*p*2.15+3.81;
   amp*=.5;
 }
 return t;
}
vec3 shell(vec2 p,float face){
 float r=length(p);
 vec3 n=vec3(p,face*sqrt(max(.0,1.-r*r)));
 vec3 k=n*3.2+vec3(seed,phase*.23,4.);
 float base=fbm(k);
 float warp=fbm(k*2.8+3.*base);
 float grain=fbm(14.*k+warp*2.+base);
 float edge=.85+.40*(base-.5)+.22*(warp-.5)+.10*(grain-.5);
 float layer=abs(r-edge);
 float wisp=exp(-25.*abs(warp-.5+grain*.17-.085));
 float dust=.08+pow(1.47*grain,3.);
 float rim=exp(-layer*16.)*(.38+1.7*wisp)+.46*exp(-25.*abs(r-edge*.74));
 float haze=(.27+.7*wisp)*smoothstep(.21,.68,warp)*(1.-smoothstep(.68,1.06,r));
 vec3 outer=mix(vec3(1.,.09,.27),vec3(1.,.27,.033),heavy);
 vec3 gas=mix(vec3(.07,.38,1.),outer,smoothstep(.45,.94,r+.45*(base-.43)));
 gas=mix(gas,vec3(.44,.96,1.),smoothstep(.51,.78,warp)*.79);
 return gas*(rim+haze)*dust;
}
void main(){
 float d=length(point);
 if(d>1.)discard;
 float f=clamp(phase,0.,1.);
 float extent=.13+.65*pow(f,.62);
 vec2 p=point/extent;
 if(heavy<.5)p*=mat2(.874,-.486,.486,.874)*mat2(1.24,0.,0.,.91);
 float r=length(p);
 vec2 dir=normalize(point+vec2(.00001));
 float plume=fbm(vec3(dir*10.,seed));
 float ray=pow(noise(vec3(dir*142.,seed)),8.);
 float scatter=(.72*ray+pow(plume,4.))*exp(-2.23*r)*smoothstep(.01,.22,r);
 vec3 col=vec3(.38,.67,1.)*scatter*3.4;
 if(r<1.38)col+=shell(p,1.)+.68*shell(p,-1.);
 col*=1.64*(1.-smoothstep(.32,1.,f));
 float shock=exp(-abs(d-1.48*sqrt(f))*83.)*exp(-10.*f);
 col+=vec3(.34,.62,1.)*shock*.95*heavy;
 float flash=exp(-19.*f);
 float spike=exp(-abs(point.y)*194.-d*3.4)+.52*exp(-abs(point.x)*370.-d*6.);
 col+=vec3(.67,.84,1.)*(exp(-d*8.)*12.+spike*1.9)*(.24+heavy)*flash;
 col+=vec3(.28,.68,1.)*exp(-d*26.)*2.5*(1.-f);
 if(enhanced&&heavy>.5){
   // Anisotropic scattering from the bright core. Fixed angular features
   // expand with the shell instead of changing seed on every frame.
   float jets=pow(plume,4.)*(.5+6.*ray)+.48*ray;
   float reach=.18+.6*plume+.34*sqrt(f);
   float taper=1.-smoothstep(.16,reach+.1,d);
   col+=vec3(.52,.78,1.)*jets*taper*exp(-6.3*f)*2.6;
   float edge=1.48*sqrt(f)+.043*(plume-.5);
   col+=vec3(.24,.58,1.)*exp(-abs(d-edge)*49.-8.*f)*(.18+2.*jets);
 }
 col*=1.-smoothstep(.8,1.,d);
 col*=mix(1.,smoothstep(.02,.053,d),hole);
 vec3 rgb=1.-exp(-col);
 gl_FragColor=vec4(rgb,max(max(rgb.r,rgb.g),rgb.b));
}
`
export function novaRenderer(scene: THREE.Scene) {
  const plane = new THREE.PlaneGeometry(2, 2)
  function create() {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        enhanced: { value: false },
        phase: { value: 0 },
        seed: { value: 1 },
        heavy: { value: 0 },
        hole: { value: 0 },
      },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 point; void main(){point=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: shader,
    })
    const obj = new THREE.Mesh(plane, mat)
    scene.add(obj)
    return obj
  }
  const pool: ReturnType<typeof create>[] = []
  return {
    update(discs: Disc[], width: number, height: number, enhanced: boolean) {
      let count = 0
      for (const d of discs) {
        if (!d.nova || !d.b.life) continue
        const mesh = pool[count] ?? (pool[count] = create())
        count++
        mesh.visible = true
        mesh.scale.setScalar(d.nova.size)
        mesh.position.set(d.x - width / 2, height / 2 - d.y, 0)
        const u = mesh.material.uniforms
        u.enhanced.value = enhanced
        u.phase.value = d.nova.phase
        u.seed.value = d.b.life.initial * 2.38
        u.heavy.value = d.b.life.initial >= 8 ? 1 : 0
        u.hole.value = d.b.kind === '黑洞' ? 1 : 0
      }
      for (let i = count; i < pool.length; i++) pool[i].visible = false
    },
    dispose() {
      plane.dispose()
      for (const m of pool) {
        scene.remove(m)
        m.material.dispose()
      }
    },
  }
}
