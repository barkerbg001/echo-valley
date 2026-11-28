import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';

const tmp = new THREE.Object3D();

/**
 * Batched static props. `items` = [{ x, y, z, sx, sy, sz, ry }].
 */
export function Instanced({ geometry, material, items, castShadow = false, receiveShadow = false }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    items.forEach((it, i) => {
      tmp.position.set(it.x, it.y ?? 0, it.z);
      tmp.rotation.set(it.rx ?? 0, it.ry ?? 0, it.rz ?? 0);
      tmp.scale.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
      tmp.updateMatrix();
      mesh.setMatrixAt(i, tmp.matrix);
    });
    mesh.count = items.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);
  if (!items.length) return null;
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} castShadow={castShadow} receiveShadow={receiveShadow} />;
}
