import { describe, it, expect } from 'vitest';
import { Simulation } from '../src/engine/sim.js';
import { DAY, WEEK, hm, TICK_SECONDS, WALK_SPEED, weekday, timeOfDay } from '../src/engine/constants.js';

const SEED = 'maple-green-421';

function withArrivalLog(sim) {
  const log = [];
  const orig = sim.arrive.bind(sim);
  sim.arrive = (r) => {
    const target = r.travel.target;
    const before = r.history.length;
    orig(r);
    log.push({ t: sim.t, id: r.id, placeId: target.placeId, activity: target.activity, kind: target.kind, ok: r.loc === target.placeId, histLen: before });
  };
  return log;
}

describe('schedules', () => {
  it('sends students to school and commuters to the city on a weekday', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    sim.runUntil(hm(10)); // Monday 10:00
    const students = sim.residents.filter((r) => r.role === 'student');
    const atSchool = students.filter((r) => r.loc === r.schoolId && r.activity.type === 'school');
    expect(atSchool.length).toBe(students.length);
    const commuters = sim.residents.filter((r) => r.role === 'commuter');
    expect(commuters.every((r) => r.activity.type === 'commute')).toBe(true);
    const teachers = sim.residents.filter((r) => r.role === 'teacher');
    expect(teachers.every((r) => r.loc === r.workplaceId)).toBe(true);
  });

  it('staggers departure times', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    const departures = sim.residents.flatMap((r) => r.agenda.filter((a) => a.at < DAY && ['school', 'commute', 'work'].includes(a.activity)).map((a) => a.at));
    expect(new Set(departures).size).toBeGreaterThan(departures.length * 0.6);
  });

  it('keeps the school empty and shops busy at the weekend', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    sim.runUntil(5 * DAY + hm(10, 30)); // Saturday 10:30
    expect(weekday(sim.t)).toBe(5);
    expect(sim.residents.filter((r) => r.activity.type === 'school').length).toBe(0);
    expect(sim.residents.filter((r) => r.activity.type === 'commute').length).toBe(0);
    const sat = sim.residents.filter((r) => r.plan.some((p) => p.at >= 5 * DAY && (p.activity === 'shopping' || p.activity === 'park')));
    expect(sat.length).toBeGreaterThan(10);
  });

  it('only completes shop visits during opening hours', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    const log = withArrivalLog(sim);
    sim.runUntil(WEEK);
    const shopVisits = log.filter((a) => a.activity === 'shopping' && a.ok);
    expect(shopVisits.length).toBeGreaterThan(50);
    for (const v of shopVisits) expect(sim.isOpen(sim.places[v.placeId], v.t)).toBe(true);
  });

  it('handles night shifts across midnight', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    const night = sim.residents.find((r) => r.role === 'marshal' && r.shift.kind === 'night');
    expect(night).toBeTruthy();
    sim.runUntil(hm(23)); // Monday 23:00
    expect(night.loc).toBe(night.workplaceId);
    sim.runUntil(DAY + hm(2)); // Tuesday 02:00 — still on shift after midnight
    expect(night.loc).toBe(night.workplaceId);
    expect(night.activity.type).toBe('work');
    sim.runUntil(DAY + hm(7, 30));
    expect(night.loc).toBe(night.homeId);
    expect(night.activity.type).toBe('home');
  });

  it('runs a full week without invalid positions, duplicate arrivals or missed transitions', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    const log = withArrivalLog(sim);
    const maxStep = WALK_SPEED * TICK_SECONDS * 1.1 + 1e-6;
    let jumps = 0;
    let lastDay = 0;
    while (sim.t < WEEK + hm(6)) {
      sim.tick();
      for (const r of sim.residents) {
        if (!Number.isFinite(r.x) || !Number.isFinite(r.z)) throw new Error(`invalid position for ${r.id}`);
        if (r.travel && Math.hypot(r.x - r.px, r.z - r.pz) > maxStep) jumps++;
        // Every overdue agenda item has been taken
        if (r.agenda.length && r.agenda[0].at <= sim.t) throw new Error('missed transition');
      }
      const d = Math.floor(sim.t / DAY);
      if (d !== lastDay) {
        lastDay = d;
        // at each midnight nearly everybody is home
        const night = sim.residents.filter((r) => r.role !== 'marshal');
        const home = night.filter((r) => r.loc === r.homeId).length;
        expect(home / night.length).toBeGreaterThan(0.9);
      }
    }
    expect(jumps).toBe(0);
    // No duplicate arrivals for the same trip (same resident & tick)
    const keys = log.map((a) => `${a.id}@${a.t}`);
    const dupes = keys.length - new Set(keys).size;
    expect(dupes).toBeLessThanOrEqual(log.filter((a) => !a.ok).length);
    // Visited every day type: weekdays had school, weekend had none
    expect(log.some((a) => a.activity === 'school' && weekday(a.t) < 5)).toBe(true);
    expect(log.some((a) => a.activity === 'school' && weekday(a.t) >= 5)).toBe(false);
    expect(log.some((a) => a.activity === 'park' && weekday(a.t) === 6)).toBe(true);
  });

  it('positions walkers on sidewalks/crossings, never in the road', () => {
    const sim = Simulation.createNeighbourhood(SEED);
    const blocks = sim.world.blocks;
    const onCrossing = (r) => {
      const e = r.travel?.edges[r.travel.i];
      return e && sim.graph.edges[e]?.kind === 'crossing';
    };
    for (let k = 0; k < 4000; k++) {
      sim.tick();
      if (k % 10) continue;
      for (const r of sim.residents) {
        if (!r.travel || onCrossing(r)) continue;
        const inside = blocks.some((b) => r.x >= b.x0 - 0.01 && r.x <= b.x1 + 0.01 && r.z >= b.z0 - 0.01 && r.z <= b.z1 + 0.01);
        expect(inside).toBe(true);
      }
    }
  });
});

describe('playback speed independence', () => {
  it('produces identical state for equal elapsed time at different speeds', () => {
    const a = Simulation.createNeighbourhood(SEED);
    const b = Simulation.createNeighbourhood(SEED);
    const c = Simulation.createNeighbourhood(SEED);
    const total = 6 * 3600; // six game hours
    // 1x at 60 fps: 1 game second per frame
    for (let s = 0; s < total; s += 1) a.advance(1);
    // 60x at 30 fps: 120 game seconds per frame
    for (let s = 0; s < total; s += 120) b.advance(120);
    // irregular frame times
    let left = total;
    let k = 0;
    while (left > 0) {
      const dt = Math.min(left, [0.7, 13.3, 4.1, 250][k++ % 4]);
      c.advance(dt);
      left -= dt;
    }
    c.advance(1e-6);
    expect(a.t).toBe(b.t);
    expect(c.t).toBe(a.t);
    const strip = (sim) => JSON.stringify({ ...sim.serialize(), acc: 0 });
    expect(strip(b)).toEqual(strip(a));
    expect(strip(c)).toEqual(strip(a));
  });

  it('time of day helper is consistent', () => {
    expect(timeOfDay(DAY + 5)).toBe(5);
  });
});
