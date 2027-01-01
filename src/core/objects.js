import * as THREE from 'three';
import { app, newId, getObj, uniqueName, emit, setSnapshotFns } from './app.js';
import { composeLRS, decomposeLRS } from './mathx.js';

const IDENT = new THREE.Matrix4().toArray();

export function baseObject(type, name) {
  return {
    id: newId(), type, name: uniqueName(name),
    parent: null, pinv: IDENT.slice(),
    loc: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1],
    visible: true, action: null,
  };
}

export function addMesh(name, geom, opts = {}) {
  const o = baseObject('mesh', name);
  const key = 'm' + newId();
  app.meshes.set(key, { geom, groups: new Map(), groupOrder: [], map: opts.map || null, color: opts.color ?? 0xcccccc, sculpted: 0 });
  o.mesh = key; o.armMod = null; o.smooth = opts.smooth ?? true; o.kind = opts.kind || 'mesh';
  o.activeGroup = null;
  app.objects.push(o);
  return o;
}

export function addArmature(name = 'Armature', bones) {
  const o = baseObject('armature', name);
  o.bones = bones || [makeBone('Bone', [0, 0, 0], [0, 0, 1])];
  o.activeBone = o.bones[0]?.name ?? null;
  o.inFront = false; o.display = 'octahedral'; o.showNames = false; o.showAxes = false;
  o.paths = {}; // bone -> [[x,y,z]...] motion paths
  app.objects.push(o);
  return o;
}

export function makeBone(name, head, tail, parent = null, connected = false) {
  return {
    name, parent, head: head.slice(), tail: tail.slice(), roll: 0, connected, deform: true, envelope: 0.25,
    basis: { loc: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1] },
    constraints: [], sel: false, selHead: false, selTail: false, hide: false,
  };
}

export function addEmpty(name = 'Empty', size = 0.3, display = 'plain') {
  const o = baseObject('empty', name);
  o.size = size; o.display = display;
  app.objects.push(o);
  return o;
}

// ---------------------------------------------------------------- matrices
export const localMatrix = (o, out = new THREE.Matrix4()) => composeLRS(o.loc, o.rot, o.scl, out);

/** World matrix with Blender-style parenting: parentWorld * parentInverse * local. */
export function worldMatrix(o, out = new THREE.Matrix4(), depth = 0) {
  localMatrix(o, out);
  const p = o.parent && getObj(o.parent);
  if (p && depth < 32) {
    const pw = worldMatrix(p, new THREE.Matrix4(), depth + 1);
    const pinv = new THREE.Matrix4().fromArray(o.pinv);
    out.premultiply(pinv).premultiply(pw);
  }
  return out;
}
/** Matrix that maps from this object's parent space (after parent-inverse) into world. */
export function parentSpace(o) {
  const p = o.parent && getObj(o.parent);
  if (!p) return new THREE.Matrix4();
  return worldMatrix(p).multiply(new THREE.Matrix4().fromArray(o.pinv));
}
/** Set the local loc/rot/scale so the object ends up at this world matrix. */
export function setWorldMatrix(o, world) {
  const ps = parentSpace(o);
  const local = ps.invert().multiply(world);
  const d = decomposeLRS(local, o.rot);
  o.loc = d.loc; o.rot = d.rot; o.scl = d.scl;
}

export function isDescendant(o, maybeAncestorId) {
  let p = o.parent, n = 0;
  while (p && n++ < 64) { if (p === maybeAncestorId) return true; p = getObj(p)?.parent; }
  return false;
}

/** Ctrl+P, Object (Keep Transform): child stays where it is. */
export function setParent(child, parent) {
  if (child === parent || isDescendant(parent, child.id)) return false;
  child.parent = parent.id;
  child.pinv = worldMatrix(parent).invert().toArray();
  return true;
}
/** Alt+P: Clear Parent and Keep Transformation. */
export function clearParent(child, keep = true) {
  const w = worldMatrix(child);
  child.parent = null; child.pinv = IDENT.slice();
  if (keep) { const d = decomposeLRS(w, child.rot); child.loc = d.loc; child.rot = d.rot; child.scl = d.scl; }
  if (child.type === 'mesh' && child.armMod) { /* modifier stays, like Blender */ }
}

export function deleteObjects(ids) {
  for (const id of ids) {
    const o = getObj(id); if (!o) continue;
    for (const c of app.objects) if (c.parent === id) clearParent(c, true);
    for (const c of app.objects) if (c.armMod === id) c.armMod = null;
    for (const a of app.objects) if (a.type === 'armature') for (const b of a.bones) b.constraints = b.constraints.filter(k => k.target !== id && k.pole !== id);
    app.objects.splice(app.objects.indexOf(o), 1);
    app.selected.delete(id);
    if (app.activeId === id) app.activeId = null;
  }
}

export function duplicateObject(o) {
  const c = JSON.parse(JSON.stringify(o));
  c.id = newId(); c.name = uniqueName(o.name);
  if (o.type === 'mesh') {
    const src = app.meshes.get(o.mesh);
    const key = 'm' + newId();
    const groups = new Map(); for (const [k, v] of src.groups) groups.set(k, v.slice());
    app.meshes.set(key, { ...src, geom: src.geom.clone(), groups, groupOrder: src.groupOrder.slice() });
    c.mesh = key;
  }
  app.objects.push(c);
  return c;
}

// ---------------------------------------------------------------- light snapshot for undo
// Everything except big mesh arrays. opts.meshes: list of object ids whose mesh data must be saved too.
function snap(opts = {}) {
  const light = {
    objects: JSON.parse(JSON.stringify(app.objects)),
    activeId: app.activeId, selected: [...app.selected],
    frameStart: app.frameStart, frameEnd: app.frameEnd,
  };
  const heavy = {};
  for (const id of opts.meshes || []) {
    const o = getObj(id); if (!o || o.type !== 'mesh') continue;
    const m = app.meshes.get(o.mesh);
    const groups = new Map(); for (const [k, v] of m.groups) groups.set(k, v.slice());
    heavy[o.mesh] = { pos: m.geom.attributes.position.array.slice(), groups, groupOrder: m.groupOrder.slice() };
  }
  return { light, heavy };
}
function restore(s) {
  app.objects = JSON.parse(JSON.stringify(s.light.objects));
  app.activeId = s.light.activeId; app.selected = new Set(s.light.selected);
  app.frameStart = s.light.frameStart; app.frameEnd = s.light.frameEnd;
  for (const [key, h] of Object.entries(s.heavy)) {
    const m = app.meshes.get(key); if (!m) continue;
    m.geom.attributes.position.array.set(h.pos); m.geom.attributes.position.needsUpdate = true; m.geom.computeVertexNormals();
    m.groups = new Map(); for (const [k, v] of h.groups) m.groups.set(k, v.slice());
    m.groupOrder = h.groupOrder.slice(); m.dirtySkin = true; m.dirtyColors = true;
  }
  if (app.activeId && !getObj(app.activeId)) app.activeId = null;
  // a mode that no longer fits the active object falls back to Object Mode
  const a = getObj(app.activeId);
  const ok = { object: true, edit: a && (a.type === 'armature'), pose: a && a.type === 'armature', weight: a && a.type === 'mesh', sculpt: a && a.type === 'mesh' };
  if (!ok[app.mode]) app.mode = 'object';
  for (const m of app.meshes.values()) m.dirtySkin = true;
  emit('restored');
}
setSnapshotFns(snap, restore);
