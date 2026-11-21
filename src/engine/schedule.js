// Daily agenda planner. Produces absolute-time agenda items for one resident and day.
// Concrete shop choice is deferred to departure time so new shops and closures count.
import { subRng } from './rng.js';
import { DAY, hm, formatClock } from './constants.js';
import { shiftFor } from './population.js';

export const ERRAND_REASONS = {
  groceries: 'Buying groceries',
  bread: 'Picking up fresh bread',
  coffee: 'Coffee and a catch-up',
  pharmacy: 'Collecting a prescription',
  hardware: 'Picking up supplies',
  books: 'Browsing for a new book',
  meat: 'Buying meat for dinner',
};

/**
 * Item: { at, activity, placeId?, category?, dwell? (s), returnTo?, reason, id }
 * activity ∈ home | work | school | commute | park | shopping
 */
export function planDay(sim, r, d) {
  const wd = d % 7;
  const base = d * DAY;
  const rng = subRng(sim.seed, 'plan', r.id, d);
  const items = [];
  const weekend = wd >= 5;
  const park = sim.parkFor(r);
  const hub = sim.hubFor(r);
  const est = (a, b) => sim.estimateTravel(a, b);
  const min = (m) => m * 60;
  let seq = 0;
  const push = (item) => {
    items.push({ id: `${r.id}-d${d}-${seq++}`, ...item, at: Math.round(item.at / 5) * 5 });
  };
  // Errand helper: picks a sensible time when at least one shop of the category is open.
  const errand = (at, category, extra = {}) => {
    const dwell = min(rng.int(...sim.dwellRange(category)));
    const open = sim.categoryOpenWindow(category, wd);
    if (!open) return false;
    const tod = at - base;
    if (tod + 300 > open[1] - dwell) return false;
    const when = Math.max(tod, open[0] + 300);
    push({ at: base + when, activity: 'shopping', category, dwell, returnTo: extra.returnTo ?? r.homeId, reason: extra.reason ?? ERRAND_REASONS[category] });
    return true;
  };
  const parkVisit = (at, dwellMin, reason) => {
    if (!park || !sim.places[park]) return;
    push({ at, activity: 'park', placeId: park, dwell: min(dwellMin), returnTo: r.homeId, reason });
  };
  const pickCategory = (options) => rng.weighted(options, (o) => o[1])[0];

  switch (r.cityJob ? 'worker' : r.role) {
    case 'worker':
    case 'teacher':
    case 'marshal': {
      const shift = shiftFor(r, wd, sim.places);
      if (shift) {
        const work = r.workplaceId;
        const travel = est(r.homeId, work);
        const depart = base + shift.start - travel - min(rng.int(3, 12));
        const wp = sim.places[work];
        const where = r.cityJob ? ` in ${sim.districtName('city')}` : '';
        push({ at: depart, activity: 'work', placeId: work, reason: `${wp.kind === 'shop' ? 'Shift' : 'Work'} at ${wp.name}${where} starts at ${formatClock(shift.start)}` });
        if (shift.end - shift.start > hm(7) && r.role === 'worker' && rng.chance(0.3 + r.traits.coffee * 0.2) && r.workplaceId && sim.places[work].category !== 'coffee') {
          errand(base + shift.start + hm(4) + min(rng.int(0, 40)), 'coffee', { returnTo: work, reason: 'Lunch break — grabbing a coffee' });
          // the return to work is automatic after dwell
        }
        const endAt = base + shift.end;
        const roll = rng.next();
        let done = false;
        if (roll < 0.45 && shift.end < hm(20)) {
          const cat = pickCategory([['groceries', 5], ['bread', shift.end < hm(14) ? 3 : 0.2], ['meat', 1.5], ['pharmacy', 0.6]]);
          done = errand(endAt + min(1), cat, { reason: `${ERRAND_REASONS[cat]} after work` });
        }
        if (!done) push({ at: endAt + min(rng.int(0, 4)), activity: 'home', placeId: r.homeId, reason: 'Shift over — heading home' });
        if (shift.end < hm(17) && rng.chance(0.25 + r.traits.park * 0.3)) parkVisit(endAt + hm(1, 15) + min(rng.int(0, 60)), rng.int(40, 80), 'Unwinding in the park after work');
      } else {
        leisureDay(r, wd, base, rng, { errand, parkVisit, pickCategory, push, min, weekend, sim });
      }
      break;
    }
    case 'commuter': {
      if (!weekend) {
        const depart = base + hm(6, 35) + min(rng.int(0, 70) + r.traits.early);
        push({ at: depart, activity: 'commute', placeId: hub, reason: 'Catching a taxi to work in the city' });
        const back = base + hm(17) + min(rng.int(0, 100));
        let done = false;
        if (rng.chance(0.4)) {
          const cat = pickCategory([['groceries', 5], ['meat', 2], ['pharmacy', 0.8], ['coffee', 0.5]]);
          done = errand(back, cat, { reason: `${ERRAND_REASONS[cat]} on the way back from the rank` });
        }
        if (!done) push({ at: back, activity: 'home', placeId: r.homeId, reason: 'Back from the city — walking home from the rank' });
      } else {
        leisureDay(r, wd, base, rng, { errand, parkVisit, pickCategory, push, min, weekend, sim });
      }
      break;
    }
    case 'student': {
      if (!r.schoolId) {
        leisureDay(r, wd, base, rng, { errand, parkVisit, pickCategory, push, min, weekend, sim });
      } else if (!weekend) {
        const start = hm(8);
        const end = r.age >= 13 ? hm(15) : hm(14, 30);
        const depart = base + start - est(r.homeId, r.schoolId) - min(rng.int(3, 16));
        push({ at: depart, activity: 'school', placeId: r.schoolId, reason: 'Lessons start at 08:00' });
        if (park && rng.chance(0.25 + r.traits.park * 0.35)) {
          push({ at: base + end + min(rng.int(0, 5)), activity: 'park', placeId: park, dwell: min(rng.int(45, 100)), returnTo: r.homeId, reason: 'Meeting friends at the park after school' });
        } else {
          push({ at: base + end + min(rng.int(0, 8)), activity: 'home', placeId: r.homeId, reason: 'School is out — heading home' });
        }
      } else if (rng.chance(0.45 + r.traits.park * 0.3)) {
        parkVisit(base + hm(10) + min(rng.int(0, 300)), rng.int(60, 150), wd === 5 ? 'Saturday kickabout at the park' : 'Sunday afternoon at the park');
      } else if (r.age >= 13 && rng.chance(0.3)) {
        errand(base + hm(11) + min(rng.int(0, 180)), rng.chance(0.5) ? 'coffee' : 'books', { reason: 'Weekend outing with friends' });
      }
      break;
    }
    case 'retiree': {
      let cursor = base + hm(8, 15) + min(rng.int(0, 60) + r.traits.early);
      if (rng.chance(0.35 + r.traits.park * 0.4)) {
        const dwell = rng.int(40, 80);
        parkVisit(cursor, dwell, 'Morning stroll in the park');
        cursor += min(dwell + 35);
      }
      if (rng.chance(0.65)) {
        const cat = pickCategory([['bread', 4], ['groceries', 3], ['pharmacy', 1.2], ['meat', 1], ['books', 0.6]]);
        if (errand(Math.max(cursor, base + hm(9, 30)) + min(rng.int(0, 70)), cat)) cursor = Math.max(cursor, base + hm(12, 30));
      }
      if (rng.chance(0.2 + r.traits.coffee * 0.4)) errand(Math.max(cursor, base + hm(14)) + min(rng.int(0, 80)), 'coffee', { reason: 'Afternoon tea with friends' });
      else if (sim.region && r.drives && rng.chance(0.22)) regionalOuting(sim, r, rng, base + hm(13, 30) + min(rng.int(0, 60)), push, wd);
      break;
    }
    case 'homemaker':
    default:
      leisureDay(r, wd, base, rng, { errand, parkVisit, pickCategory, push, min, weekend, sim });
  }
  items.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  return items;
}

/** Day trips by car to the coast or the wilderness (regional worlds only). */
function regionalOuting(sim, r, rng, at, push, wd) {
  const options = (sim.world.outings ?? [
    ['beach', 3, 'A day at the beach', [90, 180]],
    ['lake', 2, 'A walk around the lake', [40, 80]],
    ['lookout', 2, 'Hiking up to the crater lookout', [25, 45]],
    ['harbour', 1.5, 'Watching the boats at the harbour', [40, 80]],
  ]).filter(([id]) => sim.places[id]);
  if (!options.length) return false;
  const [placeId, , reason, dwell] = rng.weighted(options, (o) => o[1]);
  const act = placeId === 'lookout' || placeId === 'lake' ? 'hike' : 'outing';
  push({ at, activity: act, placeId, dwell: rng.int(...dwell) * 60, returnTo: r.homeId, reason: `${reason}${wd >= 5 ? '' : ''}` });
  return true;
}

function leisureDay(r, wd, base, rng, h) {
  const { errand, parkVisit, pickCategory, min, sim } = h;
  if (sim?.region && (r.drives || sim.world.custom) && wd >= 5 && rng.chance(0.45) && (!sim.world.custom || sim.world.outings?.length)) {
    // weekend outing first, local shopping later
    regionalOuting(sim, r, rng, base + hm(10) + min(rng.int(0, 120)), h.push, wd);
    if (rng.chance(0.4)) errand(base + hm(16) + min(rng.int(0, 60)), 'groceries', { reason: 'Weekend shop on the way home' });
    return;
  }
  let cursor = base + hm(9) + min(rng.int(0, 90));
  if (wd === 5) {
    if (rng.chance(0.75)) {
      const cat = pickCategory([['groceries', 6], ['hardware', 1.5], ['books', 1], ['meat', 2], ['bread', 2]]);
      if (errand(cursor, cat, { reason: `Saturday shop — ${ERRAND_REASONS[cat].toLowerCase()}` })) cursor += hm(1, 30);
    }
    if (rng.chance(0.35 + r.traits.park * 0.35)) parkVisit(Math.max(cursor, base + hm(13, 30)) + min(rng.int(0, 120)), rng.int(50, 120), 'Saturday afternoon in the park');
    else if (rng.chance(0.3 + r.traits.coffee * 0.3)) errand(Math.max(cursor, base + hm(11)) + min(rng.int(0, 120)), 'coffee', { reason: 'Weekend coffee' });
  } else if (wd === 6) {
    if (rng.chance(0.3 + r.traits.park * 0.4)) {
      parkVisit(base + hm(10, 30) + min(rng.int(0, 240)), rng.int(50, 120), 'Sunday walk in the park');
    }
    if (rng.chance(0.25 + r.traits.coffee * 0.3)) errand(base + hm(9, 30) + min(rng.int(0, 200)), 'coffee', { reason: 'Sunday brunch coffee' });
    else if (rng.chance(0.25)) errand(base + hm(9, 15) + min(rng.int(0, 180)), 'groceries', { reason: 'Topping up groceries before closing' });
  } else {
    if (rng.chance(0.7)) {
      const cat = pickCategory([['groceries', 5], ['bread', 3], ['pharmacy', 1], ['hardware', 0.8], ['meat', 1.5]]);
      if (errand(cursor, cat)) cursor += hm(1, 10);
    }
    if (rng.chance(0.25 + r.traits.park * 0.3)) parkVisit(Math.max(cursor, base + hm(13)) + min(rng.int(0, 150)), rng.int(40, 90), 'An afternoon walk in the park');
    else if (rng.chance(0.2 + r.traits.coffee * 0.3)) errand(Math.max(cursor, base + hm(14)) + min(rng.int(0, 100)), 'coffee');
  }
}
