// Every command the studio knows. Keys, menus, buttons and the lessons' "do it for me" all call these.
import * as THREE from 'three';
import { app, active, getObj, emit, flag, toast, blip, checkpoint, selectedObjects, snapshot, commitSnapshot } from './core/app.js';
import { addArmature, addEmpty, deleteObjects, duplicateObject, setParent, clearParent, worldMatrix, makeBone } from './core/objects.js';
import * as A from './core/armature.js';
import { autoWeights, envelopeWeights, emptyGroups, meshData, ensureGroup } from './core/weights.js';
import { keyTransforms, deleteKeysAt, applyAnimation, keyFrames, ensureAction } from './core/anim.js';
import * as assets from './assets.js';
import { V } from './core/mathx.js';
import { vp, frameBox, setView } from './render/viewport.js';

export const MODES = { object: 'Object Mode', edit: 'Edit Mode', pose: 'Pose Mode', weight: 'Weight Paint', sculpt: 'Sculpt Mode' };
export function modesFor(o) {
  if (!o) return ['object'];
  if (o.type === 'armature') return ['object', 'edit', 'pose'];
  if (o.type === 'mesh') return ['object', 'sculpt', 'weight'];
  return ['object'];
}

// ---------------------------------------------------------------- modes
export function setMode(mode, quiet = false) {
  const o = active();
  if (mode !== 'object' && !modesFor(o).includes(mode)) {
    if (!quiet) { toast(!o ? 'Select an object first' : mode === 'edit' && o.type === 'mesh' ? 'Mesh editing is outside this dojo. Try Sculpt Mode, or Tab on an armature.' : `${MODES[mode]} needs ${mode === 'pose' || mode === 'edit' ? 'an armature' : 'a mesh'} selected`, 'warn'); blip('error'); }
    return false;
  }
  if (app.mode === mode) return true;
  if (mode !== 'object') { app.selected = new Set([o.id]); }
  // leaving Edit Mode: keep joints tidy
  if (app.mode === 'edit' && o?.type === 'armature') { for (const b of o.bones) { b.selHead = b.selTail = false; } }
  if (mode === 'edit' && o.type === 'armature') { for (const b of o.bones) { b.selHead = b.selTail = b.sel; } A.syncJoints(o); }
  if (mode === 'weight' && o.type === 'mesh') {
    const arm = o.armMod && getObj(o.armMod);
    const m = meshData(o);
    if (!o.activeGroup && m.groupOrder.length) o.activeGroup = m.groupOrder[0];
    m.dirtyColors = true;
    if (!arm) toast('No armature on this mesh yet: parent it first (<kbd>Ctrl</kbd>+<kbd>P</kbd>) to see bones while painting', 'warn');
  }
  app.mode = mode;
  flag('mode-' + mode);
  emit('mode', mode); emit('changed');
  return true;
}
export function toggleEdit() {
  const o = active();
  if (!o) return toast('Select an object first', 'warn');
  if (app.mode === 'edit') return setMode('object');
  if (o.type === 'armature') return setMode('edit');
  if (o.type === 'mesh') return toast('Tab edits meshes in Blender. This dojo is about rigs: try <kbd>Ctrl</kbd>+<kbd>Tab</kbd> for Weight Paint, or Sculpt Mode.', 'warn');
}
export function togglePose() {
  const o = active();
  if (o?.type === 'armature') return setMode(app.mode === 'pose' ? 'object' : 'pose');
  if (o?.type === 'mesh') return setMode(app.mode === 'weight' ? 'object' : 'weight');
  toast('Select an armature first', 'warn');
}

// ---------------------------------------------------------------- selection
export function selectObject(id, extend = false) {
  const o = getObj(id);
  if (!extend) app.selected = new Set();
  if (!o) { app.activeId = extend ? app.activeId : null; emit('changed'); return; }
  if (extend && app.selected.has(id) && app.activeId === id) { app.selected.delete(id); }
  else { app.selected.add(id); app.activeId = id; }
  flag('select'); flag('select-' + o.type);
  if (extend) flag('select-extend');
  emit('changed');
}
export function selectAll(mode = 'toggle') {
  const a = active();
  if ((app.mode === 'pose' || app.mode === 'edit' || app.mode === 'weight') && a?.type === 'armature' || (app.mode === 'weight' && a?.armMod)) {
    const arm = a.type === 'armature' ? a : getObj(a.armMod);
    const any = arm.bones.some(b => b.sel);
    const on = mode === 'select' || (mode === 'toggle' && !any);
    for (const b of arm.bones) { if (app.mode === 'edit') A.selectBoneFull(arm, b, mode === 'invert' ? !b.sel : on); else b.sel = mode === 'invert' ? !b.sel : on; }
  } else if (app.mode === 'object') {
    const all = app.objects.filter(o => o.visible !== false);
    const any = app.selected.size > 0;
    if (mode === 'invert') app.selected = new Set(all.filter(o => !app.selected.has(o.id)).map(o => o.id));
    else if (mode === 'select' || (mode === 'toggle' && !any)) { app.selected = new Set(all.map(o => o.id)); if (!app.activeId && all[0]) app.activeId = all[0].id; }
    else app.selected = new Set();
  }
  flag('select-all-' + mode); emit('changed');
}
export function selectBone(arm, name, extend = false, part = 'body') {
  const b = arm.bones.find(x => x.name === name);
  if (app.mode === 'edit') {
    if (!extend) A.deselectBones(arm);
    if (!b) return emit('changed');
    if (part === 'head') { b.selHead = !(extend && b.selHead); }
    else if (part === 'tail') { b.selTail = !(extend && b.selTail); }
    else { const on = !(extend && b.sel && arm.activeBone === name); A.selectBoneFull(arm, b, on); }
    b.sel = b.sel || (b.selHead && b.selTail);
    if (part !== 'body') A.syncJoints(arm);
  } else {
    if (!extend) for (const x of arm.bones) x.sel = false;
    if (!b) return emit('changed');
    b.sel = !(extend && b.sel && arm.activeBone === name) ? true : false;
  }
  arm.activeBone = name;
  // in Weight Paint, the selected bone's vertex group becomes the one you paint
  if (app.mode === 'weight') {
    const mo = active(); if (mo?.type === 'mesh') { ensureGroup(mo, name); mo.activeGroup = name; meshData(mo).dirtyColors = true; flag('weight-bone-picked'); }
  }
  flag('select-bone'); flag('select-bone-' + name);
  emit('changed');
}

// ---------------------------------------------------------------- add
export function addObject(kind) {
  return checkpoint('Add ' + kind, () => {
    if (app.mode !== 'object' && !(app.mode === 'edit' && kind === 'bone')) setMode('object', true);
    let o;
    if (kind === 'bone' && app.mode === 'edit') { A.addBone(active()); flag('added-bone'); emit('changed'); return null; }
    switch (kind) {
      case 'armature': o = addArmature('Armature'); o.bones[0].sel = true; break;
      case 'empty': o = addEmpty('Empty', 0.4); break;
      case 'empty-sphere': o = addEmpty('Empty', 0.3, 'sphere'); break;
      case 'noodle': o = assets.addNoodle(); break;
      case 'ball': o = assets.addBall(); break;
      case 'clay': o = assets.addClay(); break;
      default: o = assets.addPrimitive(kind);
    }
    app.selected = new Set([o.id]); app.activeId = o.id;
    flag('added-' + (o.type === 'armature' ? 'armature' : kind));
    blip('tick');
    return o;
  });
}

export async function addCharacter(key, withRig = true) {
  toast('Loading ' + assets.CHARACTERS[key].name + '…');
  const before = app.objects.length;
  let res;
  await checkpointAsync('Add ' + key, async () => {
    if (app.mode !== 'object') setMode('object', true);
    res = await assets.importCharacter(key, { withRig });
    const o = res.arm || res.mesh;
    app.selected = new Set([o.id]); app.activeId = o.id;
  });
  flag('added-character'); emit('changed');
  return res;
}
async function checkpointAsync(name, fn) {
  // mesh data lives on in app.meshes, so the undo step only removes/restores the objects
  const snap = snapshot({ force: true });
  await fn();
  commitSnapshot(name, snap);
  emit('changed');
}

export async function addPropObj(key) {
  const [file, name] = assets.PROPS[key];
  let o;
  await checkpointAsync('Add ' + name, async () => {
    if (app.mode !== 'object') setMode('object', true);
    o = await assets.addProp(file, name);
    app.selected = new Set([o.id]); app.activeId = o.id;
  });
  flag('added-prop'); emit('changed');
  return o;
}

// ---------------------------------------------------------------- delete / duplicate
export function deleteSelected() {
  const a = active();
  if (app.mode === 'edit' && a?.type === 'armature') {
    const names = A.selectedBones(a).map(b => b.name);
    if (!names.length) return toast('Select bones to delete', 'warn');
    if (names.length === a.bones.length) return toast('Keep at least one bone', 'warn');
    checkpoint('Delete bones', () => A.deleteBones(a, names));
    flag('deleted-bone'); return;
  }
  if (app.mode !== 'object') return;
  const ids = [...app.selected]; if (!ids.length) return toast('Nothing selected', 'warn');
  checkpoint('Delete', () => deleteObjects(ids));
  flag('deleted'); blip('tick');
}
export function duplicateSelected() {
  if (app.mode !== 'object') return null;
  const sel = selectedObjects(); if (!sel.length) return null;
  const made = [];
  checkpoint('Duplicate', () => {
    for (const o of sel) made.push(duplicateObject(o));
    app.selected = new Set(made.map(o => o.id)); app.activeId = made.at(-1).id;
  });
  flag('duplicated');
  return made;
}

// ---------------------------------------------------------------- parenting and skinning
/** Ctrl+P with a mesh and an armature: the options Blender shows. */
export function parentTo(kind) {
  const act = active(); const others = selectedObjects().filter(o => o !== act);
  if (!act || !others.length) { toast('Select the child first, then <kbd>Shift</kbd>+click the parent (it becomes active)', 'warn'); blip('error'); return false; }
  let msg = '';
  checkpoint('Parent', () => {
    for (const c of others) {
      if (!setParent(c, act)) { msg = 'Can\'t parent an object to its own child'; continue; }
      if (act.type === 'armature' && c.type === 'mesh' && kind !== 'object') {
        c.armMod = act.id;
        if (kind === 'auto') autoWeights(c, act);
        else if (kind === 'envelope') envelopeWeights(c, act);
        else if (kind === 'empty') emptyGroups(c, act);
        meshData(c).dirtySkin = true;
      }
    }
  }, { meshes: others.map(o => o.id) });
  if (msg) toast(msg, 'warn');
  flag('parented'); flag('parent-' + kind);
  if (kind === 'auto') toast('Parented with automatic weights: each bone now owns the skin around it', 'good');
  blip('step');
  return true;
}
export function clearParentSel(keep = true) {
  checkpoint('Clear parent', () => { for (const o of selectedObjects()) clearParent(o, keep); });
  flag('clear-parent');
}

// ---------------------------------------------------------------- transforms
export function clearTransform(what) {
  const a = active();
  if ((app.mode === 'pose' || app.mode === 'weight') && (a?.type === 'armature' || a?.armMod)) {
    const arm = a.type === 'armature' ? a : getObj(a.armMod);
    const bones = arm.bones.filter(b => b.sel); if (!bones.length) return toast('Select bones to clear', 'warn');
    checkpoint('Clear ' + what, () => A.clearPose(arm, bones, what));
    if (app.autoKey) keyTransforms(arm, bones, app.frame);
    flag('clear-pose-' + what); return;
  }
  if (app.mode !== 'object') return;
  checkpoint('Clear ' + what, () => {
    for (const o of selectedObjects()) {
      if (what === 'loc') o.loc = [0, 0, 0]; if (what === 'rot') o.rot = [0, 0, 0]; if (what === 'scl') o.scl = [1, 1, 1];
    }
  });
  flag('clear-' + what);
}

// ---------------------------------------------------------------- edit mode (armature)
export function extrudeBones() {
  const a = active(); if (app.mode !== 'edit' || a?.type !== 'armature') return null;
  if (!a.bones.some(b => b.selTail)) { toast('Select a bone tip (tail) to extrude from', 'warn'); return null; }
  const made = A.extrude(a);
  emit('changed');
  return made;
}
export function parentBonesOp(connected) {
  const a = active(); if (app.mode !== 'edit' || a?.type !== 'armature') return;
  const n = checkpoint('Make parent', () => A.parentBones(a, connected));
  if (!n) toast('Select the child bones, then the parent bone last (it becomes active)', 'warn');
  else flag('bone-parented');
}
export function clearBoneParent() {
  const a = active(); if (app.mode !== 'edit' || a?.type !== 'armature') return;
  checkpoint('Clear parent', () => { for (const b of A.selectedBones(a)) { b.parent = null; b.connected = false; } });
}
export function renameActive(newName) {
  const a = active(); if (!a) return;
  if (a.type === 'armature' && (app.mode === 'edit' || app.mode === 'pose') && a.activeBone) {
    checkpoint('Rename bone', () => { A.renameBone(a, a.activeBone, newName); }, { meshes: app.objects.filter(o => o.armMod === a.id).map(o => o.id) });
    flag('renamed-bone');
  } else {
    checkpoint('Rename', () => { a.name = newName.trim() || a.name; });
    flag('renamed');
  }
}
export function symmetrizeOp() {
  const a = active(); if (app.mode !== 'edit' || a?.type !== 'armature') return;
  let n = 0; checkpoint('Symmetrize', () => { n = A.symmetrize(a).length; });
  toast(n ? `Made ${n} mirrored bone${n > 1 ? 's' : ''}` : 'Symmetrize needs bones named with .L or .R (like Arm.L)', n ? 'good' : 'warn');
  flag('symmetrized');
}

// ---------------------------------------------------------------- pose: IK, paths
/** Shift+I: Add IK to a new target empty at the bone's tip (Blender: Add IK > To New Empty Object). */
export function addIK() {
  const a = active(); if ((app.mode !== 'pose') || a?.type !== 'armature') return toast('IK is added in Pose Mode: select a bone there', 'warn');
  const b = A.activeBone(a); if (!b || !b.sel) return toast('Select the bone that should reach (like the shin)', 'warn');
  let made;
  checkpoint('Add IK', () => {
    const pose = A.evalPose(a), W = worldMatrix(a);
    const tip = A.tailOf(pose.get(b.name), b).applyMatrix4(W);
    const e = addEmpty(b.name + '_IK', Math.max(0.08, A.boneLen(b) * 0.35), 'sphere');
    e.loc = tip.toArray(); e.inFront = true;
    b.constraints = b.constraints.filter(c => c.type !== 'IK');
    b.constraints.push({ type: 'IK', target: e.id, pole: null, poleAngle: 0, chain: 2, influence: 1, enabled: true });
    made = e;
  });
  toast(`Added IK to <b>${b.name}</b> (chain of 2). Select <b>${made.name}</b> in Object Mode and press <kbd>G</kbd>.`, 'good');
  flag('ik-added'); blip('step');
  return made;
}
export function clearIK() {
  const a = active(); if (a?.type !== 'armature') return;
  checkpoint('Clear IK', () => { for (const b of a.bones) if (b.sel) b.constraints = b.constraints.filter(c => c.type !== 'IK'); });
  flag('ik-cleared');
}
export function calcPaths() {
  const a = active(); if (a?.type !== 'armature') return;
  const bones = a.bones.filter(b => b.sel); if (!bones.length) return toast('Select bones to draw their paths', 'warn');
  const keep = app.frame, W = worldMatrix(a);
  a.paths = {}; a.pathsStart = app.frameStart;
  for (const b of bones) a.paths[b.name] = [];
  const saved = JSON.stringify(app.objects);
  for (let f = app.frameStart; f <= app.frameEnd; f++) {
    applyAnimation(f);
    const pose = A.evalPose(a);
    for (const b of bones) a.paths[b.name].push(A.tailOf(pose.get(b.name), b).applyMatrix4(worldMatrix(a)).toArray());
  }
  const paths = a.paths;
  app.objects = JSON.parse(saved); const a2 = getObj(a.id); a2.paths = paths; a2.pathsStart = app.frameStart;
  app.frame = keep; applyAnimation(keep);
  flag('paths'); emit('changed'); emit('restored');
  toast('Motion paths drawn: the white line is where each bone tip travels', 'good');
  void W;
}
export function clearPaths() { const a = active(); if (a?.type === 'armature') { a.paths = {}; emit('changed'); } }

// ---------------------------------------------------------------- keyframes
function keyTargets() {
  const a = active();
  if ((app.mode === 'pose' || app.mode === 'weight') && a) {
    const arm = a.type === 'armature' ? a : getObj(a.armMod);
    if (arm) { const bones = arm.bones.filter(b => b.sel); return bones.length ? [[arm, bones]] : []; }
  }
  if (app.mode === 'object') return selectedObjects().map(o => [o, null]);
  return [];
}
export function insertKeyframe(props = ['loc', 'rot', 'scl']) {
  const t = keyTargets();
  if (!t.length) { toast(app.mode === 'pose' ? 'Select bones to key' : 'Select objects to key', 'warn'); blip('error'); return 0; }
  let n = 0;
  checkpoint('Insert keyframe', () => { for (const [o, bones] of t) n += keyTransforms(o, bones, app.frame, props); });
  toast(`Inserted keyframe on frame ${app.frame}` + (props.length < 3 ? ` (${props.map(p => ({ loc: 'Location', rot: 'Rotation', scl: 'Scale' })[p]).join(', ')})` : ''), 'good');
  flag('keyed'); flag('keyed-f' + app.frame); app.counters.keyFrames = new Set([...(app.counters.keyFrames || []), app.frame]);
  blip('key'); emit('changed');
  return n;
}
export function deleteKeyframe() {
  const t = keyTargets(); let n = 0;
  checkpoint('Delete keyframe', () => { for (const [o, bones] of t) n += deleteKeysAt(o, bones, app.frame); });
  toast(n ? `Deleted keys on frame ${app.frame}` : 'No keys on this frame', n ? '' : 'warn');
  flag('key-deleted');
}

// ---------------------------------------------------------------- time
export function setFrame(f, opts = {}) {
  f = Math.round(f);
  if (!opts.free) f = Math.max(-1000, Math.min(10000, f));
  if (f === app.frame && !opts.force) return;
  app.frame = f; applyAnimation(f);
  flag('frame-changed');
  emit('frame'); emit('changed');
}
export function jumpKey(dir) {
  const frames = new Set();
  const a = active();
  for (const o of app.objects) {
    if (!o.action) continue;
    if (app.mode === 'pose' && o === a) { const sel = new Set(a.bones.filter(b => b.sel).map(b => b.name)); keyFrames(o, sel.size ? sel : null, false).forEach(f => frames.add(f)); }
    else if (app.selected.has(o.id) || !app.selected.size) keyFrames(o).forEach(f => frames.add(f));
  }
  const list = [...frames].sort((x, y) => x - y);
  const next = dir > 0 ? list.find(f => f > app.frame + 1e-3) : [...list].reverse().find(f => f < app.frame - 1e-3);
  if (next === undefined) return toast('No more keyframes that way');
  setFrame(next); flag('jump-key');
}
export function togglePlay(reverse = false) {
  app.playing = app.playing ? false : (reverse ? 'rev' : 'fwd');
  app._lastTick = performance.now(); app._acc = 0;
  if (app.playing) flag('played');
  emit('play'); emit('changed');
}

// ---------------------------------------------------------------- view
export function frameSelected(all = false) {
  const box = new THREE.Box3();
  const objs = all ? app.objects.filter(o => o.visible !== false) : selectedObjects();
  const a = active();
  if (!all && a?.type === 'armature' && (app.mode === 'pose' || app.mode === 'edit')) {
    const pts = A.boneWorldPoints(a, vp.poses.get(a.id));
    for (const b of a.bones) if (b.sel || b.selHead || b.selTail) { const p = pts.get(b.name); box.expandByPoint(p.h); box.expandByPoint(p.t); }
  }
  if (box.isEmpty()) for (const o of (objs.length ? objs : app.objects)) {
    if (o.type === 'mesh') { const n = vp.nodes.get(o.id); if (n) box.expandByObject(n.mesh); }
    else if (o.type === 'armature') { const pts = A.boneWorldPoints(o, vp.poses.get(o.id)); for (const p of pts.values()) { box.expandByPoint(p.h); box.expandByPoint(p.t); } }
    else box.expandByPoint(V().setFromMatrixPosition(worldMatrix(o)));
  }
  if (box.isEmpty()) box.set(V(-1, -1, 0), V(1, 1, 2));
  if (box.getSize(V()).length() < 0.2) box.expandByScalar(0.3);
  frameBox(box); flag(all ? 'frame-all' : 'frame-selected');
}
export { setView };

export function setShading(s) { app.shading = s; flag('shading-' + s); emit('changed'); }
export function toggleXray() { app.xray = !app.xray; flag('xray'); emit('changed'); }
export function toggleInFront() {
  const a = active(); const arm = a?.type === 'armature' ? a : a?.armMod && getObj(a.armMod);
  if (!arm) return toast('Select an armature', 'warn');
  checkpoint('In Front', () => { arm.inFront = !arm.inFront; });
  flag('in-front-' + (arm.inFront ? 'on' : 'off'));
  toast(`Bones drawn ${arm.inFront ? 'in front of' : 'inside'} the mesh`);
}

export { makeBone, ensureAction };
