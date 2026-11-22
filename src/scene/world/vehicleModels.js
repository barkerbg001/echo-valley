// Road vehicles from Kenney's Car Kit (CC0, see docs/ASSET_CREDITS.md), prepared for instancing:
// one body geometry and one wheel geometry per model, palette baked into vertex colours, paintwork
// turned white so each vehicle can carry its own colour, +Z forward, wheels standing on y = 0.
// The kit's cars are toy-proportioned (a 2.5 m long sedan is 1.5 m wide), so by default each axis
// is scaled separately to real-world size; wheels are scaled evenly so they stay round.
import { loadParts, boundsOf, assemble, PAINT } from './kit.js';

export const KIT_CARS = {
  sedan: { file: 'sedan.glb', length: 4.2, width: 1.8, height: 1.5, tint: true, paint: PAINT.red },
  taxi: { file: 'taxi.glb', length: 4.4, width: 1.8, height: 1.8, tint: false }, // already yellow, with its roof sign
  van: { file: 'delivery.glb', length: 5.6, width: 2.05, height: 2.55, tint: true, paint: PAINT.green },
};

function prepare(parts, spec, uniform) {
  const wheels = parts.filter((p) => p.name.startsWith('wheel'));
  const body = parts.filter((p) => !p.name.startsWith('wheel'));
  const b = boundsOf(body);
  const sz = spec.length / (b.max[2] - b.min[2]);
  const sx = uniform ? sz : spec.width / (b.max[0] - b.min[0]);
  const sy = uniform ? sz : spec.height / b.max[1];
  const zc = (b.max[2] + b.min[2]) / 2;
  const left = wheels.find((w) => w.origin.x > 0) ?? wheels[0];
  const wb = boundsOf([left]);
  const sw = uniform ? sz : sy * 1.12;
  const wheelR = ((wb.max[1] - wb.min[1]) / 2) * sw;
  return {
    // tinted models are drawn as two meshes, so the tint reaches the paintwork and nothing else
    body: assemble(body, { offset: [0, 0, zc], scale: [sx, sy, sz], paint: spec.paint, keep: spec.paint ? 'paint' : null }),
    trim: spec.paint ? assemble(body, { offset: [0, 0, zc], scale: [sx, sy, sz], paint: spec.paint, keep: 'trim' }) : null,
    wheel: assemble([left], { offset: [left.origin.x, left.origin.y, left.origin.z], scale: [sw, sw, sw] }),
    wheels: wheels.map((w) => ({ x: w.origin.x * sx, z: (w.origin.z - zc) * sz, left: w.origin.x > 0 })),
    wheelR,
    axle: Math.max(...wheels.map((w) => Math.abs(w.origin.z - zc))) * sz,
    tint: spec.tint,
    length: spec.length,
  };
}

let pending = null;
/** `{ sedan, taxi, van }`, each `{ body, trim, wheel, wheels: [{ x, z, left }], wheelR, axle, tint }`. Loaded once. */
export function loadVehicleModels({ uniform = false } = {}) {
  pending ??= (async () => {
    const base = `${import.meta.env.BASE_URL}models/cars/`;
    const out = {};
    await Promise.all(Object.entries(KIT_CARS).map(async ([key, spec]) => {
      out[key] = prepare(await loadParts(base + spec.file), spec, uniform);
    }));
    return out;
  })();
  return pending;
}
