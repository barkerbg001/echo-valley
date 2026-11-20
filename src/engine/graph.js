// Pedestrian graph and A* routing. Shared by rendering, picking and navigation.

export function createGraph() {
  return { nodes: {}, edges: {}, adj: {}, nodeOrder: [], edgeOrder: [] };
}

export function addNode(g, id, x, z, kind = 'sidewalk', extra = {}) {
  if (g.nodes[id]) return g.nodes[id];
  const node = { id, x: round(x), z: round(z), kind, ...extra };
  g.nodes[id] = node;
  g.adj[id] = [];
  g.nodeOrder.push(id);
  return node;
}

export function addEdge(g, id, a, b, kind, extra = {}) {
  if (g.edges[id]) return g.edges[id];
  const na = g.nodes[a];
  const nb = g.nodes[b];
  if (!na || !nb) throw new Error(`Edge ${id} references missing node`);
  const length = Math.hypot(na.x - nb.x, na.z - nb.z);
  const edge = { id, a, b, kind, length, ...extra };
  g.edges[id] = edge;
  g.adj[a].push({ edge: id, to: b });
  g.adj[b].push({ edge: id, to: a });
  g.edgeOrder.push(id);
  return edge;
}

export function removeEdge(g, id) {
  const e = g.edges[id];
  if (!e) return;
  g.adj[e.a] = g.adj[e.a].filter((x) => x.edge !== id);
  g.adj[e.b] = g.adj[e.b].filter((x) => x.edge !== id);
  delete g.edges[id];
  g.edgeOrder = g.edgeOrder.filter((x) => x !== id);
}

/** Split an existing edge at a new node. Returns the two new edge ids. */
export function splitEdge(g, edgeId, nodeId) {
  const e = g.edges[edgeId];
  const { a, b, kind, ...rest } = e;
  delete rest.id;
  delete rest.length;
  removeEdge(g, edgeId);
  const e1 = addEdge(g, `${edgeId}~1`, a, nodeId, kind, rest);
  const e2 = addEdge(g, `${edgeId}~2`, nodeId, b, kind, rest);
  return [e1.id, e2.id];
}

function round(v) {
  return Math.round(v * 1000) / 1000;
}

// --- Binary heap for A* -----------------------------------------------------
class MinHeap {
  constructor() {
    this.items = [];
  }
  get size() {
    return this.items.length;
  }
  push(item) {
    const a = this.items;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (less(a[i], a[p])) {
        [a[i], a[p]] = [a[p], a[i]];
        i = p;
      } else break;
    }
  }
  pop() {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && less(a[l], a[m])) m = l;
        if (r < a.length && less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}
// Deterministic ordering: f, then node id string.
const less = (x, y) => (x.f !== y.f ? x.f < y.f : x.id < y.id);

/**
 * A* shortest path. `closed` is a Set of edge ids that cannot be used.
 * Returns { nodes: [...ids], edges: [...ids], length } or null when unreachable.
 */
export function findPath(g, start, goal, closed = new Set()) {
  if (!g.nodes[start] || !g.nodes[goal]) return null;
  if (start === goal) return { nodes: [start], edges: [], length: 0 };
  const goalNode = g.nodes[goal];
  const h = (id) => {
    const n = g.nodes[id];
    return Math.hypot(n.x - goalNode.x, n.z - goalNode.z);
  };
  const gScore = { [start]: 0 };
  const came = {};
  const done = new Set();
  const open = new MinHeap();
  open.push({ id: start, f: h(start) });
  while (open.size) {
    const cur = open.pop();
    if (done.has(cur.id)) continue;
    if (cur.id === goal) break;
    done.add(cur.id);
    for (const { edge, to } of g.adj[cur.id]) {
      if (closed.has(edge) || done.has(to)) continue;
      const tentative = gScore[cur.id] + g.edges[edge].length;
      if (gScore[to] === undefined || tentative < gScore[to] - 1e-9) {
        gScore[to] = tentative;
        came[to] = { from: cur.id, edge };
        open.push({ id: to, f: tentative + h(to) });
      }
    }
  }
  if (gScore[goal] === undefined) return null;
  const nodes = [goal];
  const edges = [];
  let c = goal;
  while (c !== start) {
    const step = came[c];
    edges.push(step.edge);
    nodes.push(step.from);
    c = step.from;
  }
  nodes.reverse();
  edges.reverse();
  return { nodes, edges, length: gScore[goal] };
}

/** Single-source distances (Dijkstra) — used for validation and destination scoring. */
export function distancesFrom(g, start, closed = new Set()) {
  const dist = { [start]: 0 };
  const done = new Set();
  const open = new MinHeap();
  open.push({ id: start, f: 0 });
  while (open.size) {
    const cur = open.pop();
    if (done.has(cur.id)) continue;
    done.add(cur.id);
    for (const { edge, to } of g.adj[cur.id]) {
      if (closed.has(edge) || done.has(to)) continue;
      const d = dist[cur.id] + g.edges[edge].length;
      if (dist[to] === undefined || d < dist[to]) {
        dist[to] = d;
        open.push({ id: to, f: d });
      }
    }
  }
  return dist;
}

/** Connected component (node id set) containing `start`. */
export function component(g, start, closed = new Set()) {
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const id = stack.pop();
    for (const { edge, to } of g.adj[id]) {
      if (closed.has(edge) || seen.has(to)) continue;
      seen.add(to);
      stack.push(to);
    }
  }
  return seen;
}
