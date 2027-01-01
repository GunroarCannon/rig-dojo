// Actions, F-curves and keyframes, working like Blender's: a key's interpolation shapes the segment after it.
import { app } from './app.js';

export const PROPS = { loc: 'Location', rot: 'Rotation', scl: 'Scale' };
export const AXES = ['X', 'Y', 'Z'];
export const EASING_TYPES = ['SINE', 'QUAD', 'CUBIC', 'QUART', 'QUINT', 'EXPO', 'CIRC', 'BACK', 'BOUNCE', 'ELASTIC'];

export function ensureAction(o) { return (o.action ||= { name: (o.name + 'Action'), fcurves: [] }); }

export function findCurve(o, bone, prop, index) {
  return o.action?.fcurves.find(c => c.bone === bone && c.prop === prop && c.index === index) || null;
}

export function insertKey(o, bone, prop, index, frame, value, ip = 'BEZIER') {
  const act = ensureAction(o);
  let fc = findCurve(o, bone, prop, index);
  if (!fc) { fc = { bone, prop, index, keys: [] }; act.fcurves.push(fc); }
  frame = Math.round(frame * 100) / 100;
  const k = fc.keys.find(k => Math.abs(k.f - frame) < 1e-3);
  if (k) k.v = value;
  else { fc.keys.push({ f: frame, v: value, ip, ease: 'AUTO', sel: false }); fc.keys.sort((a, b) => a.f - b.f); }
  return fc;
}

function target(o, bone) {
  if (!bone) return { loc: o.loc, rot: o.rot, scl: o.scl };
  const b = o.bones?.find(x => x.name === bone); return b ? b.basis : null;
}

/** I: key location, rotation and scale of the object, or of the given bones. */
export function keyTransforms(o, bones, frame, props = ['loc', 'rot', 'scl']) {
  let n = 0;
  const targets = bones ? bones.map(b => b.name) : [null];
  for (const bn of targets) {
    const t = target(o, bn); if (!t) continue;
    for (const p of props) for (let i = 0; i < 3; i++) { insertKey(o, bn, p, i, frame, t[p][i]); n++; }
  }
  return n;
}

/** Alt+I: delete keys on this frame. */
export function deleteKeysAt(o, bones, frame) {
  if (!o.action) return 0;
  const names = bones ? new Set(bones.map(b => b.name)) : null;
  let n = 0;
  for (const fc of o.action.fcurves) {
    if (names ? !names.has(fc.bone) : fc.bone !== null) continue;
    const before = fc.keys.length; fc.keys = fc.keys.filter(k => Math.abs(k.f - frame) > 1e-3); n += before - fc.keys.length;
  }
  o.action.fcurves = o.action.fcurves.filter(fc => fc.keys.length);
  return n;
}

// ---------------------------------------------------------------- evaluation
function easeIn(type, t) {
  switch (type) {
    case 'SINE': return 1 - Math.cos(t * Math.PI / 2);
    case 'QUAD': return t * t;
    case 'CUBIC': return t * t * t;
    case 'QUART': return t ** 4;
    case 'QUINT': return t ** 5;
    case 'EXPO': return t === 0 ? 0 : 2 ** (10 * t - 10);
    case 'CIRC': return 1 - Math.sqrt(1 - t * t);
    case 'BACK': { const c1 = 1.70158; return (c1 + 1) * t * t * t - c1 * t * t; }
    case 'BOUNCE': return 1 - bounceOut(1 - t);
    case 'ELASTIC': { if (t === 0 || t === 1) return t; const c4 = (2 * Math.PI) / 3; return -(2 ** (10 * t - 10)) * Math.sin((t * 10 - 10.75) * c4); }
  }
  return t;
}
function bounceOut(t) {
  const n1 = 7.5625, d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
  return n1 * (t -= 2.625 / d1) * t + 0.984375;
}
export function easeMode(k) {
  if (k.ease && k.ease !== 'AUTO') return k.ease;
  return ['BACK', 'BOUNCE', 'ELASTIC'].includes(k.ip) ? 'OUT' : 'IN';
}
function ease(type, mode, t) {
  if (mode === 'IN') return easeIn(type, t);
  if (mode === 'OUT') return 1 - easeIn(type, 1 - t);
  return t < 0.5 ? easeIn(type, 2 * t) / 2 : 1 - easeIn(type, 2 - 2 * t) / 2;
}

/** Slope at key i for auto-clamped Bezier handles: flat at the ends and at peaks, no overshoot. */
export function autoSlope(keys, i) {
  if (i <= 0 || i >= keys.length - 1) return 0;
  const p = keys[i - 1], c = keys[i], n = keys[i + 1];
  const dl = (c.v - p.v) / Math.max(1e-6, c.f - p.f), dr = (n.v - c.v) / Math.max(1e-6, n.f - c.f);
  if (dl * dr <= 0) return 0;
  let m = (n.v - p.v) / Math.max(1e-6, n.f - p.f);
  const lim = 3 * Math.min(Math.abs(dl), Math.abs(dr));
  if (Math.abs(m) > lim) m = Math.sign(m) * lim;
  return m;
}

export function evalKeys(keys, f) {
  const n = keys.length; if (!n) return 0;
  if (f <= keys[0].f) return keys[0].v;
  if (f >= keys[n - 1].f) return keys[n - 1].v;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (keys[mid].f <= f) lo = mid; else hi = mid; }
  const a = keys[lo], b = keys[hi], dt = b.f - a.f, t = (f - a.f) / dt;
  switch (a.ip) {
    case 'CONSTANT': return a.v;
    case 'LINEAR': return a.v + (b.v - a.v) * t;
    case 'BEZIER': {
      const ma = a.slope ?? autoSlope(keys, lo), mb = b.slope ?? autoSlope(keys, hi);
      const t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * a.v + (t3 - 2 * t2 + t) * dt * ma + (-2 * t3 + 3 * t2) * b.v + (t3 - t2) * dt * mb;
    }
    default: return a.v + (b.v - a.v) * ease(a.ip, easeMode(a), t);
  }
}

export const evalCurve = (fc, f) => evalKeys(fc.keys, f);

/** Put every animated value at the current frame. Values without F-curves are left alone. */
export function applyAnimation(frame = app.frame) {
  for (const o of app.objects) applyAction(o, frame);
}
export function applyAction(o, frame) {
  if (!o.action) return;
  for (const fc of o.action.fcurves) {
    if (!fc.keys.length || fc.mute) continue;
    const t = target(o, fc.bone); if (!t) continue;
    t[fc.prop][fc.index] = evalCurve(fc, frame);
  }
}

/** All key frames for the given object and (optionally) bones, sorted and unique. */
export function keyFrames(o, boneNames = null, includeObject = true) {
  const s = new Set();
  for (const fc of o.action?.fcurves || []) {
    if (fc.bone === null ? !includeObject : (boneNames && !boneNames.has(fc.bone))) continue;
    for (const k of fc.keys) s.add(k.f);
  }
  return [...s].sort((a, b) => a - b);
}

/** Is this property keyed, and is there a key right on this frame? (for the yellow/green field colors) */
export function keyState(o, bone, prop, index, frame = app.frame) {
  const fc = findCurve(o, bone, prop, index); if (!fc) return null;
  return fc.keys.some(k => Math.abs(k.f - frame) < 1e-3) ? 'on' : 'keyed';
}

export function curveRange(fc) {
  let lo = Infinity, hi = -Infinity; for (const k of fc.keys) { lo = Math.min(lo, k.v); hi = Math.max(hi, k.v); }
  return [lo, hi];
}

/** Channels for the dope sheet / graph editor, grouped the way Blender's are (per bone). */
export function channelsOf(o) {
  const groups = new Map();
  for (const fc of o.action?.fcurves || []) {
    const g = fc.bone ?? 'Object Transforms';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(fc);
  }
  for (const list of groups.values()) list.sort((a, b) => (Object.keys(PROPS).indexOf(a.prop) - Object.keys(PROPS).indexOf(b.prop)) || a.index - b.index);
  return groups;
}

export function curveLabel(fc) { return `${AXES[fc.index]} ${PROPS[fc.prop]}`; }
export function curveColor(fc) { return ['#ff5a6e', '#8bdc3a', '#4aa3ff'][fc.index]; }
