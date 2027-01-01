// The one shared state of the studio. Everything else reads and changes it through here.
export const app = {
  objects: [],          // scene objects (plain data, see objects.js)
  meshes: new Map(),    // heavy mesh data by key: { geom, groups: Map(name -> Float32Array) }
  activeId: null,
  selected: new Set(),
  mode: 'object',       // object | edit | pose | weight | sculpt
  frame: 1, frameStart: 1, frameEnd: 96, fps: 24,
  playing: false,
  autoKey: false,
  shading: 'solid',     // wire | solid | material
  xray: false,
  editor: 'timeline',   // timeline | dopesheet | graph
  tool: { object: 'select', pose: 'select', edit: 'select', weight: 'draw', sculpt: 'draw' },
  brush: {
    weight: { radius: 60, strength: 0.6, weight: 1, blend: 'mix', autoNormalize: false, frontOnly: false },
    sculpt: { radius: 70, strength: 0.5, symX: true },
  },
  lesson: null,         // running lesson state, see lessons/tutor.js
  flags: {},            // things lessons watch for ("did the user ever orbit?")
  counters: {},
  sound: true,
  _id: 1,
  _listeners: {},
};

export function newId() { return 'o' + (app._id++); }

export function on(ev, fn) { (app._listeners[ev] ||= []).push(fn); return () => off(ev, fn); }
export function off(ev, fn) { const l = app._listeners[ev]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } }
export function emit(ev, data) {
  for (const fn of (app._listeners[ev] || []).slice()) { try { fn(data); } catch (e) { console.error('listener', ev, e); } }
  if (ev !== 'any') for (const fn of (app._listeners.any || []).slice()) { try { fn(ev, data); } catch (e) { console.error(e); } }
}

/** Something happened that a lesson may care about. */
export function flag(name, value = true) { app.flags[name] = value; app.counters[name] = (app.counters[name] || 0) + 1; emit('flag', name); }

export const getObj = (id) => app.objects.find(o => o.id === id) || null;
export const active = () => getObj(app.activeId);
export const selectedObjects = () => app.objects.filter(o => app.selected.has(o.id));
export const objByName = (name) => app.objects.find(o => o.name === name) || null;

export function uniqueName(base, taken = app.objects.map(o => o.name)) {
  if (!taken.includes(base)) return base;
  const stem = base.replace(/\.\d{3}$/, '');
  for (let i = 1; ; i++) { const n = `${stem}.${String(i).padStart(3, '0')}`; if (!taken.includes(n)) return n; }
}

// ---------------------------------------------------------------- toasts & sound
export function toast(text, kind = '') {
  const box = document.getElementById('toasts'); if (!box) return;
  const el = document.createElement('div'); el.className = 'toast ' + kind; el.innerHTML = text;
  box.appendChild(el); while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), kind === 'warn' ? 4200 : 2600);
}

let actx = null;
export function blip(kind = 'tick') {
  if (!app.sound) return;
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
    const notes = { tick: [660, .04, .05], step: [880, .09, .09], done: [523, .12, .12], key: [1040, .05, .06], error: [180, .12, .08] };
    const [f, d, v] = notes[kind] || notes.tick;
    o.type = kind === 'error' ? 'square' : 'triangle'; o.frequency.setValueAtTime(f, t);
    if (kind === 'step') o.frequency.exponentialRampToValueAtTime(f * 1.5, t + d);
    if (kind === 'done') { o.frequency.setValueAtTime(523, t); o.frequency.setValueAtTime(659, t + .1); o.frequency.setValueAtTime(784, t + .2); }
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === 'done' ? .45 : d + .05));
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + (kind === 'done' ? .5 : d + .08));
  } catch { /* no audio, fine */ }
}

// ---------------------------------------------------------------- undo
// Each entry is { name, undo(), redo() }. Light edits snapshot the light state before and after
// (objects, bones, keys: small). Strokes on big arrays (weights, sculpt) bring their own undo.
const undoStack = [], redoStack = [];
let lightSnap = null, lightRestore = null;
export function setSnapshotFns(snap, restore) { lightSnap = snap; lightRestore = restore; }

export function pushUndo(entry) {
  undoStack.push(entry); if (undoStack.length > 64) undoStack.shift();
  redoStack.length = 0; emit('undo-changed');
}

/** Run fn as one undo step, snapshotting the light state around it. */
export function checkpoint(name, fn, opts = {}) {
  const before = lightSnap(opts);
  let result;
  try { result = fn(); } catch (e) { console.error(e); lightRestore(before); emit('changed'); throw e; }
  const after = lightSnap(opts);
  if (JSON.stringify(before.light) !== JSON.stringify(after.light) || opts.force) {
    pushUndo({ name, undo: () => lightRestore(before), redo: () => lightRestore(after) });
  }
  emit('changed');
  return result;
}

/** For tools that run over many events (a G drag): take a snapshot now, commit it later. */
export function snapshot(opts = {}) { return { s: lightSnap(opts), opts }; }
export function commitSnapshot(name, snap) {
  const after = lightSnap(snap.opts);
  if (JSON.stringify(snap.s.light) === JSON.stringify(after.light) && !snap.opts.force) return;
  pushUndo({ name, undo: () => lightRestore(snap.s), redo: () => lightRestore(after) });
}
export function restoreSnapshot(snap) { lightRestore(snap.s); }

export function undo() {
  const e = undoStack.pop(); if (!e) { toast('Nothing to undo'); return; }
  e.undo(); redoStack.push(e); toast('Undo: ' + e.name); flag('undo'); emit('changed'); emit('undo-changed');
}
export function redo() {
  const e = redoStack.pop(); if (!e) { toast('Nothing to redo'); return; }
  e.redo(); undoStack.push(e); toast('Redo: ' + e.name); emit('changed'); emit('undo-changed');
}
export function clearUndo() { undoStack.length = 0; redoStack.length = 0; emit('undo-changed'); }
export const undoInfo = () => ({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0, last: undoStack.at(-1)?.name });
