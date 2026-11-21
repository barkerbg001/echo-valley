// Street-level navigation graph: every footpath, sidewalk, trail and road in a region, joined into
// one walkable network so the street camera can only travel along real streets and paths.
export function buildStreetNav(world) {
  const nodes = {};
  const adj = {};
  const add = (id, x, z) => {
    if (!nodes[id]) {
      nodes[id] = { id, x, z };
      adj[id] = [];
    }
    return id;
  };
  const link = (a, b, kind, name) => {
    if (a === b) return;
    const len = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
    if (len < 0.01) return;
    adj[a].push({ to: b, len, kind, name });
    adj[b].push({ to: a, len, kind, name });
  };
  const g = world.graph;
  for (const id of g.nodeOrder) add(`p|${id}`, g.nodes[id].x, g.nodes[id].z);
  for (const id of g.edgeOrder) {
    const e = g.edges[id];
    link(`p|${e.a}`, `p|${e.b}`, e.kind, e.label);
  }
  const r = world.roads;
  for (const id of r.nodeOrder) add(`r|${id}`, r.nodes[id].x, r.nodes[id].z);
  for (const id of r.edgeOrder) {
    const e = r.edges[id];
    let prev = `r|${e.a}`;
    for (let k = 1; k < e.pts.length - 1; k++) {
      const cur = add(`r|${id}|${k}`, e.pts[k].x, e.pts[k].z);
      link(prev, cur, 'road', e.name);
      prev = cur;
    }
    link(prev, `r|${e.b}`, 'road', e.name);
  }
  // step between the carriageway and the nearest footpath where they run side by side
  const ped = g.nodeOrder.filter((id) => g.nodes[id].kind !== 'door');
  for (const id of r.nodeOrder) {
    const n = r.nodes[id];
    let best = null;
    for (const pid of ped) {
      const d = Math.hypot(g.nodes[pid].x - n.x, g.nodes[pid].z - n.z);
      if (d < 22 && (!best || d < best.d)) best = { pid, d };
    }
    if (best) link(`r|${id}`, `p|${best.pid}`, 'link', 'Kerb');
  }
  return { nodes, adj, ids: Object.keys(nodes) };
}

export function nearestNavNode(nav, x, z) {
  let best = null;
  for (const id of nav.ids) {
    if (!nav.adj[id].length) continue;
    const n = nav.nodes[id];
    const d = (n.x - x) ** 2 + (n.z - z) ** 2;
    if (!best || d < best.d) best = { id, d };
  }
  return best?.id ?? null;
}

/** Best outgoing edge from a node for a heading (radians, atan2(dx, dz)). `avoid` is the node we came from. */
export function pickEdge(nav, nodeId, heading, avoid = null, minDot = 0.15) {
  const n = nav.nodes[nodeId];
  let best = null;
  for (const e of nav.adj[nodeId]) {
    const m = nav.nodes[e.to];
    const dot = (Math.sin(heading) * (m.x - n.x) + Math.cos(heading) * (m.z - n.z)) / e.len - (e.to === avoid ? 0.6 : 0) - (e.kind === 'door' ? 0.25 : 0);
    if (dot >= minDot && (!best || dot > best.dot)) best = { ...e, dot };
  }
  return best;
}
