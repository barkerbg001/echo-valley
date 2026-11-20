import { describe, it, expect } from 'vitest';
import { generateWorld, validateWorld, GenerationError, MAX_ATTEMPTS, rectsOverlap } from '../src/engine/generate.js';
import { generatePopulation } from '../src/engine/population.js';
import { component } from '../src/engine/graph.js';

const layoutSignature = (w) => JSON.stringify({ grid: w.grid, plots: w.plots.map((p) => [p.id, p.kind, p.rect, p.shopType ?? null]), edges: w.graph.edgeOrder });

describe('world generation', () => {
  it('reproduces the same layout, residents and households for the same seed', () => {
    const a = generateWorld('acacia-lane-101');
    const b = generateWorld('acacia-lane-101');
    expect(JSON.stringify(a.plots)).toEqual(JSON.stringify(b.plots));
    expect(JSON.stringify(a.graph)).toEqual(JSON.stringify(b.graph));
    expect(JSON.stringify(a.props)).toEqual(JSON.stringify(b.props));
    const pa = generatePopulation(a);
    const pb = generatePopulation(b);
    expect(JSON.stringify(pa)).toEqual(JSON.stringify(pb));
  });

  it('produces meaningfully different layouts for different seeds', () => {
    const seeds = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel'];
    const sigs = new Set(seeds.map((s) => layoutSignature(generateWorld(s))));
    expect(sigs.size).toBe(seeds.length);
    const worlds = seeds.map((s) => generateWorld(s));
    // Variation in grid shape, house counts, positions of the park and main street.
    expect(new Set(worlds.map((w) => `${w.grid.C}x${w.grid.R}`)).size).toBeGreaterThan(1);
    expect(new Set(worlds.map((w) => w.plots.filter((p) => p.kind === 'house').length)).size).toBeGreaterThan(2);
    expect(new Set(worlds.map((w) => w.blocks.find((b) => b.zone === 'park').id)).size).toBeGreaterThan(2);
    expect(new Set(worlds.map((w) => w.plots.find((p) => p.kind === 'school').face + w.grid.mainRow)).size).toBeGreaterThan(1);
    const people = worlds.map((w) => generatePopulation(w).residents.map((r) => r.name).join());
    expect(new Set(people).size).toBe(seeds.length);
  });

  it('generates valid worlds across a sample of seeds', () => {
    for (let i = 0; i < 40; i++) {
      const w = generateWorld(`sample-${i}`);
      expect(validateWorld(w)).toEqual([]);
      // no overlapping plots
      for (let a = 0; a < w.plots.length; a++) for (let b = a + 1; b < w.plots.length; b++) expect(rectsOverlap(w.plots[a].rect, w.plots[b].rect)).toBe(false);
      // all entrances reachable from one connected network
      const comp = component(w.graph, w.graph.nodeOrder[0]);
      expect(comp.size).toBe(w.graph.nodeOrder.length);
      for (const p of w.plots) expect(comp.has(p.entrance)).toBe(true);
      const kinds = new Set(w.plots.map((p) => p.kind));
      for (const k of ['house', 'shop', 'school', 'park', 'hub', 'vacant']) expect(kinds.has(k)).toBe(true);
      // enough housing and destinations for the population
      const pop = generatePopulation(w);
      expect(pop.residents.length).toBeGreaterThanOrEqual(30);
      expect(pop.residents.length).toBeLessThanOrEqual(60);
      expect(pop.households.length).toBe(w.plots.filter((p) => p.kind === 'house').length);
      const roles = new Set(pop.residents.map((r) => r.role));
      for (const role of ['worker', 'student', 'retiree']) expect(roles.has(role)).toBe(true);
      for (const r of pop.residents) {
        if (r.role === 'student') expect(w.places[r.schoolId].kind).toBe('school');
        if (r.role === 'worker') expect(w.places[r.workplaceId].kind).toBe('shop');
        expect(w.places[r.homeId].kind).toBe('house');
      }
      expect(new Set(pop.residents.map((r) => r.id)).size).toBe(pop.residents.length);
    }
  });

  it('bounds retries and reports a GenerationError when validation keeps failing', () => {
    let calls = 0;
    const failing = () => {
      calls++;
      return ['forced failure'];
    };
    expect(() => generateWorld('doomed', { validate: failing })).toThrow(GenerationError);
    expect(calls).toBe(MAX_ATTEMPTS);
  });

  it('falls back to a later attempt when the first fails', () => {
    let calls = 0;
    const flaky = (w) => (calls++ === 0 ? ['first attempt rejected'] : validateWorld(w));
    const w = generateWorld('second-chance', { validate: flaky });
    expect(w.attempt).toBe(1);
  });

  it('treats blank seeds sensibly', () => {
    expect(generateWorld('  ').seed).toBe('neighbourhood');
  });
});
