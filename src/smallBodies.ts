import * as THREE from 'three'
import type { Disc } from './sky'
import { sub, unit, norm, type Vec } from './vectors.ts'

// Screen-space coordinates are already camera-relative. Only the display copy
// enters float32 buffers. Each object keeps its own depth, light and hit target.
export function smallBodies(scene: THREE.Scene) {
  let batch: THREE.InstancedMesh<THREE.IcosahedronGeometry, THREE.ShaderMaterial> | undefined
  const material = new THREE.ShaderMaterial({
    vertexShader: `
 attribute vec3 sunlight;
 varying vec3 shade;
 void main(){
   float light=max(0.,dot(normal,sunlight));
   shade=instanceColor*(.28+.9*light);
   gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
 }`,
    fragmentShader: `
 varying vec3 shade;
 void main(){ gl_FragColor=vec4(shade,1.); }`,
  })
  const matrix = new THREE.Matrix4(),
    tint = new THREE.Color()
  function release() {
    if (!batch) return
    scene.remove(batch)
    batch.geometry.dispose()
    batch.dispose()
  }
  return {
    update(
      items: Disc[],
      stars: Disc[],
      width: number,
      height: number,
      rotate: (v: Vec) => Vec,
      film: boolean,
    ) {
      if (!items.length) {
        if (batch) batch.visible = false
        return
      }
      if (!batch || batch.instanceMatrix.count < items.length) {
        release()
        const capacity = 2 ** Math.ceil(Math.log2(Math.max(16, items.length)))
        const geo = new THREE.IcosahedronGeometry(1, 2)
        geo.setAttribute(
          'sunlight',
          new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3),
        )
        batch = new THREE.InstancedMesh(geo, material, capacity)
        batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        batch.frustumCulled = false
        scene.add(batch)
      }
      const light = batch.geometry.getAttribute('sunlight')
      batch.visible = true
      batch.count = items.length
      for (const [i, { x, y, z, r, b }] of items.entries()) {
        matrix
          .makeScale(r, r, r)
          .setPosition(x - width / 2, height / 2 - y, Math.max(-140000, Math.min(140000, z)))
        batch.setMatrixAt(i, matrix)
        batch.setColorAt(i, tint.set(b.color).convertLinearToSRGB())
        let nearest = Infinity,
          dir: Vec = [0, 0, 0]
        for (const star of stars) {
          const d = sub(star.b.p, b.p),
            dist = norm(d)
          if (dist < nearest) {
            dir = d
            nearest = dist
          }
        }
        const [u, v, w] = rotate(unit(dir))
        light.setXYZ(i, ...unit([u, v, film ? 0.33 + 0.46 * w : w]))
      }
      light.needsUpdate = true
      batch.instanceMatrix.needsUpdate = true
      batch.instanceColor!.needsUpdate = true
    },
    dispose() {
      release()
      material.dispose()
    },
  }
}
