import * as THREE from 'three';
import { app, getObj } from './app.js';
import { worldMatrix } from './objects.js';
import { restMats, evalPose, boneMap } from './armature.js';
import { segDist, v3 } from './mathx.js';

export const meshData = (o) => app.meshes.get(o.mesh);

export function ensureGroup(o, name) {
  const m = meshData(o);
  if (!m.groups.has(name)) { m.groups.set(name, new Float32Array(m.geom.attributes.position.count)); m.groupOrder.push(name); }
  return m.groups.get(name);
}

/** Mesh vertex positions in the armature's space (rest). */
function vertsInArmatureSpace(o, arm) {
  const m = meshData(o), pos = m.geom.attributes.position, n = pos.count;
  const M = worldMatrix(arm).invert().multiply(worldMatrix(o));
  const out = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(M); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z; }
  return out;
}

/** Neighbour lists from the triangle index (vertices that share an edge). */
export function adjacency(m) {
  if (m.adj && m.adjFor === m.geom.index) return m.adj;
  const n = m.geom.attributes.position.count, idx = m.geom.index.array;
  const sets = Array.from({ length: n }, () => []);
  const add = (a, b) => { if (!sets[a].includes(b)) sets[a].push(b); };
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    add(a, b); add(b, a); add(b, c); add(c, b); add(a, c); add(c, a);
  }
  // pack into CSR arrays for speed
  let total = 0; for (const s of sets) total += s.length;
  const start = new Uint32Array(n + 1), list = new Uint32Array(total);
  let k = 0; for (let i = 0; i < n; i++) { start[i] = k; for (const j of sets[i]) list[k++] = j; } start[n] = k;
  m.adj = { start, list }; m.adjFor = m.geom.index;
  return m.adj;
}

/**
 * "With Automatic Weights" (our take on Blender's bone heat): each vertex is pulled by the bones
 * nearest to it, falling off fast with distance, then the weights are smoothed across the surface.
 */
export function autoWeights(o, arm, { smooth = 3 } = {}) {
  const m = meshData(o), n = m.geom.attributes.position.count;
  const P = vertsInArmatureSpace(o, arm);
  const bones = arm.bones.filter(b => b.deform);
  const segs = bones.map(b => [v3(b.head), v3(b.tail)]);
  const W = bones.map(() => new Float32Array(n));
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    p.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    let best = Infinity; const ds = new Float32Array(bones.length);
    for (let j = 0; j < bones.length; j++) { ds[j] = segDist(p, segs[j][0], segs[j][1])[0]; if (ds[j] < best) best = ds[j]; }
    let sum = 0;
    for (let j = 0; j < bones.length; j++) {
      const rel = (ds[j] + 1e-4) / (best + 1e-4);
      const w = rel > 2.2 ? 0 : 1 / Math.pow(rel, 6);
      W[j][i] = w; sum += w;
    }
    for (let j = 0; j < bones.length; j++) W[j][i] /= sum;
  }
  smoothGroups(m, W, smooth, 0.5);
  writeGroups(o, bones.map(b => b.name), W);
}

/** "With Envelope Weights": a bone owns vertices inside its envelope radius. */
export function envelopeWeights(o, arm) {
  const m = meshData(o), n = m.geom.attributes.position.count;
  const P = vertsInArmatureSpace(o, arm);
  const bones = arm.bones.filter(b => b.deform);
  const W = bones.map(() => new Float32Array(n));
  const p = new THREE.Vector3();
  for (let j = 0; j < bones.length; j++) {
    const h = v3(bones[j].head), t = v3(bones[j].tail), r = bones[j].envelope * Math.max(0.05, h.distanceTo(t)) * 2 + 0.05;
    for (let i = 0; i < n; i++) {
      p.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
      const d = segDist(p, h, t)[0];
      W[j][i] = d < r ? 1 - (d / r) * (d / r) : 0;
    }
  }
  writeGroups(o, bones.map(b => b.name), W);
}

export function emptyGroups(o, arm) {
  const m = meshData(o), n = m.geom.attributes.position.count;
  const bones = arm.bones.filter(b => b.deform);
  writeGroups(o, bones.map(b => b.name), bones.map(() => new Float32Array(n)));
}

function writeGroups(o, names, arrays) {
  const m = meshData(o);
  names.forEach((name, j) => {
    if (!m.groups.has(name)) m.groupOrder.push(name);
    m.groups.set(name, arrays[j]);
  });
  o.activeGroup = names[0] ?? null;
  m.dirtySkin = true; m.dirtyColors = true;
}

/** Laplacian smoothing of several weight arrays at once (they stay normalized if they were). */
export function smoothGroups(m, arrays, iterations = 1, factor = 0.5, mask = null) {
  const { start, list } = adjacency(m), n = m.geom.attributes.position.count;
  for (let it = 0; it < iterations; it++) {
    for (const W of arrays) {
      const copy = W.slice();
      for (let i = 0; i < n; i++) {
        if (mask && !mask[i]) continue;
        const s = start[i], e = start[i + 1]; if (e === s) continue;
        let acc = 0; for (let k = s; k < e; k++) acc += copy[list[k]];
        const f = mask ? factor * mask[i] : factor;
        W[i] = copy[i] * (1 - f) + (acc / (e - s)) * f;
      }
    }
  }
}

// ---------------------------------------------------------------- skin attributes for three.js
/**
 * Build skinIndex/skinWeight (4 strongest deforming groups per vertex) from the vertex groups.
 * Index 0 is a "rest" bone that never moves: vertices with no weight stay put, as in Blender.
 * `boneNames` is the order of bones in the three.js skeleton (index + 1).
 */
export function deriveSkin(o, boneNames, only = null) {
  const m = meshData(o), g = m.geom, n = g.attributes.position.count;
  if (!g.attributes.skinIndex || g.attributes.skinIndex.count !== n) {
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4), 4));
  }
  const SI = g.attributes.skinIndex.array, SW = g.attributes.skinWeight.array;
  const arr = [], idx = [];
  // boneNames[j] is null for bones that don't deform (their groups are ignored, as in Blender)
  boneNames.forEach((bn, j) => { const a = bn && m.groups.get(bn); if (a) { arr.push(a); idx.push(j + 1); } });
  const nb = arr.length;
  const bw = [0, 0, 0, 0], bi = [0, 0, 0, 0];
  const doVert = (i) => {
    bw[0] = bw[1] = bw[2] = bw[3] = 0; bi[0] = bi[1] = bi[2] = bi[3] = 0;
    for (let j = 0; j < nb; j++) {
      const w = arr[j][i]; if (w <= 1e-5) continue;
      if (w > bw[3]) {
        let k = 3; while (k > 0 && w > bw[k - 1]) { bw[k] = bw[k - 1]; bi[k] = bi[k - 1]; k--; }
        bw[k] = w; bi[k] = idx[j];
      }
    }
    const sum = bw[0] + bw[1] + bw[2] + bw[3];
    const o4 = i * 4;
    if (sum <= 1e-5) { SI[o4] = 0; SW[o4] = 1; SI[o4 + 1] = SI[o4 + 2] = SI[o4 + 3] = 0; SW[o4 + 1] = SW[o4 + 2] = SW[o4 + 3] = 0; return; }
    for (let k = 0; k < 4; k++) { SI[o4 + k] = bi[k]; SW[o4 + k] = bw[k] / sum; }
  };
  if (only) for (const i of only) doVert(i); else for (let i = 0; i < n; i++) doVert(i);
  g.attributes.skinIndex.needsUpdate = true; g.attributes.skinWeight.needsUpdate = true;
  m.dirtySkin = false;
}

// ---------------------------------------------------------------- weight colors (Blender's blue→red)
export function heat(w, out) {
  // blue (0) → cyan → green → yellow → red (1), like Blender's weight paint
  w = Math.max(0, Math.min(1, w));
  let r, g, b;
  if (w < 0.25) { const t = w / 0.25; r = 0; g = t; b = 1; }
  else if (w < 0.5) { const t = (w - 0.25) / 0.25; r = 0; g = 1; b = 1 - t; }
  else if (w < 0.75) { const t = (w - 0.5) / 0.25; r = t; g = 1; b = 0; }
  else { const t = (w - 0.75) / 0.25; r = 1; g = 1 - t; b = 0; }
  out[0] = r; out[1] = g; out[2] = b; return out;
}

export function updateColors(o, only = null) {
  const m = meshData(o), g = m.geom, n = g.attributes.position.count;
  if (!g.attributes.color || g.attributes.color.count !== n) g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  const C = g.attributes.color.array, W = o.activeGroup ? m.groups.get(o.activeGroup) : null;
  const c = [0, 0, 0];
  const doV = (i) => { heat(W ? W[i] : 0, c); C[i * 3] = c[0]; C[i * 3 + 1] = c[1]; C[i * 3 + 2] = c[2]; };
  if (only) for (const i of only) doV(i); else for (let i = 0; i < n; i++) doV(i);
  g.attributes.color.needsUpdate = true; m.dirtyColors = false;
}

/** Where every vertex is right now (after the armature bends it), in world space. CPU linear blend skinning. */
export function deformedPositions(o) {
  const m = meshData(o), g = m.geom, pos = g.attributes.position.array, n = g.attributes.position.count;
  const W = worldMatrix(o);
  const out = new Float32Array(n * 3);
  const arm = o.armMod && getObj(o.armMod);
  if (!arm || !g.attributes.skinIndex) {
    const e = W.elements;
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      out[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; out[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; out[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    return out;
  }
  const names = skeletonOrder(arm);
  const rest = restMats(arm), pose = evalPose(arm, { rest });
  const AW = worldMatrix(arm), rel = AW.clone().invert().multiply(W);
  const mats = [AW.clone().multiply(rel)]; // rest bone: stays with the mesh
  for (const nm of names) mats.push(AW.clone().multiply(pose.get(nm)).multiply(rest.get(nm).clone().invert()).multiply(rel));
  const E = mats.map(mm => mm.elements);
  const SI = g.attributes.skinIndex.array, SW = g.attributes.skinWeight.array;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    let ox = 0, oy = 0, oz = 0;
    for (let k = 0; k < 4; k++) {
      const w = SW[i * 4 + k]; if (!w) continue; const e = E[SI[i * 4 + k]] || E[0];
      ox += w * (e[0] * x + e[4] * y + e[8] * z + e[12]); oy += w * (e[1] * x + e[5] * y + e[9] * z + e[13]); oz += w * (e[2] * x + e[6] * y + e[10] * z + e[14]);
    }
    out[i * 3] = ox; out[i * 3 + 1] = oy; out[i * 3 + 2] = oz;
  }
  return out;
}

/** The bone order used for the three.js skeleton of an armature. */
export function skeletonOrder(arm) { return arm.bones.map(b => b.name); }
export function deformOrder(arm) { return arm.bones.map(b => b.deform ? b.name : null); }

export function normalizeVertex(m, i, keep) {
  let sum = 0, others = 0;
  for (const [name, a] of m.groups) { sum += a[i]; if (name !== keep) others += a[i]; }
  if (sum <= 1e-6) return;
  const kw = keep && m.groups.has(keep) ? m.groups.get(keep)[i] : 0;
  if (kw >= 1) { for (const [name, a] of m.groups) if (name !== keep) a[i] = 0; return; }
  if (others <= 1e-6) return;
  const f = (1 - kw) / others;
  for (const [name, a] of m.groups) if (name !== keep) a[i] *= f;
}

export function boneOwnsGroup(o, name) { const arm = o.armMod && getObj(o.armMod); return !!(arm && boneMap(arm).has(name)); }
