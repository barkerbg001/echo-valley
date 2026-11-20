// Households, residents, roles and job assignment.
import { subRng } from './rng.js';
import { FIRST_NAMES, SURNAMES, SHOP_TYPES, PERSON_COLORS } from './catalog.js';
import { hm } from './constants.js';

export function generatePopulation(world) {
  const rng = subRng(world.seed, 'population', world.attempt);
  const PFX = world.prefix ?? '';
  const houses = world.plots.filter((p) => p.kind === 'house').sort((a, b) => (a.id < b.id ? -1 : 1));
  const H = houses.length;
  const P = Math.max(30, Math.min(60, Math.round(H * rng.float(1.6, 1.95))));
  const sizes = houses.map(() => 1);
  let extra = Math.max(0, P - H);
  let guard = 0;
  while (extra > 0 && guard++ < 10000) {
    const k = rng.int(0, H - 1);
    if (sizes[k] < 5) {
      sizes[k]++;
      extra--;
    }
  }

  const usedNames = new Set();
  const surnames = rng.shuffle(SURNAMES);
  const households = [];
  const residents = [];
  let rid = 0;
  houses.forEach((house, k) => {
    const surname = surnames[k % surnames.length];
    const hh = { id: `${PFX}h${k}`, surname, homeId: house.id, members: [] };
    const size = sizes[k];
    const comp = [];
    if (size === 1) comp.push(rng.chance(0.4) ? 'senior' : 'adult');
    else if (size === 2) {
      const r = rng.next();
      if (r < 0.3) comp.push('senior', 'senior');
      else if (r < 0.45) comp.push('adult', 'child');
      else comp.push('adult', 'adult');
    } else {
      comp.push('adult', 'adult');
      for (let c = 2; c < size; c++) comp.push(c === 4 && rng.chance(0.5) ? 'senior' : 'child');
    }
    for (const kind of comp) {
      let first;
      let tries = 0;
      do first = rng.pick(FIRST_NAMES);
      while ((usedNames.has(`${first} ${surname}`) || (tries < 6 && usedNames.has(first))) && tries++ < 40);
      usedNames.add(first);
      usedNames.add(`${first} ${surname}`);
      const age = kind === 'senior' ? rng.int(66, 88) : kind === 'child' ? rng.int(6, 17) : rng.int(22, 63);
      const r = {
        id: `${PFX}r${rid++}`,
        first, surname, name: `${first} ${surname}`,
        age, householdId: hh.id, homeId: house.id,
        role: kind === 'senior' ? 'retiree' : kind === 'child' ? 'student' : 'unassigned',
        workplaceId: null, schoolId: null, shift: null,
        traits: { park: rng.float(0, 1), coffee: rng.float(0, 1), early: rng.int(-10, 10), walkJitter: rng.float(0.92, 1.08) },
      };
      hh.members.push(r.id);
      residents.push(r);
    }
    households.push(hh);
  });

  // Jobs
  const school = world.plots.find((p) => p.kind === 'school');
  const hub = world.plots.find((p) => p.kind === 'hub');
  const students = residents.filter((r) => r.role === 'student');
  for (const s of students) s.schoolId = school.id;
  const jobs = [];
  const shops = world.plots.filter((p) => p.kind === 'shop').sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const s of shops) {
    const staff = Math.max(1, SHOP_TYPES[s.shopType].staff);
    for (let k = 0; k < staff; k++) jobs.push({ placeId: s.id, role: 'worker', shift: staff > 1 ? (k === 0 ? 'early' : 'late') : 'full', offDay: k });
  }
  const teacherCount = Math.min(5, 2 + Math.ceil(students.length / 8));
  for (let k = 0; k < teacherCount; k++) jobs.push({ placeId: school.id, role: 'teacher', shift: 'school' });
  jobs.push({ placeId: hub.id, role: 'marshal', shift: 'early' });
  jobs.push({ placeId: hub.id, role: 'marshal', shift: 'night' });

  // Fill priority: marshals, one teacher, one per shop, then the rest.
  const priority = [
    ...jobs.filter((j) => j.role === 'marshal'),
    ...jobs.filter((j) => j.role === 'teacher').slice(0, 1),
    ...jobs.filter((j) => j.role === 'worker' && j.shift !== 'late'),
    ...jobs.filter((j) => j.role === 'teacher').slice(1),
    ...jobs.filter((j) => j.role === 'worker' && j.shift === 'late'),
  ];
  const adults = rng.shuffle(residents.filter((r) => r.role === 'unassigned'));
  const fillCount = Math.min(priority.length, Math.ceil(adults.length * 0.6));
  for (let k = 0; k < adults.length; k++) {
    const a = adults[k];
    if (k < fillCount) {
      const job = priority[k];
      a.role = job.role;
      a.workplaceId = job.placeId;
      a.shift = { kind: job.shift, offDay: job.offDay ?? 0 };
    } else {
      a.role = rng.chance(0.68) ? 'commuter' : 'homemaker';
      if (a.role === 'commuter') a.workplaceId = hub.id;
    }
  }
  // Guarantee at least one retiree and one student for routine variety.
  if (!residents.some((r) => r.role === 'retiree')) {
    const cand = residents.filter((r) => r.role === 'homemaker' || r.role === 'commuter').sort((a, b) => b.age - a.age)[0];
    if (cand) {
      cand.role = 'retiree';
      cand.age = Math.max(cand.age, 67);
      cand.workplaceId = null;
    }
  }
  if (!residents.some((r) => r.role === 'student')) {
    const cand = residents.find((r) => r.role === 'homemaker') ?? residents.find((r) => r.role === 'commuter');
    if (cand) {
      cand.role = 'student';
      cand.age = 17;
      cand.workplaceId = null;
      cand.schoolId = school.id;
    }
  }
  for (const r of residents) r.color = PERSON_COLORS[r.role] ?? '#777';
  return { households, residents };
}

/**
 * Shift window for a resident on a weekday, in seconds from that day's midnight.
 * `end` may exceed 24h for overnight shifts. Returns null for a day off.
 */
export function shiftFor(r, wd, places) {
  if (!r.shift) return null;
  const k = r.shift.kind;
  if (k === 'office') {
    const h = places[r.workplaceId]?.hours?.[wd];
    return h ? { start: h[0] + (r.traits.early ?? 0) * 60, end: h[1] } : null;
  }
  if (r.role === 'teacher') return wd < 5 ? { start: hm(7, 30) + r.traits.early * 30, end: hm(15, 30) } : null;
  if (r.role === 'marshal') {
    if (k === 'early') return wd < 6 ? { start: hm(5, 30), end: hm(14) } : null;
    // night shift Sunday–Thursday nights
    return wd === 6 || wd < 4 ? { start: hm(21, 30), end: hm(30) } : null;
  }
  const place = places[r.workplaceId];
  if (!place?.hours) return null;
  const hours = place.hours[wd];
  if (!hours) return null;
  const openDays = place.hours.filter(Boolean).length;
  if (openDays >= 6) {
    const off = (r.shift.offDay * 3 + 6) % 7; // Sun for early staff, Wed for late staff
    if (wd === off) return null;
  }
  const [open, close] = hours;
  const mid = Math.round((open + close) / 2 / 900) * 900;
  if (k === 'early') return { start: open - 20 * 60, end: Math.min(close, mid + 1800) };
  if (k === 'late') return { start: mid, end: close + 15 * 60 };
  return { start: open - 20 * 60, end: close + 10 * 60 };
}

/**
 * Regional population: each neighbourhood keeps its own households, school and local jobs;
 * residents who "commute to the city" now get real city workplaces, and some households own a car.
 */
export function generateRegionPopulation(world) {
  const households = [];
  const residents = [];
  for (const d of world.districts.filter((x) => x.kind === 'suburb')) {
    const pop = generatePopulation(d.world);
    for (const hh of pop.households) {
      hh.districtId = d.id;
      households.push(hh);
    }
    for (const r of pop.residents) {
      r.districtId = d.id;
      residents.push(r);
    }
  }
  const rng = subRng(world.seed, 'region-jobs', world.attempt);
  const city = world.districts.find((d) => d.kind === 'city').world;
  const slots = [];
  const cityShops = city.plots.filter((p) => p.kind === 'shop').sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const s of cityShops) {
    const staff = Math.max(1, SHOP_TYPES[s.shopType].staff);
    for (let k = 0; k < staff; k++) slots.push({ placeId: s.id, role: 'worker', shift: { kind: staff > 1 ? (k === 0 ? 'early' : 'late') : 'full', offDay: k } });
  }
  const civic = city.plots.find((p) => p.kind === 'civic');
  slots.push({ placeId: civic.id, role: 'commuter', shift: { kind: 'office' } });
  const offices = city.plots.filter((p) => p.kind === 'office').sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const o of rng.shuffle(offices)) for (let k = 0; k < rng.int(1, 3); k++) slots.push({ placeId: o.id, role: 'commuter', shift: { kind: 'office' } });
  const commuters = residents.filter((r) => r.role === 'commuter').sort((a, b) => (a.id < b.id ? -1 : 1));
  // interleave the two neighbourhoods so both send people to city shops
  const ordered = rng.shuffle(commuters);
  ordered.forEach((r, k) => {
    const slot = k < slots.length ? slots[k] : { ...slots[slots.length - 1 - (k % Math.max(1, offices.length))] };
    r.role = slot.role;
    r.workplaceId = slot.placeId;
    r.shift = { ...slot.shift };
    r.cityJob = true;
    r.color = PERSON_COLORS[r.role] ?? r.color;
  });
  // Car ownership: commuting households usually have one; the car has one designated driver.
  const byId = Object.fromEntries(residents.map((r) => [r.id, r]));
  for (const hh of households) {
    const adults = hh.members.map((m) => byId[m]).filter((r) => r.age >= 18);
    if (!adults.length) continue;
    const commuter = adults.find((r) => r.cityJob);
    const p = commuter ? 0.72 : adults.some((r) => r.role === 'retiree' || r.role === 'homemaker') ? 0.5 : 0.35;
    if (!rng.chance(p)) continue;
    const owner = commuter ?? adults.find((r) => r.role === 'retiree' || r.role === 'homemaker') ?? adults[0];
    hh.carOwner = owner.id;
    owner.drives = true;
  }
  return { households, residents };
}
