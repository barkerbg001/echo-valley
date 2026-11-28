import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Bakes all static, non-instanced child meshes into one mesh per material.
 * Originals stay in the scene graph (invisible) so clicks and hovers still raycast against them;
 * only the merged meshes are drawn. Re-merges when `version` changes.
 */
export function StaticMerge({ children, version }) {
  const root = useRef();
  const merged = useRef();
  useLayoutEffect(() => {
    const src = root.current;
    const out = merged.current;
    if (!src || !out) return undefined;
    src.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(src.matrixWorld).invert();
    const buckets = new Map();
    const hidden = [];
    src.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || !o.visible || !o.material || Array.isArray(o.material)) return;
      // skip invisible pick helpers and anything flagged dynamic
      if (o.material.visible === false || o.userData.dynamic) return;
      let p = o.parent;
      while (p && p !== src) {
        if (!p.visible) return;
        p = p.parent;
      }
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      if (!g.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      const key = o.material.uuid;
      if (!buckets.has(key)) buckets.set(key, { material: o.material, geos: [], cast: false });
      const b = buckets.get(key);
      b.geos.push(g);
      b.cast ||= o.castShadow;
      o.visible = false;
      hidden.push(o);
    });
    const meshes = [];
    for (const b of buckets.values()) {
      const geo = mergeGeometries(b.geos, false);
      for (const g of b.geos) g.dispose();
      if (!geo) continue;
      const m = new THREE.Mesh(geo, b.material);
      m.castShadow = b.cast;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.raycast = () => {}; // picking goes to the (invisible) originals
      out.add(m);
      meshes.push(m);
    }
    return () => {
      for (const m of meshes) {
        out.remove(m);
        m.geometry.dispose();
      }
      for (const o of hidden) o.visible = true;
    };
  }, [version]);
  return (
    <group>
      <group ref={root}>{children}</group>
      <group ref={merged} />
    </group>
  );
}
