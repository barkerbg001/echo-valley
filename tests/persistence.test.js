import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { Simulation, SaveError } from '../src/engine/sim.js';
import { saveGame, loadGame, clearSave } from '../src/persistence/saveStore.js';
import { SAVE_VERSION } from '../src/engine/constants.js';

const SEED = 'maple-green-421';
const strip = (sim) => JSON.stringify({ ...sim.serialize(), savedAt: null });

function simWithTraveller() {
  const sim = Simulation.createNeighbourhood(SEED);
  for (let k = 0; k < 5000; k++) {
    sim.tick();
    const r = sim.residents.find((x) => x.travel && x.travel.i > 1);
    if (r) return { sim, r };
  }
  throw new Error('no traveller');
}

describe('save and restore', () => {
  it('restores a resident mid-journey and continues identically', () => {
    const { sim, r } = simWithTraveller();
    const edge = sim.closableEdges().find((e) => sim.graph.edges[e].kind === 'crossing' && !r.travel.edges.includes(e));
    sim.closeEdge(edge);
    const vacant = sim.vacantPlots()[0];
    sim.openShop(vacant.id, 'cafe');
    sim.advance(2.5); // leave a partial tick in the accumulator
    const data = JSON.parse(JSON.stringify(sim.serialize()));
    const copy = Simulation.restore(data);
    expect(copy.t).toBe(sim.t);
    expect(copy.byId[r.id].travel.i).toBe(r.travel.i);
    expect(copy.byId[r.id].x).toBe(r.x);
    expect(copy.closures.has(edge)).toBe(true);
    expect(copy.places[vacant.id].kind).toBe('shop');
    expect(strip(copy)).toEqual(strip(sim));
    sim.runTicks(2000);
    copy.runTicks(2000);
    expect(strip(copy)).toEqual(strip(sim));
  });

  it('rejects unreadable or incompatible saves', () => {
    expect(() => Simulation.restore(null)).toThrow(SaveError);
    expect(() => Simulation.restore({ version: SAVE_VERSION + 1 })).toThrow(SaveError);
    expect(() => Simulation.restore({ version: SAVE_VERSION, seed: 'x' })).toThrow(SaveError);
    const sim = Simulation.createNeighbourhood(SEED);
    const data = JSON.parse(JSON.stringify(sim.serialize()));
    data.residents[0].homeId = 'nowhere';
    expect(() => Simulation.restore(data)).toThrow(SaveError);
  });

  it('persists through IndexedDB with a versioned record', async () => {
    const { sim } = simWithTraveller();
    await clearSave();
    expect((await loadGame()).status).toBe('empty');
    await saveGame(sim);
    const res = await loadGame();
    expect(res.status).toBe('ok');
    expect(res.data.version).toBe(SAVE_VERSION);
    const restored = Simulation.restore(res.data);
    expect(strip(restored)).toEqual(strip(sim));
  });
});
