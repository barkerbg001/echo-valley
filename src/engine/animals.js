// Wildlife: small groups of animals that graze, move together, rest, shelter from rain and
// flee eruptions. Land animals only ever target (and cross) suitable land.
import { subRng } from './rng.js';
import { heightAt, GRID_N, cellX, toCell, idx } from './terrain.js';
import { TICK_SECONDS, timeOfDay } from './constants.js';

export const SPECIES = {
  deer: { label: 'Red deer', plural: 'Red deer herd', habitat: 'grass', speed: 1.5, flee: 4, group: [4, 7], color: '#8b5a2b', size: 1, names: ['Bramble', 'Hazel', 'Rusty', 'Fern', 'Dapple', 'Thistle', 'Acorn'] },
  rabbit: { label: 'Rabbit', plural: 'Rabbit family', habitat: 'forest-edge', speed: 1.1, flee: 3, group: [3, 5], color: '#b9a48a', size: 0.35, names: ['Clover', 'Pip', 'Nutmeg', 'Bramble', 'Juniper'] },
  goat: { label: 'Wild goat', plural: 'Wild goat band', habitat: 'hills', speed: 1.2, flee: 3, group: [3, 5], color: '#e9e2d0', size: 0.7, names: ['Flint', 'Scree', 'Billy', 'Nanny', 'Crag'] },
  gull: { label: 'Herring gull', plural: 'Gull flock', habitat: 'coast', speed: 6, flee: 8, group: [6, 9], color: '#f4f4f0', size: 0.4, flies: true, names: ['Skerry', 'Brine', 'Salty', 'Spray', 'Gale', 'Pebble', 'Kelp', 'Shingle', 'Drift'] },
};

const GROUPS = [['deer', 3], ['rabbit', 3], ['goat', 1], ['gull', 2]];

function cellCenter(k) {
  const i = k % GRID_N;
  return { x: cellX(i), z: cellX((k - i) / GRID_N) };
}

export const animalMethods = {
  initAnimals() {
    this.animals = [];
    if (!this.region) return;
    const w = this.world;
    const rng = subRng(this.seed, 'animals');
    let n = 0;
    for (const [sp, count] of w.animalGroups ?? GROUPS) {
      const meta = SPECIES[sp];
      const pool = this.habitatPool(sp);
      if (!pool.length) continue;
      for (let c = 0; c < count; c++) {
        const home = cellCenter(rng.pick(pool));
        const size = rng.int(meta.group[0], meta.group[1]);
        const members = [];
        for (let m = 0; m < size; m++) {
          const a = (m / size) * Math.PI * 2 + rng.float(-0.4, 0.4);
          const r = m === 0 ? 0 : rng.float(1.5, 4) * (meta.flies ? 1.6 : 1);
          members.push({ id: `${sp}-${c}-${m}`, name: meta.names[(m + c) % meta.names.length], ox: Math.cos(a) * r, oz: Math.sin(a) * r });
        }
        this.animals.push({
          id: `a${n++}`, species: sp, home, x: home.x, z: home.z, px: home.x, pz: home.z, y: 0,
          members, activity: 'grazing', reason: initialReason(sp), target: null, until: this.t + rng.int(5, 30) * 60, decisions: 0, heading: 0,
        });
      }
    }
    void w;
  },

  habitatPool(sp) {
    const h = this.world.habitats;
    if (h.bySpecies) return h.bySpecies[sp] ?? [];
    if (sp === 'deer') return h.grass;
    if (sp === 'goat') return h.grass.filter((k) => this.world.terrain.heights[k] > 30 || this.world.biome[k] === this.world.BIOME.hills).concat(h.grass.length ? [] : []);
    if (sp === 'rabbit') return h.forest.filter((k) => this.nearBiome(k, 'grass'));
    if (sp === 'gull') return h.coast;
    return [];
  },

  nearBiome(k, kind) {
    const B = this.world.BIOME;
    const want = kind === 'grass' ? [B.grass, B.hills] : [B.forest];
    const i = k % GRID_N;
    const j = (k - i) / GRID_N;
    for (let dj = -3; dj <= 3; dj += 3) for (let di = -3; di <= 3; di += 3) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= GRID_N || nj >= GRID_N) continue;
      if (want.includes(this.world.biome[idx(ni, nj)])) return true;
    }
    return false;
  },

  /** Is (x,z) acceptable ground for this species? */
  animalOk(sp, x, z) {
    const w = this.world;
    const k = idx(toCell(x), toCell(z));
    if (k < 0 || k >= w.biome.length) return false;
    const b = w.biome[k];
    const B = w.BIOME;
    if (SPECIES[sp].flies) return b === B.beach || b === B.sea || b === B.grass;
    if (b === B.sea || b === B.water || b === B.urban || b === B.beach) return false;
    if (b === B.volcanic && sp !== 'goat') return false;
    return heightAt(w.terrain, x, z) > 0.8;
  },

  segmentOk(sp, a, b) {
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(L / 8));
    for (let k = 0; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const z = a.z + ((b.z - a.z) * k) / n;
      if (!this.animalOk(sp, x, z)) return false;
    }
    return true;
  },

  pickTarget(g, pool, rng, near, maxDist, prefer = null) {
    if (!pool?.length) return null;
    for (let k = 0; k < 10; k++) {
      const c = cellCenter(pool[Math.floor(rng.next() * pool.length)]);
      const d = Math.hypot(c.x - near.x, c.z - near.z);
      if (d > maxDist) continue;
      if (prefer && !prefer(c)) continue;
      if (this.segmentOk(g.species, g, c)) return c;
    }
    return null;
  },

  updateAnimals() {
    for (const g of this.animals) {
      g.px = g.x;
      g.pz = g.z;
      const meta = SPECIES[g.species];
      const wx = this.weather ? this.weather.at(g.x, g.z, this.t).state : 'clear';
      const v = this.volcanoState?.status ?? 'quiet';
      const dv = this.world.volcano ? Math.hypot(g.x - this.world.volcano.x, g.z - this.world.volcano.z) : Infinity;
      const hour = timeOfDay(this.t) / 3600;
      const danger = v === 'active' && dv < 520;
      const wet = !meta.flies ? wx === 'rain' || wx === 'storm' : wx === 'storm';
      // urgent re-decisions
      if (danger && g.activity !== 'fleeing') g.until = this.t;
      if (wet && !['sheltering', 'fleeing'].includes(g.activity)) g.until = this.t;
      if (this.t >= g.until && !g.target) this.decideAnimal(g, { danger, wet, hour, wx });
      if (g.target) {
        const speed = (g.activity === 'fleeing' ? meta.flee : meta.speed) * TICK_SECONDS;
        const dx = g.target.x - g.x;
        const dz = g.target.z - g.z;
        const L = Math.hypot(dx, dz);
        if (L <= speed) {
          g.x = g.target.x;
          g.z = g.target.z;
          g.target = null;
          this.arriveAnimal(g, { danger, wet, hour });
        } else {
          g.x += (dx / L) * speed;
          g.z += (dz / L) * speed;
          g.heading = Math.atan2(dx, dz);
        }
      }
    }
  },

  decideAnimal(g, ctx) {
    const meta = SPECIES[g.species];
    const rng = subRng(this.seed, 'animal', g.id, g.decisions++);
    const w = this.world;
    const minutes = (a, b) => rng.int(a, b) * 60;
    if (ctx.danger && w.volcano) {
      const away = (c) => Math.hypot(c.x - w.volcano.x, c.z - w.volcano.z) > Math.hypot(g.x - w.volcano.x, g.z - w.volcano.z) + 120;
      const t = this.pickTarget(g, this.habitatPool(g.species), rng, g, 500, away);
      if (t) {
        g.target = t;
        g.activity = 'fleeing';
        g.reason = `Fleeing the eruption on ${w.volcano.name}`;
        return;
      }
    }
    if (ctx.wet) {
      if (meta.flies) {
        const t = this.pickTarget(g, w.habitats.coast, rng, g, 600);
        g.target = t;
        g.activity = 'sheltering';
        g.reason = 'Riding out the storm on the sand';
        if (!t) g.until = this.t + 600;
        return;
      }
      const t = this.pickTarget(g, w.habitats.forest, rng, g, 280);
      g.activity = 'sheltering';
      g.reason = `Sheltering under the trees from the ${ctx.wx}`;
      if (t) g.target = t;
      else g.until = this.t + 900;
      return;
    }
    if (ctx.hour >= 21.5 || ctx.hour < 5.5) {
      g.activity = 'resting';
      g.reason = meta.flies ? 'Roosting for the night' : 'Bedded down for the night';
      g.until = this.t + minutes(40, 90);
      return;
    }
    if (g.activity === 'grazing' || g.activity === 'resting' || g.activity === 'sheltering' || g.activity === 'fleeing') {
      const pool = this.habitatPool(g.species);
      const t = this.pickTarget(g, pool, rng, g.home, meta.flies ? 400 : 240);
      if (t) {
        g.target = t;
        g.activity = meta.flies ? 'flying' : 'moving';
        g.reason = meta.flies ? 'Wheeling along the shore looking for food' : `Moving together to fresh ${g.species === 'rabbit' ? 'clover' : 'grazing'}`;
        return;
      }
    }
    g.activity = 'grazing';
    g.reason = initialReason(g.species);
    g.until = this.t + minutes(15, 45);
  },

  arriveAnimal(g, ctx) {
    const meta = SPECIES[g.species];
    const rng = subRng(this.seed, 'animal-arrive', g.id, g.decisions);
    if (g.activity === 'sheltering') {
      g.reason = meta.flies ? 'Hunkered down on the beach until the storm passes' : 'Sheltering under the trees until the rain passes';
      g.until = this.t + rng.int(10, 25) * 60;
      return;
    }
    if (g.activity === 'fleeing') {
      g.activity = 'resting';
      g.reason = 'Keeping clear of the volcano';
      g.until = this.t + rng.int(30, 60) * 60;
      return;
    }
    g.activity = meta.flies ? 'feeding' : 'grazing';
    g.reason = initialReason(g.species);
    g.until = this.t + rng.int(15, 45) * 60;
    void ctx;
  },

  animalInfo(id, memberId = null) {
    const g = this.animals.find((a) => a.id === id);
    if (!g) return null;
    const meta = SPECIES[g.species];
    const member = memberId ? g.members.find((m) => m.id === memberId) : null;
    const wx = this.weather ? this.weather.at(g.x, g.z, this.t).state : 'clear';
    return {
      id: g.id, species: g.species, label: meta.label, groupLabel: meta.plural, size: g.members.length,
      member: member ? { id: member.id, name: member.name } : null,
      activity: g.activity, reason: g.reason, habitat: meta.habitat, weather: wx,
      members: g.members.map((m) => ({ id: m.id, name: m.name })),
      target: g.target ? { x: g.target.x, z: g.target.z } : null,
    };
  },
};

function initialReason(sp) {
  return {
    deer: 'Grazing on the open grassland',
    rabbit: 'Nibbling clover at the forest edge',
    goat: 'Picking at shrubs on the high slopes',
    gull: 'Feeding along the tideline',
  }[sp];
}
