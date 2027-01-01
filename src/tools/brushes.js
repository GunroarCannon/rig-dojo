// Weight Paint and Sculpt brushes. One stroke = one undo step.
import * as THREE from 'three';
import { app, active, getObj, emit, flag, pushUndo, blip, toast } from '../core/app.js';
import { worldMatrix } from '../core/objects.js';
import { meshData, deformedPositions, deriveSkin, updateColors, adjacency, normalizeVertex, deformOrder, ensureGroup } from '../core/weights.js';
import { vp, pickSurface, pixelSize, viewDir } from '../render/viewport.js';
import { V } from '../core/mathx.js';

const smoothFalloff = (t) => { t = 1 - t; return t * t * (3 - 2 * t); }; // 1 at center, 0 at the rim

let stroke = null;
export const strokeActive = () => !!stroke;

export function brushRadiusPx() { return app.mode === 'sculpt' ? app.brush.sculpt.radius : app.brush.weight.radius; }

// ---------------------------------------------------------------- stroke plumbing
export function beginStroke(x, y, mods = {}) {
  const o = active(); if (!o || o.type !== 'mesh') return false;
  if (app.mode === 'weight') return beginWeight(o, x, y, mods);
  if (app.mode === 'sculpt') return beginSculpt(o, x, y, mods);
  return false;
}
export function moveStroke(x, y, mods = {}) {
  if (!stroke) return;
  stroke.mods = mods;
  const last = stroke.lastPx; const d = Math.hypot(x - last.x, y - last.y);
  const spacing = Math.max(2, brushRadiusPx() * (stroke.kind === 'grab' ? 0.02 : 0.15));
  if (stroke.kind === 'grab') { stroke.dab(x, y); stroke.lastPx = { x, y }; return; }
  if (d < spacing) return;
  const n = Math.min(40, Math.floor(d / spacing));
  for (let i = 1; i <= n; i++) { const t = i / n; stroke.dab(last.x + (x - last.x) * t, last.y + (y - last.y) * t); }
  stroke.lastPx = { x, y };
  stroke.flush?.();
}
export function endStroke() {
  if (!stroke) return;
  const s = stroke; stroke = null;
  s.flush?.();
  s.finish();
  emit('changed');
}

// ---------------------------------------------------------------- Weight Paint
function beginWeight(o, x, y, mods) {
  const m = meshData(o);
  const tool = app.tool.weight;
  const arm = o.armMod && getObj(o.armMod);
  if (!o.activeGroup || !m.groups.has(o.activeGroup)) {
    if (arm && arm.activeBone) { ensureGroup(o, arm.activeBone); o.activeGroup = arm.activeBone; }
    else { toast('Pick a vertex group (or Ctrl+click a bone) first'); return false; }
  }
  const pos = deformedPositions(o);
  const n = m.geom.attributes.position.count;
  const touched = new Map();
  const names = [...m.groups.keys()];
  const B = app.brush.weight;
  const dirty = new Set();
  const save = (i) => { if (!touched.has(i)) touched.set(i, Float32Array.from(names, nm => m.groups.get(nm)[i])); };
  const W = m.groups.get(o.activeGroup);
  const hitVerts = (hit, r) => {
    const out = [], r2 = r * r;
    for (let i = 0; i < n; i++) { const dx = pos[i * 3] - hit.x, dy = pos[i * 3 + 1] - hit.y, dz = pos[i * 3 + 2] - hit.z; const d2 = dx * dx + dy * dy + dz * dz; if (d2 < r2) out.push(i, Math.sqrt(d2) / r); }
    return out;
  };
  // "front faces only": skip vertices whose (rest) normal faces away from the view
  const nrm = m.geom.attributes.normal;
  const Wm = worldMatrix(o); const nm3 = new THREE.Matrix3().getNormalMatrix(Wm);
  const vd = viewDir();
  const facing = (i) => { const nv = V().fromBufferAttribute(nrm, i).applyMatrix3(nm3); return nv.dot(vd) < 0.1; };

  if (tool === 'sample') {
    const hit = pickSurface(o.id, x, y); if (!hit) return false;
    let best = -1, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = (pos[i * 3] - hit.x) ** 2 + (pos[i * 3 + 1] - hit.y) ** 2 + (pos[i * 3 + 2] - hit.z) ** 2; if (d < bd) { bd = d; best = i; } }
    if (best >= 0) { B.weight = Math.round(W[best] * 1000) / 1000; toast(`Sampled weight ${B.weight.toFixed(3)}`); flag('sampled-weight'); emit('changed'); }
    return false;
  }

  let avg = null;
  stroke = {
    kind: tool, lastPx: { x, y }, mods,
    dab(px, py) {
      const hit = pickSurface(o.id, px, py); if (!hit) return;
      const r = B.radius * pixelSize(hit);
      const vs = hitVerts(hit, r);
      if (tool === 'average' && avg === null) { let s = 0, c = 0; for (let k = 0; k < vs.length; k += 2) { s += W[vs[k]]; c++; } avg = c ? s / c : 0; }
      const { start, list } = tool === 'blur' ? adjacency(m) : { start: null, list: null };
      const old = tool === 'blur' ? W.slice() : null;
      for (let k = 0; k < vs.length; k += 2) {
        const i = vs[k]; if (B.frontOnly && !facing(i)) continue;
        const f = smoothFalloff(vs[k + 1]) * B.strength;
        if (f <= 0) continue;
        save(i);
        const w = W[i];
        let nw = w;
        if (tool === 'draw') {
          const target = stroke.mods.ctrl ? 0 : B.weight;
          if (B.blend === 'add' && !stroke.mods.ctrl) nw = w + target * f;
          else if (B.blend === 'subtract' || (B.blend === 'add' && stroke.mods.ctrl)) nw = w - B.weight * f;
          else nw = w + (target - w) * f;
        } else if (tool === 'blur') {
          const s = start[i], e = start[i + 1]; if (e > s) { let acc = 0; for (let j = s; j < e; j++) acc += old[list[j]]; nw = w + (acc / (e - s) - w) * f; }
        } else if (tool === 'average') nw = w + (avg - w) * f;
        W[i] = Math.min(1, Math.max(0, nw));
        if (B.autoNormalize) normalizeVertex(m, i, o.activeGroup);
        dirty.add(i);
      }
      flag('weight-dab');
    },
    flush() {
      if (!dirty.size) return;
      const list = [...dirty]; dirty.clear();
      if (arm) deriveSkin(o, deformOrder(arm), list);
      updateColors(o, list); vp.dirty = true;
    },
    finish() {
      if (!touched.size) return;
      const after = new Map(); for (const i of touched.keys()) after.set(i, Float32Array.from(names, nm => m.groups.get(nm)[i]));
      const before = touched;
      const put = (data) => { for (const [i, vals] of data) names.forEach((nm, j) => { const g = m.groups.get(nm); if (g) g[i] = vals[j]; }); m.dirtySkin = true; m.dirtyColors = true; vp.dirty = true; };
      pushUndo({ name: 'Weight stroke', undo: () => put(before), redo: () => put(after) });
      flag('weight-stroke'); flag('paint-' + tool);
      if (this.mods?.ctrl) flag('weight-erase');
      if (B.weight < 0.05 && tool === 'draw') flag('weight-erase');
    },
  };
  stroke.dab(x, y); stroke.flush();
  return true;
}

// ---------------------------------------------------------------- Sculpt
function beginSculpt(o, x, y, mods) {
  const m = meshData(o), g = m.geom, P = g.attributes.position, N = g.attributes.normal;
  const n = P.count, arr = P.array;
  const before = arr.slice();
  const Wm = worldMatrix(o), Winv = Wm.clone().invert();
  const B = app.brush.sculpt;
  let tool = mods.shift ? 'smooth' : app.tool.sculpt;
  const { start, list } = adjacency(m);
  const toLocal = (p) => p.clone().applyMatrix4(Winv);
  const scaleW = V().setFromMatrixScale(Wm).x || 1;
  let normalsDirty = false;
  const gatherLocal = (c, r) => {
    const out = [], r2 = r * r;
    for (let i = 0; i < n; i++) { const dx = arr[i * 3] - c.x, dy = arr[i * 3 + 1] - c.y, dz = arr[i * 3 + 2] - c.z; const d2 = dx * dx + dy * dy + dz * dz; if (d2 < r2) out.push(i, Math.sqrt(d2) / r); }
    return out;
  };
  const areaNormal = (vs) => { const a = V(); for (let k = 0; k < vs.length; k += 2) { const i = vs[k], f = smoothFalloff(vs[k + 1]); a.x += N.array[i * 3] * f; a.y += N.array[i * 3 + 1] * f; a.z += N.array[i * 3 + 2] * f; } return a.lengthSq() > 0 ? a.normalize() : V(0, 0, 1); };
  const areaCenter = (vs) => { const c = V(); let w = 0; for (let k = 0; k < vs.length; k += 2) { const i = vs[k], f = smoothFalloff(vs[k + 1]); c.x += arr[i * 3] * f; c.y += arr[i * 3 + 1] * f; c.z += arr[i * 3 + 2] * f; w += f; } return w ? c.multiplyScalar(1 / w) : c; };

  function dabAt(c, r, mirror) {
    const vs = gatherLocal(c, r); if (!vs.length) return;
    const inv = stroke.mods.ctrl ? -1 : 1;
    const t = stroke.mods.shift ? 'smooth' : tool;
    const an = areaNormal(vs);
    const st = B.strength;
    if (t === 'smooth') {
      const old = new Float32Array(vs.length / 2 * 3);
      for (let k = 0, j = 0; k < vs.length; k += 2, j += 3) { const i = vs[k]; old[j] = arr[i * 3]; old[j + 1] = arr[i * 3 + 1]; old[j + 2] = arr[i * 3 + 2]; }
      for (let k = 0; k < vs.length; k += 2) {
        const i = vs[k], f = smoothFalloff(vs[k + 1]) * Math.min(1, st * 1.2);
        const s = start[i], e = start[i + 1]; if (e === s) continue;
        let ax = 0, ay = 0, az = 0; for (let q = s; q < e; q++) { const j = list[q]; ax += arr[j * 3]; ay += arr[j * 3 + 1]; az += arr[j * 3 + 2]; }
        const cnt = e - s; arr[i * 3] += (ax / cnt - arr[i * 3]) * f; arr[i * 3 + 1] += (ay / cnt - arr[i * 3 + 1]) * f; arr[i * 3 + 2] += (az / cnt - arr[i * 3 + 2]) * f;
      }
    } else if (t === 'flatten') {
      const ctr = areaCenter(vs);
      for (let k = 0; k < vs.length; k += 2) { const i = vs[k], f = smoothFalloff(vs[k + 1]) * st * 0.5; const d = (arr[i * 3] - ctr.x) * an.x + (arr[i * 3 + 1] - ctr.y) * an.y + (arr[i * 3 + 2] - ctr.z) * an.z; arr[i * 3] -= an.x * d * f; arr[i * 3 + 1] -= an.y * d * f; arr[i * 3 + 2] -= an.z * d * f; }
    } else if (t === 'clay') {
      const ctr = areaCenter(vs); const off = r * 0.12 * inv; const pc = ctr.clone().addScaledVector(an, off);
      for (let k = 0; k < vs.length; k += 2) { const i = vs[k], f = smoothFalloff(vs[k + 1]) * st * 0.45; const d = (arr[i * 3] - pc.x) * an.x + (arr[i * 3 + 1] - pc.y) * an.y + (arr[i * 3 + 2] - pc.z) * an.z; if (d * inv < 0) { arr[i * 3] -= an.x * d * f; arr[i * 3 + 1] -= an.y * d * f; arr[i * 3 + 2] -= an.z * d * f; } }
    } else {
      for (let k = 0; k < vs.length; k += 2) {
        const i = vs[k], f = smoothFalloff(vs[k + 1]) * st;
        let dx = 0, dy = 0, dz = 0;
        if (t === 'draw') { const a = r * 0.08 * f * inv; dx = an.x * a; dy = an.y * a; dz = an.z * a; }
        else if (t === 'inflate') { const a = r * 0.06 * f * inv; dx = N.array[i * 3] * a; dy = N.array[i * 3 + 1] * a; dz = N.array[i * 3 + 2] * a; }
        else if (t === 'crease' || t === 'pinch') {
          const tx = c.x - arr[i * 3], ty = c.y - arr[i * 3 + 1], tz = c.z - arr[i * 3 + 2];
          const dn = tx * an.x + ty * an.y + tz * an.z;
          const px = tx - an.x * dn, py = ty - an.y * dn, pz = tz - an.z * dn;
          const pf = 0.22 * f * (t === 'pinch' ? inv : 1);
          dx = px * pf; dy = py * pf; dz = pz * pf;
          if (t === 'crease') { const a = -r * 0.07 * f * inv; dx += an.x * a; dy += an.y * a; dz += an.z * a; }
        }
        arr[i * 3] += dx; arr[i * 3 + 1] += dy; arr[i * 3 + 2] += dz;
      }
    }
    normalsDirty = true;
  }

  // grab moves the vertices caught at the start of the stroke with the mouse
  let grab = null;
  stroke = {
    kind: tool, lastPx: { x, y }, mods,
    dab(px, py) {
      if (tool === 'grab' && !stroke.mods.shift) {
        if (!grab) {
          const hit = pickSurface(o.id, px, py); if (!hit) return;
          const rW = B.radius * pixelSize(hit);
          const c = toLocal(hit), r = rW / scaleW;
          const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(viewDir().negate(), hit);
          const sets = [[c, gatherLocal(c, r)]];
          if (B.symX) { const cm = c.clone(); cm.x = -cm.x; if (Math.abs(c.x) > r * 0.05) sets.push([cm, gatherLocal(cm, r)]); }
          grab = { hit, plane, sets, orig: arr.slice() };
          return;
        }
        const ray = vpRay(px, py); const p = ray.intersectPlane(grab.plane, V()); if (!p) return;
        const dW = p.sub(grab.hit); const dL = dW.clone().transformDirection(Winv).multiplyScalar(dW.length() / scaleW);
        grab.sets.forEach(([, vs], si) => {
          const d = si === 0 ? dL : V(-dL.x, dL.y, dL.z);
          for (let k = 0; k < vs.length; k += 2) { const i = vs[k], f = smoothFalloff(vs[k + 1]) * Math.min(1, B.strength * 1.6); arr[i * 3] = grab.orig[i * 3] + d.x * f; arr[i * 3 + 1] = grab.orig[i * 3 + 1] + d.y * f; arr[i * 3 + 2] = grab.orig[i * 3 + 2] + d.z * f; }
        });
        normalsDirty = true; stroke.flush();
        return;
      }
      const hit = pickSurface(o.id, px, py); if (!hit) return;
      const rW = B.radius * pixelSize(hit), r = rW / scaleW;
      const c = toLocal(hit);
      dabAt(c, r);
      if (B.symX && Math.abs(c.x) > r * 0.02) { const cm = c.clone(); cm.x = -cm.x; dabAt(cm, r, true); }
      flag('sculpt-dab');
    },
    flush() {
      if (!normalsDirty) return;
      P.needsUpdate = true; g.computeVertexNormals(); normalsDirty = false; vp.dirty = true;
    },
    finish() {
      const after = arr.slice();
      const put = (a) => { arr.set(a); P.needsUpdate = true; g.computeVertexNormals(); vp.dirty = true; };
      pushUndo({ name: 'Sculpt stroke', undo: () => put(before), redo: () => put(after) });
      m.sculpted++;
      flag('sculpt-stroke'); flag('sculpt-' + (this.mods?.shift ? 'smooth' : tool));
      if (this.mods?.shift) flag('sculpt-smooth');
      if (this.mods?.ctrl) flag('sculpt-invert');
      blip('tick');
    },
  };
  if (tool === 'grab' && !mods.shift) stroke.dab(x, y); else { stroke.dab(x, y); stroke.flush(); }
  return true;
}
function vpRay(x, y) { const r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2(x / vp.width * 2 - 1, -(y / vp.height) * 2 + 1), vp.camera); return r.ray; }

// ---------------------------------------------------------------- F / Shift+F: resize the brush like Blender
export function brushSettings() { return app.mode === 'sculpt' ? app.brush.sculpt : app.brush.weight; }
