// Undo/redo for map documents. One operation = one user gesture (a whole brush stroke, one
// completed road, one placement). Cell layers are recorded sparsely (only touched cells);
// everything else is recorded as a before/after snapshot of the document's JSON-sized part.
import { structOf } from './custommap.js';

const LAYERS = ['heights', 'biome', 'habitat'];
const STRUCT_KEYS = ['name', 'seed', 'size', 'density', 'template', 'seaLevel', 'nodes', 'paths', 'buildings', 'trees', 'volcano', 'settings', 'nextId'];

function applyStruct(doc, json) {
  const data = JSON.parse(json);
  for (const k of STRUCT_KEYS) doc[k] = data[k];
}

export class EditHistory {
  constructor(limit = 120) {
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
    this.open = null;
    this.version = 0; // bumps on every committed change, undo and redo
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }
  get nextUndo() {
    return this.undoStack.at(-1)?.label ?? null;
  }
  get nextRedo() {
    return this.redoStack.at(-1)?.label ?? null;
  }

  /** Start an operation. Use the returned `touch(layer, cell)` before changing any cell. */
  begin(doc, label) {
    if (this.open) this.commit(doc);
    const cells = Object.fromEntries(LAYERS.map((l) => [l, new Map()]));
    this.open = { label, before: JSON.stringify(structOf(doc)), cells };
    return (layer, cell) => {
      const m = cells[layer];
      if (!m.has(cell)) m.set(cell, doc[layer][cell]);
    };
  }

  /** Finish the open operation. Returns true when something actually changed. */
  commit(doc) {
    const op = this.open;
    this.open = null;
    if (!op) return false;
    const after = JSON.stringify(structOf(doc));
    const layers = {};
    let changed = after !== op.before;
    for (const l of LAYERS) {
      const idx = [];
      const was = [];
      const now = [];
      for (const [cell, v] of op.cells[l]) {
        if (doc[l][cell] === v) continue;
        idx.push(cell);
        was.push(v);
        now.push(doc[l][cell]);
      }
      if (idx.length) {
        layers[l] = { idx, was, now };
        changed = true;
      }
    }
    if (!changed) return false;
    this.undoStack.push({ label: op.label, before: after === op.before ? null : op.before, after: after === op.before ? null : after, layers });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
    this.version++;
    return true;
  }

  /** Abandon the open operation, restoring the document to how it was at begin(). */
  cancel(doc) {
    const op = this.open;
    this.open = null;
    if (!op) return;
    applyStruct(doc, op.before);
    for (const l of LAYERS) for (const [cell, v] of op.cells[l]) doc[l][cell] = v;
  }

  /** Run fn as one operation; if it throws, the document is left unchanged and the error rethrown. */
  run(doc, label, fn) {
    const touch = this.begin(doc, label);
    try {
      const out = fn(touch);
      this.commit(doc);
      return out;
    } catch (err) {
      this.cancel(doc);
      throw err;
    }
  }

  undo(doc) {
    const op = this.undoStack.pop();
    if (!op) return null;
    if (op.before) applyStruct(doc, op.before);
    for (const [l, d] of Object.entries(op.layers)) d.idx.forEach((cell, k) => (doc[l][cell] = d.was[k]));
    this.redoStack.push(op);
    this.version++;
    return op.label;
  }

  redo(doc) {
    const op = this.redoStack.pop();
    if (!op) return null;
    if (op.after) applyStruct(doc, op.after);
    for (const [l, d] of Object.entries(op.layers)) d.idx.forEach((cell, k) => (doc[l][cell] = d.now[k]));
    this.undoStack.push(op);
    this.version++;
    return op.label;
  }
}
