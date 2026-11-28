import { describe, it, expect } from 'vitest';
import { Simulation } from '../src/engine/sim.js';
import { findPath, distancesFrom } from '../src/engine/graph.js';
import { DAY, hm, TICK_SECONDS, WALK_SPEED } from '../src/engine/constants.js';

const SEED = 'maple-green-421';
const MAX_STEP = WALK_SPEED * TICK_SECONDS * 1.1 + 1e-6;

/** Run until some resident is walking with a closable crossing ahead of them. */
function findWalkerWithClosableEdge(sim, minAhead = 2) {
  for (let k = 0; k < 20000; k++) {
    sim.tick();
    for (const r of sim.residents) {
      if (!r.travel || r.travel.target.kind === 'wait') continue;
      const ahead = r.travel.edges.slice(r.travel.i + minAhead).filter((e) => e && sim.graph.edges[e].closable && sim.graph.edges[e].kind === 'crossing');
      if (ahead.length) return { r, edge: ahead[0] };
    }
  }
  throw new Error('no walker found');
}

describe('closing and reopening a pedestrian connection', () => {
  it('reroutes residents whose path uses the closed segment', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    const { r, edge } = findWalkerWithClosableEdge(sim);
    const target = r.travel.target.placeId;
    const { affected } = sim.closeEdge(edge);
    expect(affected).toContain(r.id);
    expect(sim.closures.has(edge)).toBe(true);
    expect(r.travel.edges.slice(r.travel.i + 1)).not.toContain(edge);
    expect(r.travel.target.placeId).toBe(target);
    let arrived = false;
    for (let k = 0; k < 3000 && !arrived; k++) {
      sim.tick();
      if (r.travel) {
        expect(Math.hypot(r.x - r.px, r.z - r.pz)).toBeLessThanOrEqual(MAX_STEP);
        expect(r.travel.edges.slice(r.travel.i)).not.toContain(edge);
      }
      if (!r.travel && r.loc === target) arrived = true;
    }
    expect(arrived).toBe(true);
  });

  it('handles people standing on the segment when it closes', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    let r;
    let edge;
    for (let k = 0; k < 20000 && !r; k++) {
      sim.tick();
      for (const x of sim.residents) {
        const e = x.travel?.edges[x.travel.i];
        if (e && sim.graph.edges[e]?.kind === 'crossing' && x.travel.s > 1) {
          r = x;
          edge = e;
          break;
        }
      }
    }
    expect(r).toBeTruthy();
    const before = { x: r.x, z: r.z };
    sim.closeEdge(edge);
    expect(r.x).toBe(before.x);
    expect(r.z).toBe(before.z);
    const E = sim.graph.edges[edge];
    // They leave by the nearest end of the closed segment and never re-enter it.
    expect([E.a, E.b]).toContain(r.travel.pts[1].node);
    for (let k = 0; k < 3000 && r.travel; k++) {
      sim.tick();
      if (!r.travel) break;
      expect(Math.hypot(r.x - r.px, r.z - r.pz)).toBeLessThanOrEqual(MAX_STEP);
      if (r.travel.i > 0) expect(r.travel.edges.slice(r.travel.i)).not.toContain(edge);
    }
    expect(r.travel).toBeNull();
    expect(r.loc !== null || r.activity.type === 'waiting').toBe(true);
  });

  it('makes a reopened connection usable again', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    const edge = sim.closableEdges().find((e) => sim.graph.edges[e].kind === 'crossing');
    const E = sim.graph.edges[edge];
    sim.closeEdge(edge);
    const p1 = findPath(sim.graph, E.a, E.b, sim.closures);
    expect(p1 === null || !p1.edges.includes(edge)).toBe(true);
    sim.reopenEdge(edge);
    const p2 = findPath(sim.graph, E.a, E.b, sim.closures);
    expect(p2.edges).toEqual([edge]);
  });

  it('shows residents waiting when a destination is unreachable, then resumes on reopen', () => {
    const sim = Simulation.createNeighbourhood(SEED, { startTime: hm(6) });
    const school = sim.places[sim.residents.find((r) => r.role === 'student').schoolId];
    const plot = sim.world.plots.find((p) => p.id === school.id);
    const cut = sim.graph.adj[plot.sidewalkNode].map((a) => a.edge).filter((e) => sim.graph.edges[e].closable);
    for (const e of cut) sim.closeEdge(e);
    expect(findPath(sim.graph, sim.places[sim.residents[0].homeId].entrance, school.entrance, sim.closures)).toBeNull();
    sim.runUntil(hm(8, 5));
    const students = sim.residents.filter((r) => r.role === 'student');
    const waiting = students.filter((r) => r.activity.type === 'waiting');
    expect(waiting.length).toBeGreaterThan(0);
    for (const r of waiting) {
      expect(r.activity.reason).toMatch(/closed/i);
      expect(sim.residentInfo(r.id).waiting).toBe(true);
    }
    for (const e of cut) sim.reopenEdge(e);
    sim.runUntil(hm(9, 30));
    expect(students.filter((r) => r.loc === r.schoolId).length).toBe(students.length);
  });

  it('falls back to home when a leisure destination is unreachable', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    const park = sim.world.plots.find((p) => p.kind === 'park');
    const pathEdges = sim.graph.edgeOrder.filter((e) => e.startsWith(`pp_${park.id}`));
    for (const e of pathEdges) sim.closeEdge(e);
    sim.runUntil(sim.t + DAY);
    const parkVisits = sim.residents.filter((r) => r.history.some((h) => /route to .*Park|Gardens|Green/.test(h.text)));
    expect(parkVisits.length).toBeGreaterThan(0);
    expect(sim.residents.filter((r) => r.loc === park.id).length).toBe(0);
  });

  it('rejects closing non-closable connections', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    const door = sim.graph.edgeOrder.find((e) => sim.graph.edges[e].kind === 'door');
    expect(() => sim.closeEdge(door)).toThrow();
  });
});

describe('opening a shop on a vacant plot', () => {
  function bestCornerPlot(sim) {
    const grocers = sim.shopsFor('groceries');
    const grocerDist = grocers.map((g) => distancesFrom(sim.graph, g.entrance));
    let best = null;
    for (const plot of sim.vacantPlots()) {
      const d = distancesFrom(sim.graph, plot.door);
      let wins = 0;
      for (const h of sim.households) {
        const ent = sim.places[h.homeId].entrance;
        const nearest = Math.min(...grocerDist.map((gd) => gd[ent] ?? Infinity));
        if ((d[ent] ?? Infinity) < nearest) wins++;
      }
      if (!best || wins > best.wins) best = { plot, wins };
    }
    return best;
  }

  it('only allows vacant plots', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    const house = sim.world.plots.find((p) => p.kind === 'house');
    expect(() => sim.openShop(house.id, 'corner')).toThrow();
    expect(sim.vacantPlots().length).toBeGreaterThan(0);
  });

  it('connects the shop, gives it hours, and residents actually visit it', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    const { plot, wins } = bestCornerPlot(sim);
    expect(wins).toBeGreaterThan(0);
    const place = sim.openShop(plot.id, 'corner');
    expect(place.kind).toBe('shop');
    expect(place.category).toBe('groceries');
    expect(place.hours.every((h) => h && h[0] < h[1])).toBe(true);
    expect(sim.vacantPlots().find((p) => p.id === plot.id)).toBeUndefined();
    const d = distancesFrom(sim.graph, place.entrance);
    for (const h of sim.households) expect(d[sim.places[h.homeId].entrance]).toBeDefined();
    expect(sim.shopsFor('groceries').map((p) => p.id)).toContain(place.id);
    sim.runUntil(sim.t + 3 * DAY);
    const visits = sim.visitLog.filter((v) => v.placeId === place.id);
    expect(visits.length).toBeGreaterThan(0);
    for (const v of visits) expect(sim.isOpen(place, v.t)).toBe(true);
    const visitor = sim.byId[visits[0].residentId];
    expect(visitor.history.some((h) => h.text.includes(place.name))).toBe(true);
  });

  it('is not chosen while closed', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    const { plot } = bestCornerPlot(sim);
    const place = sim.openShop(plot.id, 'bakery');
    sim.runUntil(6 * DAY + hm(23));
    const sundayVisits = sim.visitLog.filter((v) => v.placeId === place.id && Math.floor(v.t / DAY) % 7 === 6);
    expect(sundayVisits.length).toBe(0);
    expect(sim.visitLog.filter((v) => v.placeId === place.id).length).toBeGreaterThan(0);
  });
});
