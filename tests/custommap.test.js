import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  createMapDoc, buildCustomWorld, generateCustomPopulation, addPath, addBuilding, moveBuilding, removePath, checkSegment, checkBuilding, snapPoint,
  brushTerrain, paintCells, docHash, cloneDoc, docHeight, docStartTime, stampVolcano, TEMPLATES, DRIVE_FAR,
} from '../src/engine/custommap.js';
import { EditHistory } from '../src/engine/history.js';
import { validateMap, previewSeaLevel, commuteReport } from '../src/engine/mapcheck.js';
import { encodeMap, decodeMap, MapFileError, encodeWorld, decodeWorld, MAX_FILE_BYTES, fileKind } from '../src/engine/mapfile.js';
import { Simulation } from '../src/engine/sim.js';
import { findPath, component } from '../src/engine/graph.js';
import { saveGame } from '../src/persistence/saveStore.js';
import * as lib from '../src/persistence/library.js';

/** A flat blank map with two short, separate roads: a home on one, a workplace on the other. */
function splitTown() {
  const doc = createMapDoc({ template: 'blank', seed: 'split', name: 'Split' });
  addPath(doc, 'road', [{ x: -300, z: 0 }, { x: -100, z: 0 }], 'West Road');
  addPath(doc, 'road', [{ x: 100, z: 0 }, { x: 300, z: 0 }], 'East Road');
  const home = addBuilding(doc, { kind: 'house', x: -250, z: 20, rot: 2 });
  const work = addBuilding(doc, { kind: 'office', x: 250, z: 20, rot: 2, name: 'Far Works' });
  return { doc, home, work };
}

describe('map templates and determinism', () => {
  it('builds the same map for the same seed, and a different one for another seed', () => {
    for (const t of TEMPLATES) {
      const a = createMapDoc({ template: t.id, seed: 'tidewater-7' });
      const b = createMapDoc({ template: t.id, seed: 'tidewater-7' });
      expect(docHash(a)).toBe(docHash(b));
      if (t.id !== 'blank') expect(docHash(createMapDoc({ template: t.id, seed: 'other' }))).not.toBe(docHash(a));
    }
  });

  it('starter towns are connected, populated and alive', () => {
    for (const template of ['coastal', 'valley', 'island']) {
      const doc = createMapDoc({ template, seed: 'tidewater-7' });
      const world = buildCustomWorld(doc);
      expect(doc.buildings.filter((b) => b.kind === 'house').length).toBeGreaterThan(8);
      expect(validateMap(doc, world).filter((i) => i.level === 'error')).toEqual([]);
      const pop = generateCustomPopulation(world);
      expect(pop.residents.length).toBeGreaterThan(15);
      expect(pop.residents.some((r) => r.workplaceId)).toBe(true);
      const sim = Simulation.fromWorld(world, pop, { startTime: docStartTime(doc), warm: false });
      sim.runTicks(6 * 1800);
      expect(Object.values(sim.stats.arrivals).reduce((a, b) => a + b, 0)).toBeGreaterThan(10);
      expect(world.boatRoute.length).toBeGreaterThanOrEqual(2);
      expect(sim.animals.length).toBeGreaterThan(0);
      if (template === 'island') expect(world.volcano).toBeTruthy();
      else expect(sim.volcano).toBeNull();
    }
  });

  it('respects the region size and population density settings', () => {
    const small = createMapDoc({ template: 'coastal', seed: 's', size: 800 });
    expect(docHeight(small, 700, 700)).toBeLessThan(0);
    expect(docHeight(small, -700, 0)).toBeLessThan(0);
    const count = (density) => generateCustomPopulation(buildCustomWorld(createMapDoc({ template: 'coastal', seed: 's', density }))).residents.length;
    expect(count(1.6)).toBeGreaterThan(count(0.6));
  });
});

describe('edit history', () => {
  it('treats a whole brush stroke as one undoable operation', () => {
    const doc = createMapDoc({ template: 'blank', seed: 'h' });
    const h = new EditHistory();
    const before = docHash(doc);
    const touch = h.begin(doc, 'Raise terrain');
    for (let k = 0; k < 12; k++) brushTerrain(doc, 'raise', k * 8, 0, 40, 2, touch);
    expect(h.commit(doc)).toBe(true);
    const after = docHash(doc);
    expect(after).not.toBe(before);
    expect(docHeight(doc, 40, 0)).toBeGreaterThan(8);
    expect(h.undoStack.length).toBe(1);
    expect(h.undo(doc)).toBe('Raise terrain');
    expect(docHash(doc)).toBe(before);
    expect(h.redo(doc)).toBe('Raise terrain');
    expect(docHash(doc)).toBe(after);
  });

  it('undoes and redoes placements, roads and paint in order, and clears redo on a new edit', () => {
    const doc = createMapDoc({ template: 'blank', seed: 'h2' });
    const h = new EditHistory();
    const states = [docHash(doc)];
    h.run(doc, 'Draw road', () => addPath(doc, 'road', [{ x: -200, z: 0 }, { x: 200, z: 0 }]));
    states.push(docHash(doc));
    h.run(doc, 'Place home', (touch) => {
      for (let k = 0; k < doc.heights.length; k++) touch('heights', k);
      addBuilding(doc, { kind: 'house', x: 0, z: 20, rot: 2 });
    });
    states.push(docHash(doc));
    h.run(doc, 'Paint forest', (touch) => paintCells(doc, 'biome', 3, 300, 300, 60, touch));
    states.push(docHash(doc));
    expect(h.undoStack.map((o) => o.label)).toEqual(['Draw road', 'Place home', 'Paint forest']);
    h.undo(doc);
    expect(docHash(doc)).toBe(states[2]);
    h.undo(doc);
    expect(docHash(doc)).toBe(states[1]);
    expect(doc.buildings.length).toBe(0);
    h.redo(doc);
    expect(docHash(doc)).toBe(states[2]);
    expect(doc.buildings.length).toBe(1);
    h.run(doc, 'Draw trail', () => addPath(doc, 'trail', [{ x: 0, z: 100 }, { x: 0, z: 300 }]));
    expect(h.canRedo).toBe(false);
    while (h.canUndo) h.undo(doc);
    expect(docHash(doc)).toBe(states[0]);
  });

  it('leaves the map untouched when an edit fails or changes nothing', () => {
    const doc = createMapDoc({ template: 'blank', seed: 'h3' });
    const h = new EditHistory();
    const before = docHash(doc);
    expect(() => h.run(doc, 'Bad road', () => addPath(doc, 'road', [{ x: 0, z: 0 }, { x: 790, z: 0 }]))).toThrow(/dry land|Outside/);
    expect(docHash(doc)).toBe(before);
    h.begin(doc, 'Nothing');
    expect(h.commit(doc)).toBe(false);
    expect(h.canUndo).toBe(false);
  });
});

describe('navigation graph rebuilds from edits', () => {
  it('rebuilds roads, junctions and entrances after each edit', () => {
    const doc = createMapDoc({ template: 'blank', seed: 'nav' });
    addPath(doc, 'road', [{ x: -200, z: 0 }, { x: 200, z: 0 }], 'Main');
    const home = addBuilding(doc, { kind: 'house', x: -100, z: 20, rot: 2 });
    let w = buildCustomWorld(doc);
    expect(w.info.buildings[home.id].attached).toBe(true);
    expect(w.parking.homeSpot[home.id]).toBeTruthy();
    expect(w.roads.edgeOrder.length).toBe(2); // the road is split at the home's driveway
    // a crossing road gets a real junction
    const res = addPath(doc, 'road', [{ x: 0, z: -150 }, { x: 0, z: 150 }], 'Cross');
    expect(res.junctions).toBe(1);
    w = buildCustomWorld(doc);
    const junction = w.roads.nodeOrder.find((id) => w.roads.adj[id].length === 4);
    expect(junction).toBeTruthy();
    expect(findPath(w.roads, w.parking.spots[w.parking.homeSpot[home.id]].roadNode, doc.paths[1].nodes[0])).toBeTruthy();
    // moving the home away from every road removes its entrance connection; moving it back restores it
    moveBuilding(doc, home.id, -100, 300);
    w = buildCustomWorld(doc);
    expect(w.info.buildings[home.id].attached).toBe(false);
    expect(validateMap(doc, w).some((i) => i.id === `access:${home.id}`)).toBe(true);
    moveBuilding(doc, home.id, 100, -20, 0);
    w = buildCustomWorld(doc);
    expect(w.info.buildings[home.id].attached).toBe(true);
    // removing the road removes its graph edges
    removePath(doc, doc.paths[1].id);
    w = buildCustomWorld(doc);
    expect(w.roads.nodeOrder.every((id) => w.roads.adj[id].length <= 2)).toBe(true);
  });

  it('snaps to junctions and paths, and explains invalid placement', () => {
    const doc = createMapDoc({ template: 'blank', seed: 'snap' });
    addPath(doc, 'road', [{ x: -200, z: 0 }, { x: 200, z: 0 }]);
    expect(snapPoint(doc, 197, 3).type).toBe('node');
    expect(snapPoint(doc, 50, 4).type).toBe('segment');
    expect(snapPoint(doc, 50, 60)).toBeNull();
    const t = addPath(doc, 'sidewalk', [{ x: 50, z: 4 }, { x: 50, z: 120 }]);
    const w = buildCustomWorld(doc);
    expect(component(w.graph, w.graph.nodeOrder[0]).size).toBe(w.graph.nodeOrder.length); // one network
    expect(t.junctions).toBe(0);
    expect(checkSegment(doc, { x: 0, z: 0 }, { x: 2, z: 0 }).ok).toBe(false);
    expect(checkBuilding(doc, { kind: 'house', x: 0, z: 2, rot: 0 }).reason).toMatch(/On top of/);
    // water: a short gap is bridged, a long one refused
    const touch = () => {};
    for (let x = 300; x <= 340; x += 10) for (let z = -100; z <= 100; z += 10) brushTerrain(doc, 'lower', x, z, 22, 14, touch);
    const bridge = checkSegment(doc, { x: 200, z: 0 }, { x: 440, z: 0 });
    expect(bridge.ok).toBe(true);
    expect(bridge.reason).toMatch(/Bridge/);
    addPath(doc, 'road', [{ x: 200, z: 0 }, { x: 440, z: 0 }]);
    expect(buildCustomWorld(doc).roads.edgeOrder.some((id) => buildCustomWorld(doc).roads.edges[id].bridge)).toBe(true);
    expect(checkSegment(doc, { x: 0, z: 400 }, { x: 0, z: 790 }).ok).toBe(false);
  });

  it('reports a disconnected route and clears it once the roads are joined', () => {
    const { doc, home, work } = splitTown();
    let world = buildCustomWorld(doc);
    let issues = validateMap(doc, world);
    const cut = issues.find((i) => i.id.startsWith('island:'));
    expect(cut).toBeTruthy();
    expect(cut.text).toMatch(/Disconnected/);
    expect(cut.fix.type).toBe('connect');
    let pop = generateCustomPopulation(world);
    expect(pop.residents.every((r) => r.workplaceId !== work.id)).toBe(true); // unreachable job stays unfilled
    // fix exactly as the editor's "Connect with a road" does
    addPath(doc, 'road', [cut.fix.a, cut.fix.b], 'Link Road');
    world = buildCustomWorld(doc);
    issues = validateMap(doc, world);
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
    pop = generateCustomPopulation(world);
    const worker = pop.residents.find((r) => r.workplaceId === work.id);
    expect(worker.homeId).toBe(home.id);
    expect(worker.drives).toBe(true);
    // and the resident really drives the new road to work
    const sim = Simulation.fromWorld(world, pop, { startTime: docStartTime(doc) - 1800, warm: false });
    const report = commuteReport(sim);
    expect(report.find((c) => c.id === worker.id).mode).toBe('drive');
    const link = world.roads.edgeOrder.filter((id) => world.roads.edges[id].name === 'Link Road');
    let usedLink = false;
    for (let k = 0; k < 4000 && sim.byId[worker.id].loc !== work.id; k++) {
      sim.tick();
      const v = sim.vehicleById[sim.byId[worker.id].inVehicle];
      if (v?.route?.edges.some((e) => link.includes(e))) usedLink = true;
    }
    expect(usedLink).toBe(true);
    expect(sim.byId[worker.id].loc).toBe(work.id);
    expect(sim.stats.drives).toBeGreaterThan(0);
    expect(Math.hypot(home.x - work.x, home.z - work.z)).toBeGreaterThan(DRIVE_FAR);
  });

  it('warns about flooding before a sea-level change and after it', () => {
    const doc = createMapDoc({ template: 'coastal', seed: 'tidewater-7' });
    const p = previewSeaLevel(doc, doc.seaLevel + 6);
    expect(p.flooded.length).toBeGreaterThan(100);
    expect(p.buildings.length).toBeGreaterThan(0);
    expect(p.pathMetres).toBeGreaterThan(0);
    doc.seaLevel += 6;
    const issues = validateMap(doc, buildCustomWorld(doc));
    expect(issues.some((i) => /flooded/.test(i.text))).toBe(true);
    expect(previewSeaLevel(doc, doc.seaLevel - 6).exposed.length).toBe(p.flooded.length);
  });

  it('adds a volcano with a hazard zone that closes trails when it erupts', () => {
    const doc = createMapDoc({ template: 'blank', seed: 'v' });
    stampVolcano(doc, 300, 300, { r: 150, peak: 110 });
    expect(() => stampVolcano(doc, -300, -300)).toThrow(/already/);
    addPath(doc, 'road', [{ x: -200, z: 0 }, { x: 60, z: 0 }]);
    addPath(doc, 'trail', [{ x: 60, z: 0 }, { x: 140, z: 150 }, { x: 215, z: 225 }], 'Crater Trail');
    addBuilding(doc, { kind: 'house', x: -100, z: 20, rot: 2 });
    doc.settings.scenario = 'eruption';
    const world = buildCustomWorld(doc);
    expect(world.hazard.r).toBeGreaterThan(100);
    const sim = Simulation.fromWorld(world, generateCustomPopulation(world), { startTime: docStartTime(doc), warm: false });
    sim.triggerEruption({ restlessMin: 1, activeMin: 60 });
    sim.runTicks(60);
    expect(sim.volcanoState.status).toBe('active');
    expect([...sim.hazards].every((id) => world.graph.edges[id].kind === 'trail')).toBe(true);
    expect(sim.hazards.size).toBeGreaterThan(0);
  });
});

describe('playtest isolation', () => {
  it('simulating a snapshot never changes the map being edited', () => {
    const doc = createMapDoc({ template: 'coastal', seed: 'tidewater-7' });
    const before = docHash(doc);
    const snapshot = cloneDoc(doc);
    const world = buildCustomWorld(snapshot);
    const sim = Simulation.fromWorld(world, generateCustomPopulation(world), { startTime: docStartTime(snapshot), warm: false });
    sim.runTicks(3000);
    const road = sim.closableRoads()[0];
    sim.closeEdge(road);
    sim.triggerStorm('town');
    sim.runTicks(3000);
    expect(sim.t).toBeGreaterThan(docStartTime(doc));
    expect(docHash(doc)).toBe(before);
    expect(docHash(snapshot)).toBe(before); // even the snapshot's document is only read
    // editing the original afterwards does not disturb the running playtest world
    brushTerrain(doc, 'raise', 0, 0, 80, 20);
    expect(world.terrain.heights[80 * 161 + 80]).toBe(snapshot.heights[80 * 161 + 80] - snapshot.seaLevel);
  });
});

describe('map files', () => {
  it('round-trips a map through export and import', () => {
    const doc = createMapDoc({ template: 'island', seed: 'tidewater-7', name: 'Cinder Isle', size: 1200 });
    doc.settings.weather = 'storm';
    const text = encodeMap(doc);
    expect(fileKind(text)).toBe('map');
    const back = decodeMap(text).doc;
    expect(back.name).toBe('Cinder Isle');
    expect(back.buildings).toEqual(doc.buildings);
    expect(back.paths).toEqual(doc.paths);
    expect(back.nodes).toEqual(doc.nodes);
    expect(back.volcano).toEqual(doc.volcano);
    expect(back.settings).toEqual(doc.settings);
    expect(Array.from(back.biome)).toEqual(Array.from(doc.biome));
    let maxErr = 0;
    for (let k = 0; k < doc.heights.length; k++) maxErr = Math.max(maxErr, Math.abs(doc.heights[k] - back.heights[k]));
    expect(maxErr).toBeLessThanOrEqual(0.0051);
    // the imported map plays the same way
    const a = buildCustomWorld(doc);
    const b = buildCustomWorld(back);
    expect(b.graph.edgeOrder).toEqual(a.graph.edgeOrder);
    expect(generateCustomPopulation(b).residents.map((r) => r.name)).toEqual(generateCustomPopulation(a).residents.map((r) => r.name));
    // new edits on the import never reuse an id
    const fresh = addBuilding(back, { kind: 'monument', x: 0, z: 0, rot: 0 }, { check: false });
    expect(doc.buildings.some((x) => x.id === fresh.id)).toBe(false);
  });

  it('rejects malformed, oversized and unsupported files with clear messages', () => {
    const good = JSON.parse(encodeMap(createMapDoc({ template: 'coastal', seed: 'f' })));
    const fail = (mutate, pattern, code) => {
      const copy = JSON.parse(JSON.stringify(good));
      mutate(copy);
      let err = null;
      try {
        decodeMap(typeof copy === 'string' ? copy : JSON.stringify(copy));
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(MapFileError);
      expect(err.message).toMatch(pattern);
      if (code) expect(err.code).toBe(code);
    };
    expect(() => decodeMap('{not json')).toThrow(/not valid JSON/);
    expect(() => decodeMap('x'.repeat(MAX_FILE_BYTES + 1))).toThrow(/too large/);
    expect(() => decodeMap(JSON.stringify({ hello: 1 }))).toThrow(/not a Uniseed map/);
    fail((c) => (c.version = 99), /newer version/, 'unsupported');
    fail((c) => (c.map.heights = c.map.heights.slice(0, 100)), /terrain/);
    fail((c) => (c.map.heights = '***'), /damaged/);
    fail((c) => (c.map.buildings[0].kind = 'castle'), /invalid building/);
    fail((c) => (c.map.buildings[0].x = 1e9), /invalid building/);
    fail((c) => (c.map.paths[0].nodes = ['n999999', 'n1']), /missing junction/);
    fail((c) => (c.map.nodes = []), /junction list/);
    fail((c) => (c.map.name = ''), /map name/);
    fail((c) => (c.map.seaLevel = 'high'), /sea level/);
    fail((c) => delete c.map, /no map data/);
    expect(() => decodeMap(encodeWorld({ kind: 'planet', name: 'P', seed: 's' }))).toThrow(/world file/);
  });

  it('exports seeded worlds as a recipe with the player’s own data', () => {
    const text = encodeWorld({ kind: 'planet', name: 'My planet', seed: 'abc', placemarks: [{ id: 'pm1', name: 'Camp', lat: 1, lon: 2 }], tours: [{ id: 't', name: 'Loop', stops: [{ label: 'a' }] }] });
    expect(fileKind(text)).toBe('world');
    const w = decodeWorld(text);
    expect(w).toMatchObject({ kind: 'planet', seed: 'abc', name: 'My planet' });
    expect(w.placemarks[0].name).toBe('Camp');
    expect(() => decodeWorld(JSON.stringify({ format: 'uniseed-world', version: 1, world: { kind: 'castle', seed: 'x' } }))).toThrow(/invalid world/);
  });
});

describe('world library', () => {
  beforeEach(async () => {
    await lib.resetLibrary();
    await new Promise((res) => {
      const r = indexedDB.deleteDatabase('neighbourhood-sim');
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  });

  it('upgrades a pre-library regional autosave into the library exactly once', async () => {
    const sim = Simulation.create('maple-green-421');
    sim.runTicks(900);
    const edge = sim.closableEdges()[3];
    sim.closeEdge(edge);
    await saveGame(sim); // written by the old single-save store
    const first = await lib.migrateLegacySave();
    expect(first.status).toBe('migrated');
    const worlds = await lib.listWorlds();
    expect(worlds.length).toBe(1);
    expect(worlds[0]).toMatchObject({ kind: 'region', seed: 'maple-green-421', legacy: true });
    const restored = Simulation.restore(await lib.loadRegion(worlds[0].id, 'main'));
    expect(restored.t).toBe(sim.t);
    expect(restored.closures.has(edge)).toBe(true);
    expect(JSON.stringify({ ...restored.serialize(), savedAt: null })).toBe(JSON.stringify({ ...sim.serialize(), savedAt: null }));
    const second = await lib.migrateLegacySave();
    expect(second.status).toBe('already');
    expect((await lib.listWorlds()).length).toBe(1);
  });

  it('does nothing when there is no old save, and sets unreadable ones aside without failing', async () => {
    expect((await lib.migrateLegacySave()).status).toBe('none');
    expect((await lib.listWorlds()).length).toBe(0);
    await lib.resetLibrary();
    const db = await new Promise((res) => {
      const r = indexedDB.open('neighbourhood-sim', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('saves');
      r.onsuccess = () => res(r.result);
    });
    await new Promise((res) => {
      const t = db.transaction('saves', 'readwrite');
      t.objectStore('saves').put({ version: 1, seed: 'old' }, 'autosave');
      t.oncomplete = res;
    });
    db.close();
    expect((await lib.migrateLegacySave()).status).toBe('unreadable');
    expect((await lib.listWorlds()).length).toBe(0);
  });

  it('saves, reopens, renames, duplicates and deletes worlds with their maps and region saves', async () => {
    const doc = createMapDoc({ template: 'coastal', seed: 'lib', name: 'Harbour' });
    const world = { id: lib.newId('map'), kind: 'map', name: 'Harbour', seed: 'lib', createdAt: 1, lastPlayed: 5 };
    await lib.putWorld(world);
    await lib.saveMapDoc(world.id, doc);
    const w = buildCustomWorld(doc);
    const sim = Simulation.fromWorld(w, generateCustomPopulation(w), { startTime: docStartTime(doc), warm: false });
    sim.runTicks(500);
    await lib.saveRegion(world.id, 'main', sim.serialize());
    // reopen
    const doc2 = await lib.loadMapDoc(world.id);
    expect(docHash(doc2)).toBe(docHash(doc));
    const sim2 = Simulation.restore(await lib.loadRegion(world.id, 'main'), { world: buildCustomWorld(doc2) });
    expect(sim2.t).toBe(sim.t);
    expect(() => Simulation.restore(sim.serialize())).toThrow(/custom map/);
    // rename + duplicate
    await lib.patchWorld(world.id, { name: 'Harbour Town' });
    const worlds = await lib.listWorlds();
    const copy = await lib.duplicateWorld(world.id, lib.uniqueName(worlds, 'Harbour Town'));
    expect(copy.name).toBe('Harbour Town (2)');
    expect(docHash(await lib.loadMapDoc(copy.id))).toBe(docHash(doc));
    expect((await lib.loadRegion(copy.id, 'main')).t).toBe(sim.t);
    // delete the original; the copy is untouched
    await lib.deleteWorld(world.id);
    expect((await lib.listWorlds()).map((x) => x.id)).toEqual([copy.id]);
    expect(await lib.loadMapDoc(world.id)).toBeUndefined();
    expect(await lib.loadRegion(world.id, 'main')).toBeUndefined();
    expect(await lib.loadRegion(copy.id, 'main')).toBeTruthy();
    // drafts
    await lib.saveDraft('d1', { doc, name: 'Harbour' });
    expect(docHash((await lib.loadDraft('d1')).doc)).toBe(docHash(doc));
    await lib.deleteDraft('d1');
    expect(await lib.loadDraft('d1')).toBeUndefined();
  });
});
