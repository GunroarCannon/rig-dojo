import * as THREE from 'three';
import { app, getObj, on, emit, flag } from '../core/app.js';
import { worldMatrix } from '../core/objects.js';
import { evalPose, restMats, boneLen, headOf, tailOf, activeBone } from '../core/armature.js';
import { deriveSkin, updateColors, skeletonOrder, deformOrder } from '../core/weights.js';
import { restMatrix, V } from '../core/mathx.js';

export const vp = {
  renderer: null, scene: null, camera: null, persp: null, ortho: null, canvas: null,
  target: new THREE.Vector3(0, 0, 0.9), dist: 6.5, yaw: 0.78, pitch: 1.13, isOrtho: false,
  nodes: new Map(), width: 1, height: 1, dirty: true, poses: new Map(), fps: 0,
};

// ---------------------------------------------------------------- setup
export function initViewport(canvas) {
  vp.canvas = canvas;
  const r = vp.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  r.outputColorSpace = THREE.SRGBColorSpace;
  const s = vp.scene = new THREE.Scene();
  s.background = new THREE.Color(0x3a3a3a);
  vp.persp = new THREE.PerspectiveCamera(39.6, 1, 0.01, 500);
  vp.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -500, 500);
  vp.camera = vp.persp;
  for (const c of [vp.persp, vp.ortho]) c.up.set(0, 0, 1);

  // studio-ish light, like Blender's solid view: a soft dome plus a key light that follows the view
  s.add(new THREE.HemisphereLight(0xf2f2f2, 0x3a3a3a, 1.05));
  vp.key = new THREE.DirectionalLight(0xffffff, 2.3); s.add(vp.key); s.add(vp.key.target);
  vp.fill = new THREE.DirectionalLight(0xffffff, 0.55); s.add(vp.fill); s.add(vp.fill.target);

  // floor grid with red X and green Y lines
  const grid = vp.grid = new THREE.Group();
  const minor = new THREE.GridHelper(40, 40, 0x4e4e4e, 0x4a4a4a); minor.rotation.x = Math.PI / 2; minor.material.transparent = true; minor.material.opacity = .8;
  grid.add(minor);
  const axisLine = (a, b, c) => { const g = new THREE.BufferGeometry().setFromPoints([a, b]); const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: c })); l.renderOrder = 1; return l; };
  grid.add(axisLine(V(-20, 0, 0.0005), V(20, 0, 0.0005), 0x9b3040), axisLine(V(0, -20, 0.0005), V(0, 20, 0.0005), 0x5a8a2a));
  s.add(grid);
  vp.helpers = new THREE.Group(); s.add(vp.helpers);  // motion paths, IK lines, relationship lines
  vp.labels = document.createElement('div'); vp.labels.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:2;font-size:11px';
  canvas.parentElement.appendChild(vp.labels);

  on('changed', () => { vp.dirty = true; });
  on('restored', () => { vp.dirty = true; for (const n of vp.nodes.values()) n.sig = null; });
  resize();
  new ResizeObserver(resize).observe(canvas);
}

export function resize() {
  const c = vp.canvas; const w = Math.max(2, c.clientWidth), h = Math.max(2, c.clientHeight);
  vp.width = w; vp.height = h;
  vp.renderer.setSize(w, h, false);
  vp.persp.aspect = w / h; vp.persp.updateProjectionMatrix();
  vp.dirty = true;
}

// ---------------------------------------------------------------- camera (Blender turntable, Z up)
export function updateCamera() {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(vp.pitch, 0, vp.yaw, 'ZXY'));
  const fwd = V(0, 0, -1).applyQuaternion(q);
  const pos = vp.target.clone().addScaledVector(fwd, -vp.dist);
  const h = vp.dist * Math.tan(THREE.MathUtils.degToRad(vp.persp.fov / 2));
  const aspect = vp.width / vp.height;
  Object.assign(vp.ortho, { left: -h * aspect, right: h * aspect, top: h, bottom: -h });
  vp.ortho.near = -500; vp.ortho.far = 500; vp.ortho.updateProjectionMatrix();
  vp.persp.near = Math.max(0.005, vp.dist / 300); vp.persp.far = vp.dist * 60 + 50; vp.persp.updateProjectionMatrix();
  for (const c of [vp.persp, vp.ortho]) { c.position.copy(pos); c.quaternion.copy(q); c.updateMatrixWorld(); }
  vp.camera = vp.isOrtho ? vp.ortho : vp.persp;
  // in orthographic side views Blender draws the grid in the view plane
  const side = vp.isOrtho && Math.abs(vp.pitch - Math.PI / 2) < 0.02;
  const frontish = side && Math.abs(Math.sin(vp.yaw)) < 0.02, rightish = side && Math.abs(Math.cos(vp.yaw)) < 0.02;
  vp.grid.rotation.set(frontish ? Math.PI / 2 : 0, rightish ? Math.PI / 2 : 0, 0);
  // key light from upper left of the view, fill from the right
  const right = V(1, 0, 0).applyQuaternion(q), up = V(0, 1, 0).applyQuaternion(q);
  vp.key.position.copy(pos).addScaledVector(right, -vp.dist * .6).addScaledVector(up, vp.dist * .8); vp.key.target.position.copy(vp.target);
  vp.fill.position.copy(pos).addScaledVector(right, vp.dist).addScaledVector(up, -vp.dist * .2); vp.fill.target.position.copy(vp.target);
}
export const viewDir = () => V(0, 0, -1).applyQuaternion(vp.camera.quaternion);

export function orbit(dx, dy) {
  vp.yaw -= dx * 0.0085; vp.pitch = THREE.MathUtils.clamp(vp.pitch - dy * 0.0085, 0.0001, Math.PI - 0.0001);
  app.flags.orbited = (app.flags.orbited || 0) + Math.abs(dx) + Math.abs(dy); emit('flag', 'orbited'); vp.dirty = true;
  if (vp.isOrtho && vp.autoPersp) { vp.isOrtho = false; vp.autoPersp = false; }
}
export function pan(dx, dy) {
  const s = 2 * vp.dist * Math.tan(THREE.MathUtils.degToRad(vp.persp.fov / 2)) / vp.height;
  const q = vp.camera.quaternion;
  vp.target.addScaledVector(V(1, 0, 0).applyQuaternion(q), -dx * s).addScaledVector(V(0, 1, 0).applyQuaternion(q), dy * s);
  app.flags.panned = (app.flags.panned || 0) + Math.abs(dx) + Math.abs(dy); emit('flag', 'panned'); vp.dirty = true;
}
export function zoom(factor) {
  vp.dist = THREE.MathUtils.clamp(vp.dist * factor, 0.05, 300);
  flag('zoomed'); vp.dirty = true;
}
/** Numpad views. Ortho switches on for side views, like Blender's "Auto Perspective". */
export function setView(name) {
  const views = { front: [0, Math.PI / 2], back: [Math.PI, Math.PI / 2], right: [Math.PI / 2, Math.PI / 2], left: [-Math.PI / 2, Math.PI / 2], top: [0, 0.0001], bottom: [0, Math.PI - 0.0001] };
  const v = views[name]; if (!v) return;
  vp.yaw = v[0]; vp.pitch = v[1];
  if (!vp.isOrtho) { vp.isOrtho = true; vp.autoPersp = true; }
  emit('flag', 'view-' + name); app.flags['view_' + name] = true; vp.dirty = true;
}
export function frameBox(box) {
  if (box.isEmpty()) return;
  const sph = box.getBoundingSphere(new THREE.Sphere());
  vp.target.copy(sph.center);
  vp.dist = Math.max(0.3, sph.radius / Math.sin(THREE.MathUtils.degToRad(vp.persp.fov / 2)) * 1.15);
  vp.dirty = true;
}

// ---------------------------------------------------------------- shared geometry & materials
const octaGeo = (() => {
  const w = 0.1, g = new THREE.BufferGeometry();
  const P = [[0, 0, 0], [0, 1, 0], [w, w, 0], [0, w, w], [-w, w, 0], [0, w, -w]];
  const F = [[0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 2], [1, 3, 2], [1, 4, 3], [1, 5, 4], [1, 2, 5]];
  const pos = []; for (const f of F) for (const i of f) pos.push(...P[i]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
})();
const octaEdges = (() => {
  const w = 0.1, P = [[0, 0, 0], [0, 1, 0], [w, w, 0], [0, w, w], [-w, w, 0], [0, w, -w]];
  const E = [[0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [1, 3], [1, 4], [1, 5], [2, 3], [3, 4], [4, 5], [5, 2]];
  const pos = []; for (const e of E) for (const i of e) pos.push(...P[i]);
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
})();
const sphereGeo = new THREE.SphereGeometry(1, 14, 10);
const stickGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 8).translate(0, 0.5, 0);

export const COLORS = {
  boneSolid: 0x9a9a9a, boneWire: 0x111111,
  poseSel: 0x5ca8ff, poseActive: 0xbfe3ff, editSel: 0xf29a3c, editActive: 0xffd48a,
  objSel: 0xf15800, objActive: 0xffaa40, ik: 0xe8d04a, ikSel: 0xffe98a,
};

let _matcap = null;
function clayMatcap() {
  if (_matcap) return _matcap;
  // a warm clay matcap: light from the upper left, dark rim, so every bump shows
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#1a0f0b'; x.fillRect(0, 0, 256, 256);
  const g = x.createRadialGradient(92, 78, 4, 128, 128, 126);
  g.addColorStop(0, '#fff1e6'); g.addColorStop(0.18, '#e7b89c'); g.addColorStop(0.5, '#a9704f'); g.addColorStop(0.82, '#4f2c1e'); g.addColorStop(1, '#1f120c');
  x.fillStyle = g; x.beginPath(); x.arc(128, 128, 127, 0, Math.PI * 2); x.fill();
  const rim = x.createRadialGradient(150, 160, 90, 128, 128, 128); rim.addColorStop(0, 'rgba(120,150,200,0)'); rim.addColorStop(1, 'rgba(120,150,200,.22)');
  x.fillStyle = rim; x.beginPath(); x.arc(128, 128, 127, 0, Math.PI * 2); x.fill();
  _matcap = new THREE.CanvasTexture(c); _matcap.colorSpace = THREE.SRGBColorSpace; return _matcap;
}

/** Screen-space outline material (back faces pushed out along the normal by a few pixels). */
function outlineMaterial(color) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, depthWrite: true });
  m.userData.uniforms = { uPx: { value: 2.2 }, uRes: { value: new THREE.Vector2(1, 1) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = 'uniform float uPx; uniform vec2 uRes;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      #ifdef USE_SKINNING
        vec3 oN = objectNormal;
      #else
        vec3 oN = normal;
      #endif
      vec3 vN = normalize(normalMatrix * oN);
      vec2 dir = vN.xy; float l = length(dir); dir = l > 1e-4 ? dir / l : vec2(0.0);
      gl_Position.xy += dir * uPx * 2.0 * gl_Position.w / uRes;`);
  };
  return m;
}

// ---------------------------------------------------------------- building three.js nodes from objects
function meshMaterial(o, m, node) {
  const isActive = app.activeId === o.id;
  const mode = isActive ? app.mode : 'object';
  const key = [app.shading, mode, app.xray, !!m.map, o.smooth].join('|');
  if (node.matKey === key) return node.mats.main;
  node.matKey = key;
  let mat;
  if (mode === 'weight') mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  else if (mode === 'sculpt') mat = new THREE.MeshMatcapMaterial({ matcap: clayMatcap(), flatShading: false });
  else if (app.shading === 'wire') mat = new THREE.MeshBasicMaterial({ color: 0x111111, wireframe: true, transparent: true, opacity: 0.55 });
  else if (app.shading === 'material' && m.map) mat = new THREE.MeshStandardMaterial({ map: m.map, roughness: 0.75, metalness: 0 });
  else mat = new THREE.MeshStandardMaterial({ color: m.color, roughness: 0.78, metalness: 0, flatShading: !o.smooth });
  if (app.xray && mode !== 'weight' && mode !== 'sculpt' && app.shading !== 'wire') { mat.transparent = true; mat.opacity = 0.42; mat.depthWrite = false; }
  node.mats.main?.dispose?.();
  node.mats.main = mat;
  return mat;
}

function buildMeshNode(o) {
  const m = app.meshes.get(o.mesh);
  const arm = o.armMod && getObj(o.armMod);
  const skinned = !!(arm && arm.type === 'armature');
  const node = { kind: 'mesh', skinned, armId: skinned ? arm.id : null, mats: {}, geomUuid: m.geom.uuid };
  const mat = meshMaterial(o, m, node);
  let mesh, outline;
  if (skinned) {
    mesh = new THREE.SkinnedMesh(m.geom, mat);
    outline = new THREE.SkinnedMesh(m.geom, outlineMaterial(COLORS.objSel));
    m.dirtySkin = true;
  } else {
    mesh = new THREE.Mesh(m.geom, mat);
    outline = new THREE.Mesh(m.geom, outlineMaterial(COLORS.objSel));
  }
  for (const x of [mesh, outline]) { x.matrixAutoUpdate = false; x.frustumCulled = false; x.userData.objId = o.id; }
  outline.visible = false; outline.renderOrder = -1;
  node.mesh = mesh; node.outline = outline;
  node.root = new THREE.Group(); node.root.add(mesh, outline);
  return node;
}

function boneSig(arm) { return JSON.stringify(arm.bones.map(b => [b.name, b.parent, b.head, b.tail, b.roll, b.deform])); }

function buildArmatureNode(o) {
  const node = { kind: 'armature', root: new THREE.Group(), bonesVis: new Map(), sig: boneSig(o) };
  node.root.matrixAutoUpdate = false;
  // the skeleton: bone 0 is a "rest" bone for vertices with no weights
  const restBone = new THREE.Bone(); restBone.matrixAutoUpdate = false;
  const bones = [restBone], inverses = [new THREE.Matrix4()];
  const rest = restMats(o);
  for (const b of o.bones) {
    const tb = new THREE.Bone(); tb.name = b.name; tb.matrixAutoUpdate = false; bones.push(tb);
    inverses.push(rest.get(b.name).clone().invert());
  }
  for (const tb of bones) node.root.add(tb);
  node.skeleton = new THREE.Skeleton(bones, inverses);
  node.threeBones = bones;
  // visuals
  node.vis = new THREE.Group(); node.root.add(node.vis);
  for (const b of o.bones) {
    const solidMat = new THREE.MeshLambertMaterial({ color: COLORS.boneSolid, emissive: 0x222222 });
    const wireMat = new THREE.LineBasicMaterial({ color: COLORS.boneWire });
    const solid = new THREE.Mesh(octaGeo, solidMat), wire = new THREE.LineSegments(octaEdges, wireMat);
    const stick = new THREE.Mesh(stickGeo, solidMat);
    const h = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: 0x222222 }));
    const t = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: 0x222222 }));
    for (const x of [solid, wire, stick, h, t]) { x.matrixAutoUpdate = false; x.userData.objId = o.id; x.userData.bone = b.name; node.vis.add(x); }
    node.bonesVis.set(b.name, { solid, wire, stick, h, t, solidMat, wireMat });
  }
  return node;
}

function buildEmptyNode(o) {
  const node = { kind: 'empty', root: new THREE.Group(), mats: [] };
  const s = 1;
  const pts = o.display === 'cube'
    ? [[-s, -s, -s], [s, -s, -s], [s, -s, -s], [s, s, -s], [s, s, -s], [-s, s, -s], [-s, s, -s], [-s, -s, -s], [-s, -s, s], [s, -s, s], [s, -s, s], [s, s, s], [s, s, s], [-s, s, s], [-s, s, s], [-s, -s, s], [-s, -s, -s], [-s, -s, s], [s, -s, -s], [s, -s, s], [s, s, -s], [s, s, s], [-s, s, -s], [-s, s, s]]
    : o.display === 'sphere' ? circlePts() : [[-s, 0, 0], [s, 0, 0], [0, -s, 0], [0, s, 0], [0, 0, -s], [0, 0, s]];
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
  const mat = new THREE.LineBasicMaterial({ color: 0x111111, depthTest: true });
  const l = new THREE.LineSegments(g, mat); l.matrixAutoUpdate = false; l.userData.objId = o.id;
  node.line = l; node.mat = mat; node.root.add(l);
  return node;
}
function circlePts() {
  const out = [], N = 32;
  for (const ax of [0, 1, 2]) for (let i = 0; i < N; i++) {
    const a0 = i / N * Math.PI * 2, a1 = (i + 1) / N * Math.PI * 2;
    const p = (a) => ax === 0 ? [0, Math.cos(a), Math.sin(a)] : ax === 1 ? [Math.cos(a), 0, Math.sin(a)] : [Math.cos(a), Math.sin(a), 0];
    out.push(p(a0), p(a1));
  }
  return out;
}

function nodeFor(o) {
  let n = vp.nodes.get(o.id);
  const m = o.type === 'mesh' ? app.meshes.get(o.mesh) : null;
  const wantSkinned = o.type === 'mesh' && !!(o.armMod && getObj(o.armMod)?.type === 'armature');
  const stale = n && (n.kind !== o.type
    || (o.type === 'mesh' && (n.skinned !== wantSkinned || n.armId !== (wantSkinned ? o.armMod : null) || n.geomUuid !== m.geom.uuid))
    || (o.type === 'armature' && n.sig !== boneSig(o))
    || (o.type === 'empty' && n.display !== o.display));
  if (stale) { disposeNode(n); vp.nodes.delete(o.id); n = null; }
  if (!n) {
    n = o.type === 'mesh' ? buildMeshNode(o) : o.type === 'armature' ? buildArmatureNode(o) : buildEmptyNode(o);
    n.display = o.display;
    vp.scene.add(n.root); vp.nodes.set(o.id, n);
    // meshes bound to a rebuilt armature need its new skeleton
    if (o.type === 'armature') for (const c of app.objects) if (c.armMod === o.id) { const cn = vp.nodes.get(c.id); if (cn) cn.boundTo = null; }
  }
  return n;
}
function disposeNode(n) {
  vp.scene.remove(n.root);
  n.root.traverse(x => { if (x.material && x.material !== n.mats?.main) { (Array.isArray(x.material) ? x.material : [x.material]).forEach(mm => mm.dispose()); } });
  n.mats?.main?.dispose?.();
  n.skeleton?.dispose?.();
}

// ---------------------------------------------------------------- per-frame sync
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
export function syncScene() {
  const alive = new Set(app.objects.map(o => o.id));
  for (const [id, n] of vp.nodes) if (!alive.has(id)) { disposeNode(n); vp.nodes.delete(id); }
  vp.poses.clear();
  // armatures first: meshes need their poses
  const order = [...app.objects].sort((a, b) => (a.type === 'armature' ? 0 : 1) - (b.type === 'armature' ? 0 : 1));
  for (const o of order) {
    const n = nodeFor(o);
    n.root.visible = o.visible !== false;
    if (o.type === 'armature') syncArmature(o, n);
    else if (o.type === 'mesh') syncMesh(o, n);
    else syncEmpty(o, n);
  }
  syncHelpers();
}

function selColor(o) { return app.activeId === o.id ? COLORS.objActive : COLORS.objSel; }

function syncMesh(o, n) {
  const m = app.meshes.get(o.mesh);
  const W = worldMatrix(o);
  n.mesh.material = meshMaterial(o, m, n);
  n.mesh.matrix.copy(W); n.outline.matrix.copy(W);
  const isSel = app.selected.has(o.id);
  n.outline.visible = isSel && app.mode !== 'sculpt' && app.mode !== 'weight' && app.shading !== 'wire';
  if (n.outline.visible) { n.outline.material.color.setHex(selColor(o)); n.outline.material.userData.uniforms.uRes.value.set(vp.width, vp.height); n.outline.material.userData.uniforms.uPx.value = app.activeId === o.id ? 2.4 : 1.8; }
  if (n.skinned) {
    const arm = getObj(n.armId), an = vp.nodes.get(n.armId);
    if (an) {
      if (n.boundTo !== an.skeleton) { n.mesh.bind(an.skeleton, new THREE.Matrix4()); n.outline.bind(an.skeleton, new THREE.Matrix4()); n.boundTo = an.skeleton; m.dirtySkin = true; }
      const rel = worldMatrix(arm).invert().multiply(W);
      n.mesh.bindMatrix.copy(rel); n.outline.bindMatrix.copy(rel);
      if (m.dirtySkin || !m.geom.attributes.skinIndex) deriveSkin(o, deformOrder(arm));
    }
  }
  if (app.mode === 'weight' && app.activeId === o.id && (m.dirtyColors || !m.geom.attributes.color)) updateColors(o);
  n.mesh.visible = true;
}

function syncEmpty(o, n) {
  const W = worldMatrix(o).multiply(_m.makeScale(o.size, o.size, o.size));
  n.line.matrix.copy(W);
  n.mat.color.setHex(app.selected.has(o.id) ? selColor(o) : 0x111111);
  n.mat.depthTest = !o.inFront;
  n.line.renderOrder = o.inFront ? 10 : 0;
}

function syncArmature(o, n) {
  const W = worldMatrix(o);
  n.root.matrix.copy(W);
  const rest = restMats(o);
  const posing = app.mode !== 'edit' || app.activeId !== o.id;
  const pose = posing ? evalPose(o, { rest }) : rest;
  vp.poses.set(o.id, pose);
  // drive the three.js skeleton
  o.bones.forEach((b, i) => { const tb = n.threeBones[i + 1]; tb.matrix.copy(pose.get(b.name)); });
  n.root.updateMatrixWorld(true);
  n.skeleton.update();
  // visuals
  const isActive = app.activeId === o.id, objSel = app.selected.has(o.id);
  const mode = isActive ? app.mode : 'object';
  const showBones = o.visible !== false && !(app.mode === 'weight' && !isArmatureOfActiveWeight(o));
  const front = o.inFront || app.xray;
  const act = activeBone(o);
  const ikBones = new Set(); for (const b of o.bones) if (b.constraints.some(c => c.type === 'IK' && c.enabled !== false)) ikBones.add(b.name);
  for (const b of o.bones) {
    const v = n.bonesVis.get(b.name); if (!v) continue;
    const M = pose.get(b.name), len = Math.max(1e-4, boneLen(b));
    _m2.copy(M).multiply(_m.makeScale(len, len, len));
    const stick = o.display === 'stick';
    v.solid.visible = v.wire.visible = showBones && !b.hide && !stick;
    v.stick.visible = showBones && !b.hide && stick;
    v.solid.matrix.copy(_m2); v.wire.matrix.copy(_m2); v.stick.matrix.copy(_m2);
    let solid = COLORS.boneSolid, wire = COLORS.boneWire;
    if (mode === 'pose' || mode === 'weight') {
      if (ikBones.has(b.name)) solid = b.sel ? COLORS.ikSel : COLORS.ik;
      if (b.sel) { solid = act === b ? COLORS.poseActive : COLORS.poseSel; wire = act === b ? 0xffffff : 0x2a5fa8; }
    } else if (mode === 'edit') {
      if (b.sel) { solid = act === b ? COLORS.editActive : COLORS.editSel; wire = act === b ? 0xffffff : 0x8a4a12; }
    } else if (objSel) { wire = selColor(o); }
    v.solidMat.color.setHex(solid); v.wireMat.color.setHex(wire);
    v.solidMat.opacity = mode === 'weight' ? 0.55 : 1; v.solidMat.transparent = mode === 'weight';
    // joints in Edit Mode
    const showJ = showBones && mode === 'edit' && !b.hide;
    const jr = Math.max(0.006, len * 0.065);
    v.h.visible = v.t.visible = showJ;
    if (showJ) {
      const h = headOf(M), t = tailOf(M, b);
      v.h.matrix.makeTranslation(h.x, h.y, h.z).multiply(_m.makeScale(jr, jr, jr));
      v.t.matrix.makeTranslation(t.x, t.y, t.z).multiply(_m.makeScale(jr, jr, jr));
      v.h.material.color.setHex(b.selHead ? COLORS.editSel : 0x1a1a1a);
      v.t.material.color.setHex(b.selTail ? COLORS.editSel : 0x1a1a1a);
    }
    for (const x of [v.solid, v.wire, v.stick, v.h, v.t]) { x.material.depthTest = !front; x.material.depthWrite = !front; x.renderOrder = front ? 20 : 0; }
    v.wireMat.depthTest = !front;
  }
}
function isArmatureOfActiveWeight(arm) { const a = getObj(app.activeId); return a && a.armMod === arm.id; }

// helpers: relationship lines, IK lines, motion paths, names
function syncHelpers() {
  const g = vp.helpers;
  for (const c of [...g.children]) { g.remove(c); c.geometry?.dispose(); c.material?.dispose(); }
  vp.labels.innerHTML = '';
  for (const o of app.objects) {
    if (o.type !== 'armature' || o.visible === false) continue;
    const isActive = app.activeId === o.id, mode = isActive ? app.mode : 'object';
    const pose = vp.poses.get(o.id); if (!pose) continue;
    const W = worldMatrix(o);
    const rel = [], ik = [];
    for (const b of o.bones) {
      const M = pose.get(b.name);
      if ((mode === 'edit' || mode === 'pose') && b.parent && !b.connected) {
        const p = o.bones.find(x => x.name === b.parent);
        if (p) rel.push(headOf(M).applyMatrix4(W), tailOf(pose.get(p.name), p).applyMatrix4(W));
      }
      for (const c of b.constraints) {
        if (c.type === 'IK' && c.enabled !== false && (mode === 'pose' || mode === 'weight' || app.selected.has(o.id))) {
          const t = c.target && getObj(c.target);
          if (t) ik.push(tailOf(M, b).applyMatrix4(W), V().setFromMatrixPosition(worldMatrix(t)));
        }
      }
    }
    if (rel.length) g.add(dashed(rel, 0x222222, false));
    if (ik.length) g.add(dashed(ik, 0xe8c63a, true));
    // motion paths
    for (const [bn, pts] of Object.entries(o.paths || {})) {
      if (!pts || pts.length < 2 || !o.bones.some(b => b.name === bn)) continue;
      const geo = new THREE.BufferGeometry().setFromPoints(pts.map(p => V(p[0], p[1], p[2])));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .75, depthTest: false }));
      line.renderOrder = 30; g.add(line);
      const dots = new THREE.Points(geo.clone(), new THREE.PointsMaterial({ color: 0xffffff, size: 4, sizeAttenuation: false, depthTest: false }));
      dots.renderOrder = 31; g.add(dots);
      // current frame dot
      const i = Math.round(app.frame - (o.pathsStart ?? app.frameStart));
      if (pts[i]) { const cur = new THREE.Points(new THREE.BufferGeometry().setFromPoints([V(...pts[i])]), new THREE.PointsMaterial({ color: 0x7fd0ff, size: 9, sizeAttenuation: false, depthTest: false })); cur.renderOrder = 32; g.add(cur); }
    }
    // bone names
    if (o.showNames && (mode !== 'object' || app.selected.has(o.id))) {
      for (const b of o.bones) {
        if (b.hide) continue;
        const p = headOf(pose.get(b.name)).lerp(tailOf(pose.get(b.name), b), 0.5).applyMatrix4(W);
        const s = toScreen(p); if (!s.visible) continue;
        const d = document.createElement('div');
        d.textContent = b.name; d.style.cssText = `position:absolute;left:${s.x + 6}px;top:${s.y - 7}px;color:${b.sel ? '#ffd48a' : '#e6e6e6'};text-shadow:0 1px 2px #000,0 0 2px #000;white-space:nowrap`;
        vp.labels.appendChild(d);
      }
    }
  }
}
function dashed(pts, color, front) {
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const l = new THREE.LineSegments(geo, new THREE.LineDashedMaterial({ color, dashSize: 0.04 * vp.dist / 6, gapSize: 0.03 * vp.dist / 6, depthTest: !front, transparent: true, opacity: .9 }));
  l.computeLineDistances(); l.renderOrder = 25; return l;
}

export function toScreen(p) {
  const v = p.clone().project(vp.camera);
  return { x: (v.x + 1) / 2 * vp.width, y: (1 - v.y) / 2 * vp.height, z: v.z, visible: v.z > -1 && v.z < 1 };
}
/** World-space ray through a canvas pixel. */
export function rayAt(x, y) {
  const r = new THREE.Raycaster();
  r.setFromCamera(new THREE.Vector2(x / vp.width * 2 - 1, -(y / vp.height) * 2 + 1), vp.camera);
  return r.ray;
}
/** World units per pixel at a point. */
export function pixelSize(p) {
  if (vp.isOrtho) return (vp.ortho.top - vp.ortho.bottom) / vp.height;
  const d = p.clone().sub(vp.camera.position).dot(viewDir());
  return 2 * Math.max(d, 1e-3) * Math.tan(THREE.MathUtils.degToRad(vp.persp.fov / 2)) / vp.height;
}

// ---------------------------------------------------------------- GPU picking
const pickRT = new THREE.WebGLRenderTarget(1, 1);
const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
const idMats = new Map();
function pickPass(x, y, prepare) {
  const cam = vp.camera, r = vp.renderer, s = vp.scene;
  const dpr = 1; const W = vp.width * dpr, H = vp.height * dpr;
  cam.setViewOffset(W, H, Math.floor(x * dpr), Math.floor(y * dpr), 1, 1);
  const restoreFns = prepare();
  const bg = s.background; s.background = null;
  const oldClear = r.getClearColor(new THREE.Color()), oldAlpha = r.getClearAlpha();
  r.setClearColor(0xffffff, 1);
  r.setRenderTarget(pickRT); r.clear(); r.render(s, cam); r.setRenderTarget(null);
  r.setClearColor(oldClear, oldAlpha); s.background = bg;
  for (const f of restoreFns) f();
  cam.clearViewOffset();
  const px = new Uint8Array(4); r.readRenderTargetPixels(pickRT, 0, 0, 1, 1, px);
  return px;
}
function hideAllBut(keep) {
  const fns = [];
  s_traverse(vp.scene, (x) => { if (x.isLight || x === vp.scene) return; if (!keep(x) && x.visible && (x.isMesh || x.isLine || x.isPoints || x.isLineSegments)) { x.visible = false; fns.push(() => { x.visible = true; }); } });
  return fns;
}
function s_traverse(o, f) { f(o); for (const c of o.children) s_traverse(c, f); }

/** Which mesh object is under the pixel (works for bent, skinned meshes too). */
export function pickMeshAt(x, y) {
  updateCamera(); syncMatricesForPick();
  const list = [];
  let i = 1;
  const px = pickPass(x, y, () => {
    const fns = [];
    for (const o of app.objects) {
      const n = vp.nodes.get(o.id);
      if (!n || n.kind !== 'mesh' || o.visible === false) continue;
      let mat = idMats.get(i); if (!mat) { mat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(((i >> 16) & 255) / 255, ((i >> 8) & 255) / 255, (i & 255) / 255, THREE.LinearSRGBColorSpace) }); idMats.set(i, mat); }
      const old = n.mesh.material; n.mesh.material = mat; fns.push(() => { n.mesh.material = old; });
      list[i] = o.id; i++;
    }
    fns.push(...hideAllBut(x => x.userData.objId && vp.nodes.get(x.userData.objId)?.mesh === x));
    return fns;
  });
  const id = (px[0] << 16) | (px[1] << 8) | px[2];
  return list[id] || null;
}

/** Surface point of one object under the pixel (for brushes). Returns a world Vector3 or null. */
export function pickSurface(objId, x, y) {
  updateCamera(); syncMatricesForPick();
  const n = vp.nodes.get(objId); if (!n || n.kind !== 'mesh') return null;
  const px = pickPass(x, y, () => {
    const old = n.mesh.material; n.mesh.material = depthMat;
    const fns = hideAllBut(o => o === n.mesh);
    fns.push(() => { n.mesh.material = old; });
    return fns;
  });
  if (px[0] === 255 && px[1] === 255 && px[2] === 255 && px[3] === 255) return null;
  // unpack RGBA depth (three.js packDepthToRGBA)
  const d = px[0] / 256 + px[1] / 65536 + px[2] / 16777216 + px[3] / 255 / 16777216; // three.js unpackRGBAToDepth
  if (d >= 0.99999) return null;
  const ndc = new THREE.Vector3(x / vp.width * 2 - 1, -(y / vp.height) * 2 + 1, d * 2 - 1);
  return ndc.unproject(vp.camera);
}
function syncMatricesForPick() { vp.scene.updateMatrixWorld(true); for (const n of vp.nodes.values()) if (n.skeleton) n.skeleton.update(); }

// ---------------------------------------------------------------- render loop
export function renderNow() {
  updateCamera();
  syncScene();
  vp.renderer.render(vp.scene, vp.camera);
  vp.dirty = false;
}
export function requestRender() { vp.dirty = true; }
