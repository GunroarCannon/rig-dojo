// Models: simple ones built in code, and the Lofi Samurai fighters (rigged in Mixamo) loaded from glTF.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { app, toast } from './core/app.js';
import { addMesh, addArmature, addEmpty, makeBone } from './core/objects.js';
import { rollFromMatrix, restMatrix, decomposeLRS, compatibleEuler, V } from './core/mathx.js';
import { insertKey } from './core/anim.js';

const BASE = import.meta.env.BASE_URL || '/';

// ---------------------------------------------------------------- textures made in code
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const noodleTex = () => canvasTex(256, 256, (x) => {
  // top half: body (orange with soft stripes), bottom-left: eye white, bottom-right: pupil
  const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, '#ffb35c'); g.addColorStop(1, '#f07a2d');
  x.fillStyle = g; x.fillRect(0, 0, 256, 128);
  x.fillStyle = 'rgba(160,60,20,.28)'; for (let i = 0; i < 9; i++) x.fillRect(0, 8 + i * 13, 256, 4);
  x.fillStyle = '#fbfbf5'; x.fillRect(0, 128, 128, 128);
  x.fillStyle = '#1b1b24'; x.fillRect(128, 128, 128, 128);
});
const ballTex = () => canvasTex(512, 256, (x, w, h) => {
  const cols = ['#ff5a5f', '#ffd447', '#3fb8ff', '#ffffff', '#5fd17a', '#ffffff'];
  for (let i = 0; i < 6; i++) { x.fillStyle = cols[i]; x.fillRect(i * w / 6, 0, w / 6 + 1, h); }
  x.fillStyle = '#fff'; x.beginPath(); x.ellipse(w / 2, 6, w / 2, 10, 0, 0, Math.PI * 2); x.fill(); x.beginPath(); x.ellipse(w / 2, h - 6, w / 2, 10, 0, 0, Math.PI * 2); x.fill();
});

function setUV(geo, u0, v0, u1, v1) {
  const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
}
function finish(geo, weld = true) {
  let g = geo.index ? geo : geo;
  if (weld) g = mergeVertices(g, 1e-5);
  g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------- procedural meshes
/** Noodle: a bendy tube friend with eyes. Stands on the floor, faces -Y (Blender's front). */
export function noodleGeometry(height = 2.2) {
  const pts = [];
  const N = 44, r = 0.26;
  for (let i = 0; i <= N; i++) {
    const t = i / N, z = t * height;
    let rad = r * (1 - 0.18 * t);
    if (t < 0.06) rad *= Math.sqrt(1 - ((0.06 - t) / 0.06) ** 2) * 0.55 + 0.45;
    if (t > 0.9) rad *= Math.sqrt(Math.max(0, 1 - ((t - 0.9) / 0.1) ** 2));
    pts.push(new THREE.Vector2(Math.max(0.0001, rad), z));
  }
  pts[0].x = 0.0001;
  const body = new THREE.LatheGeometry(pts, 32); body.rotateX(Math.PI / 2);
  setUV(body, 0, 0.5, 1, 1);
  const parts = [body];
  for (const sx of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.085, 16, 12); eye.translate(sx * 0.095, -0.17, height * 0.82); setUV(eye, 0.05, 0.05, 0.45, 0.45);
    const pup = new THREE.SphereGeometry(0.042, 12, 8); pup.translate(sx * 0.1, -0.235, height * 0.82); setUV(pup, 0.55, 0.05, 0.95, 0.45);
    parts.push(eye, pup);
  }
  for (const p of parts) { p.deleteAttribute('normal'); }
  const g = mergeGeometries(parts.map(p => p.index ? p.toNonIndexed() : p));
  return finish(g);
}

export const noodleTexture = () => noodleTex();
export const ballTexture = () => ballTex();

export function addNoodle(name = 'Noodle') {
  const o = addMesh(name, noodleGeometry(), { map: noodleTex(), color: 0xf2964a, kind: 'noodle' });
  return o;
}

/** Buddy: a little figure with arms out (T-pose), facing -Y, for rigging arms. */
export function buddyGeometry() {
  const parts = [];
  const torso = new THREE.CapsuleGeometry(0.3, 0.62, 8, 24); torso.rotateX(Math.PI / 2); torso.translate(0, 0, 1.0); setUV(torso, 0, 0.5, 1, 1); parts.push(torso);
  const head = new THREE.SphereGeometry(0.27, 24, 16); head.rotateX(Math.PI / 2); head.translate(0, 0, 1.72); setUV(head, 0, 0.5, 1, 1); parts.push(head);
  for (const sx of [-1, 1]) {
    const arm = new THREE.CapsuleGeometry(0.095, 0.82, 6, 16); arm.rotateZ(Math.PI / 2); arm.translate(sx * 0.78, 0, 1.3); setUV(arm, 0, 0.5, 1, 1); parts.push(arm);
    const leg = new THREE.CapsuleGeometry(0.12, 0.5, 6, 16); leg.rotateX(Math.PI / 2); leg.translate(sx * 0.15, 0, 0.37); setUV(leg, 0, 0.5, 1, 1); parts.push(leg);
    const eye = new THREE.SphereGeometry(0.065, 14, 10); eye.translate(sx * 0.09, -0.225, 1.77); setUV(eye, 0.05, 0.05, 0.45, 0.45); parts.push(eye);
    const pup = new THREE.SphereGeometry(0.032, 10, 8); pup.translate(sx * 0.094, -0.278, 1.77); setUV(pup, 0.55, 0.05, 0.95, 0.45); parts.push(pup);
  }
  for (const p of parts) p.deleteAttribute('normal');
  return finish(mergeGeometries(parts.map(p => p.index ? p.toNonIndexed() : p)));
}
export function addBuddy(name = 'Buddy') {
  return addMesh(name, buddyGeometry(), { map: buddyTex(), color: 0x7fb6ff, kind: 'buddy' });
}
const buddyTex = () => canvasTex(256, 256, (x) => {
  const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, '#8fd0ff'); g.addColorStop(1, '#4f8ee8');
  x.fillStyle = g; x.fillRect(0, 0, 256, 128);
  x.fillStyle = 'rgba(255,255,255,.18)'; for (let i = 0; i < 16; i++) x.fillRect(i * 16, 0, 6, 128);
  x.fillStyle = '#fbfbf5'; x.fillRect(0, 128, 128, 128); x.fillStyle = '#1b1b24'; x.fillRect(128, 128, 128, 128);
});
export const buddyTexture = () => buddyTex();
export function addBuddyRig(name = 'BuddyRig') {
  const bones = [makeBone('Spine', [0, 0, 0.62], [0, 0, 1.02]), makeBone('Chest', [0, 0, 1.02], [0, 0, 1.3], 'Spine', true), makeBone('Head', [0, 0, 1.3], [0, 0, 2.0], 'Chest', true)];
  const a = addArmature(name, bones); a.inFront = true; return a;
}

export function addBall(name = 'Ball') {
  const g = new THREE.SphereGeometry(0.5, 32, 20); g.rotateX(Math.PI / 2);
  const o = addMesh(name, finish(g, false), { map: ballTex(), color: 0xff6a5f, kind: 'ball' });
  o.loc = [0, 0, 0.5];
  return o;
}

export function addClay(name = 'Clay', detail = 56) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-5);
  g.scale(0.9, 0.85, 1.05);
  g.computeVertexNormals();
  const o = addMesh(name, g, { color: 0xc9a48c, kind: 'clay' });
  o.loc = [0, 0, 1.15];
  return o;
}

export function addPrimitive(kind) {
  let g, name, z = 0;
  if (kind === 'cube') { g = new THREE.BoxGeometry(2, 2, 2, 8, 8, 8); name = 'Cube'; z = 1; }
  else if (kind === 'sphere') { g = new THREE.SphereGeometry(1, 32, 16); g.rotateX(Math.PI / 2); name = 'Sphere'; z = 1; }
  else if (kind === 'cylinder') { g = new THREE.CylinderGeometry(0.5, 0.5, 2, 24, 20); g.rotateX(Math.PI / 2); name = 'Cylinder'; z = 1; }
  else if (kind === 'plane') { g = new THREE.PlaneGeometry(2, 2, 16, 16); name = 'Plane'; }
  else if (kind === 'monkeyish') { return addClay('Clay'); }
  const geo = g.index ? g : g;
  geo.deleteAttribute('uv');
  const w = mergeVertices(geo, 1e-5); w.computeVertexNormals();
  const o = addMesh(name, w, { color: 0xcccccc, kind, smooth: kind === 'sphere' || kind === 'cylinder' });
  o.loc = [0, 0, z];
  return o;
}

export function addNoodleRig(name = 'Armature') {
  const h = 2.2, n = 4, bones = [];
  for (let i = 0; i < n; i++) {
    const b = makeBone(i === 0 ? 'Bone' : `Bone.${String(i).padStart(3, '0')}`, [0, 0, 0.12 + i * (h - 0.3) / n], [0, 0, 0.12 + (i + 1) * (h - 0.3) / n], i ? bones[i - 1].name : null, i > 0);
    bones.push(b);
  }
  return addArmature(name, bones);
}

// ---------------------------------------------------------------- glTF characters (Lofi Samurai fighters)
const cache = new Map();
// Some hosts forbid WebAssembly; the meshopt decoder is then unavailable and the
// uncompressed copies of the models are used instead, so keep its failure quiet.
MeshoptDecoder.ready?.catch?.(() => {});
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
// Decode textures through <img> rather than fetch()+createImageBitmap, so pages whose
// security policy blocks fetching blob: URLs still get their textures.
{
  const parse = loader.parse.bind(loader);
  loader.parse = (...args) => {
    const cib = self.createImageBitmap;
    try { self.createImageBitmap = undefined; return parse(...args); } finally { self.createImageBitmap = cib; }
  };
}

export const CHARACTERS = {
  lofi: { file: 'models/lofi.glb', name: 'Lofi', blurb: 'Lofi the Yeti, the hero of Lofi Samurai' },
  blub: { file: 'models/blub.glb', name: 'Blub', blurb: 'Blub, a Lofi Samurai fighter' },
  bear: { file: 'models/bear.glb', name: 'Bear', blurb: 'Bear, a Lofi Samurai fighter' },
};
export const CLIPS = [
  ['idle', 'Idle (fight stance)'], ['idle~breathing-idle', 'Idle (breathing)'], ['walkF~walking-forward', 'Walk forward'],
  ['win~aj-victory-idle', 'Victory dance'], ['taunt~quick-formal-bow', 'Bow'], ['jump~jump-in-place', 'Jump'],
  ['5J', 'Sword combo'], ['hit~hit-reaction', 'Get hit'], ['dash', 'Run'],
];

export async function loadGLB(url) {
  if (cache.has(url)) return cache.get(url);
  const p = loader.loadAsync(BASE + url);
  cache.set(url, p);
  return p;
}

// Blender is Z up, glTF is Y up: turn +90° around X, like Blender's glTF importer.
const YUP_TO_ZUP = new THREE.Matrix4().makeRotationX(Math.PI / 2);

/** Bring in a rigged glTF character as an armature plus a mesh with vertex groups (like File > Import > glTF). */
export async function importCharacter(key, { withRig = true } = {}) {
  const info = CHARACTERS[key];
  const gltf = await loadGLB(info.file);
  let sk = null; gltf.scene.traverse(o => { if (o.isSkinnedMesh && !sk) sk = o; });
  gltf.scene.updateMatrixWorld(true);
  const src = sk.geometry, n = src.attributes.position.count;
  const bind = sk.bindMatrix.clone();
  // rest positions in bind space, then to Blender's Z up, standing on the floor
  const pos = new Float32Array(n * 3), v = V();
  let minZ = Infinity;
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(src.attributes.position, i).applyMatrix4(bind).applyMatrix4(YUP_TO_ZUP);
    pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z; if (v.z < minZ) minZ = v.z;
  }
  const lift = -minZ;
  for (let i = 0; i < n; i++) pos[i * 3 + 2] += lift;
  const C = new THREE.Matrix4().makeTranslation(0, 0, lift).multiply(YUP_TO_ZUP);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { uv[i * 2] = src.attributes.uv.getX(i); uv[i * 2 + 1] = src.attributes.uv.getY(i); }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const nm = new THREE.Matrix3().getNormalMatrix(C.clone().multiply(bind)), nor = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(src.attributes.normal, i).applyMatrix3(nm).normalize(); nor[i * 3] = v.x; nor[i * 3 + 1] = v.y; nor[i * 3 + 2] = v.z; }
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(src.index.array), 1));
  geo.computeBoundingSphere();
  const welded = geo;
  const mat = sk.material;
  const tex = mat.map || null; if (tex) tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = addMesh(info.name, welded, { map: tex, color: 0xd8d8e0, kind: 'character' });
  mesh.character = key;
  if (!withRig) return { mesh };

  // armature from the skeleton's bind pose
  const tb = sk.skeleton.bones, inv = sk.skeleton.boneInverses;
  const rests = tb.map((b, i) => { const R = C.clone().multiply(inv[i].clone().invert()); return unscale(R); });
  const bones = tb.map((b, i) => {
    const R = rests[i], head = V().setFromMatrixPosition(R);
    const y = V().setFromMatrixColumn(R, 1).normalize();
    const kids = tb.map((c, j) => [c, j]).filter(([c]) => c.parent === b);
    let len = 0;
    if (kids.length) { for (const [, j] of kids) { const d = V().setFromMatrixPosition(rests[j]).sub(head).dot(y); if (d > len) len = d; } }
    if (len < 1e-3) { const p = tb.indexOf(b.parent); len = p >= 0 ? Math.max(0.02, V().setFromMatrixPosition(rests[p]).distanceTo(head) * 0.6) : 0.1; }
    const tail = head.clone().addScaledVector(y, len);
    const bone = makeBone(b.name, head.toArray(), tail.toArray(), b.parent?.isBone ? b.parent.name : null, false);
    bone.roll = rollFromMatrix(y, R);
    return bone;
  });
  // connected when a child's head sits on the parent's tail
  for (const b of bones) { const p = bones.find(x => x.name === b.parent); if (p && V(...p.tail).distanceTo(V(...b.head)) < 1e-3) b.connected = true; }
  const arm = addArmature(info.name + 'Rig', bones);
  arm.inFront = true; arm.character = key;
  mesh.parent = arm.id; mesh.armMod = arm.id;
  // vertex groups from skinIndex/skinWeight
  const SI = src.attributes.skinIndex, SW = src.attributes.skinWeight;
  const m = app.meshes.get(mesh.mesh);
  const groups = tb.map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const w = comp(SW, i, k); if (w > 0) groups[comp(SI, i, k)][i] += w; }
  tb.forEach((b, j) => { if (groups[j].some(x => x > 0)) { m.groups.set(b.name, groups[j]); m.groupOrder.push(b.name); } });
  mesh.activeGroup = m.groupOrder.find(nm => /LeftArm$/.test(nm)) || m.groupOrder[0];
  m.dirtySkin = true;
  arm.clipSource = key;
  app._charCtx ||= {}; app._charCtx[key] = { gltf, C };
  return { mesh, arm };
}

/** After opening a saved project: make the character's clips available again. */
export async function attachClips(key) {
  const gltf = await loadGLB(CHARACTERS[key].file);
  let sk = null; gltf.scene.traverse(o => { if (o.isSkinnedMesh && !sk) sk = o; });
  gltf.scene.updateMatrixWorld(true);
  const pos = sk.geometry.attributes.position, v = V(); let minZ = Infinity;
  for (let i = 0; i < pos.count; i += 7) { v.fromBufferAttribute(pos, i).applyMatrix4(sk.bindMatrix).applyMatrix4(YUP_TO_ZUP); minZ = Math.min(minZ, v.z); }
  const C = new THREE.Matrix4().makeTranslation(0, 0, -minZ).multiply(YUP_TO_ZUP);
  app._charCtx ||= {}; app._charCtx[key] = { gltf, C };
}
function unscale(M) {
  const p = V(), q = new THREE.Quaternion(), s = V(); M.decompose(p, q, s);
  return new THREE.Matrix4().compose(p, q, V(1, 1, 1));
}
const comp = (a, i, k) => k === 0 ? a.getX(i) : k === 1 ? a.getY(i) : k === 2 ? a.getZ(i) : a.getW(i);

/**
 * Turn one of the fighter's Mixamo clips into keyframes on our armature (one key per frame, Linear),
 * the same thing Blender shows after importing a mocap or Mixamo animation.
 */
export async function bakeClip(arm, clipName, startFrame = 1) {
  const ctx = app._charCtx?.[arm.clipSource]; if (!ctx) { toast('This armature has no clips to load', 'warn'); return 0; }
  const { gltf, C } = ctx;
  const clip = gltf.animations.find(a => a.name === clipName) || gltf.animations.find(a => a.name.startsWith(clipName));
  if (!clip) return 0;
  const idle = gltf.animations.find(a => a.name === 'idle') || clip;
  let sk = null; gltf.scene.traverse(o => { if (o.isSkinnedMesh && !sk) sk = o; });
  const tb = sk.skeleton.bones;
  const byName = new Map(tb.map(b => [b.name, b]));
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const sample = (c, t) => { mixer.stopAllAction(); const a = mixer.clipAction(c); a.reset().play(); mixer.setTime(t); gltf.scene.updateMatrixWorld(true); };
  // offset so the standing pose sits where the rest pose does
  sample(idle, 0);
  const root = arm.bones.find(b => !b.parent && byName.has(b.name)) || arm.bones[0];
  const restH = V().setFromMatrixPosition(restMatrix(root));
  const wH = V().setFromMatrixPosition(C.clone().multiply(byName.get(root.name).matrixWorld));
  const off = new THREE.Matrix4().makeTranslation(0, 0, restH.z - wH.z);
  const CC = off.multiply(C);
  const frames = Math.max(2, Math.round(clip.duration * app.fps));
  // clear old keys on these bones
  arm.action = { name: clipName, fcurves: [] };
  const rests = new Map(arm.bones.map(b => [b.name, restMatrix(b)]));
  const prevRot = new Map();
  const locVaries = new Map();
  const samples = [];
  for (let f = 0; f <= frames; f++) {
    sample(clip, Math.min(clip.duration, f / app.fps));
    const P = new Map();
    const row = [];
    for (const b of topoBones(arm)) {
      const t3 = byName.get(b.name); if (!t3) continue;
      const Pi = unscale(CC.clone().multiply(t3.matrixWorld));
      P.set(b.name, Pi);
      const frame = b.parent && P.has(b.parent) ? P.get(b.parent).clone().multiply(rests.get(b.parent).clone().invert().multiply(rests.get(b.name))) : rests.get(b.name).clone();
      const d = decomposeLRS(frame.invert().multiply(Pi), prevRot.get(b.name));
      d.rot = compatibleEuler(d.rot, prevRot.get(b.name) || d.rot);
      prevRot.set(b.name, d.rot);
      row.push([b.name, d]);
      if (Math.hypot(...d.loc) > 1e-3) locVaries.set(b.name, true);
    }
    samples.push(row);
  }
  samples.forEach((row, f) => {
    for (const [bn, d] of row) {
      for (let k = 0; k < 3; k++) insertKey(arm, bn, 'rot', k, startFrame + f, d.rot[k], 'LINEAR');
      if (locVaries.get(bn)) for (let k = 0; k < 3; k++) insertKey(arm, bn, 'loc', k, startFrame + f, d.loc[k], 'LINEAR');
    }
  });
  mixer.stopAllAction();
  return frames;
}

function topoBones(arm) { const out = [], seen = new Set(); const m = new Map(arm.bones.map(b => [b.name, b])); const visit = (b) => { if (seen.has(b.name)) return; if (b.parent && m.has(b.parent)) visit(m.get(b.parent)); seen.add(b.name); out.push(b); }; arm.bones.forEach(visit); return out; }

export async function addProp(file, name) {
  const gltf = await loadGLB(file);
  const meshes = []; gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => { if (o.isMesh) meshes.push(o); });
  const geos = meshes.map(mm => { const g = mm.geometry.clone(); for (const k of Object.keys(g.attributes)) if (!['position', 'uv', 'normal'].includes(k)) g.deleteAttribute(k); g.applyMatrix4(mm.matrixWorld); g.applyMatrix4(YUP_TO_ZUP); return toFloat(g); });
  const g = geos.length > 1 ? mergeGeometries(geos) : geos[0];
  const w = mergeVertices(g, 1e-5); w.computeVertexNormals();
  w.computeBoundingBox(); const bb = w.boundingBox; w.translate(-(bb.min.x + bb.max.x) / 2, -(bb.min.y + bb.max.y) / 2, -bb.min.z);
  const tex = meshes[0].material.map || null; if (tex) tex.colorSpace = THREE.SRGBColorSpace;
  return addMesh(name, w, { map: tex, color: 0xbbbbbb, kind: 'prop' });
}
function toFloat(g) {
  const out = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(g.attributes)) { const arr = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = comp(a, i, c); out.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize)); }
  if (g.index) out.setIndex(Array.from(g.index.array));
  return out;
}
export const PROPS = { katana: ['models/katana.glb', 'Katana'], kasa: ['models/kasa.glb', 'Kasa hat'], lantern: ['models/paperlantern.glb', 'Paper lantern'], dummy: ['models/dummy.glb', 'Training dummy'] };

export { addEmpty };
