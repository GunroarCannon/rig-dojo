// Mouse, touch and keyboard for the 3D view, mapped the way Blender maps them.
import * as THREE from 'three';
import { app, active, getObj, emit, flag, toast, undo, redo, blip } from '../core/app.js';
import { worldMatrix } from '../core/objects.js';
import { headOf, tailOf, boneLen, restMats, evalPose } from '../core/armature.js';
import { segDist2, V } from '../core/mathx.js';
import { vp, orbit, pan, zoom, toScreen, pickMeshAt, setView } from '../render/viewport.js';
import { startTransform } from './transform.js';
import { modalActive, startModal, setHud } from './modal.js';
import { beginStroke, moveStroke, endStroke, strokeActive, brushSettings } from './brushes.js';
import * as ops from '../ops.js';
import { showMenu, showPie, prompt, menuOpen, closeMenu, modalWindowOpen } from '../ui/popup.js';
import { copyPose, pastePose } from '../core/posecopy.js';
import { editorHovered, editorKey } from '../ui/timeline.js';
import { hoverField } from '../ui/widgets.js';

let canvas;
const mouse = { x: 0, y: 0, inside: false };
export const getMouse = () => mouse;

export function initInput(c) {
  canvas = c;
  c.addEventListener('contextmenu', (e) => e.preventDefault());
  c.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  c.addEventListener('wheel', onWheel, { passive: false });
  c.addEventListener('pointerenter', () => { mouse.inside = true; updateBrushCursor(); });
  c.addEventListener('pointerleave', () => { mouse.inside = false; updateBrushCursor(); });
  window.addEventListener('keydown', onKey);
  // while G/R/S (or any modal) runs, a click anywhere confirms it and a right-click cancels, like Blender
  window.addEventListener('pointerdown', (e) => {
    const m = modalActive(); if (!m) return;
    if (e.target.closest?.('.popup, .modal')) return;
    e.preventDefault(); e.stopPropagation();
    if (e.button === 2) m.cancel(); else m.confirm();
  }, true);
  window.addEventListener('keyup', (e) => { const m = modalActive(); if (m?.keyup) m.keyup(e); });
  window.addEventListener('blur', () => { if (strokeActive()) endStroke(); drag = null; });
}

function local(e) { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

// ---------------------------------------------------------------- picking
function boneCandidates(arm, x, y, pose, edit) {
  const W = worldMatrix(arm); const out = [];
  for (const b of arm.bones) {
    if (b.hide) continue;
    const M = pose.get(b.name); const h = toScreen(headOf(M).applyMatrix4(W)), t = toScreen(tailOf(M, b).applyMatrix4(W));
    if (!h.visible && !t.visible) continue;
    const len = Math.hypot(t.x - h.x, t.y - h.y);
    if (edit) {
      const jr = Math.max(6, len * 0.09);
      const dh = Math.hypot(x - h.x, y - h.y), dt = Math.hypot(x - t.x, y - t.y);
      if (dt < jr) out.push({ name: b.name, part: 'tail', d: dt - 2 });
      if (dh < jr) out.push({ name: b.name, part: 'head', d: dh - 2 });
    }
    const d = segDist2(x, y, h.x, h.y, t.x, t.y);
    const wid = Math.max(5, Math.min(14, len * 0.1));
    if (d < wid) out.push({ name: b.name, part: 'body', d: d + (edit ? 3 : 0) });
  }
  return out.sort((a, b) => a.d - b.d);
}

function pickObjectAt(x, y) {
  const cands = [];
  const meshId = pickMeshAt(x, y);
  for (const o of app.objects) {
    if (o.visible === false) continue;
    if (o.type === 'armature') {
      const pose = vp.poses.get(o.id) || evalPose(o);
      const c = boneCandidates(o, x, y, pose, false)[0];
      if (c && (c.d < 6 || !meshId || o.inFront)) cands.push({ id: o.id, d: c.d - (o.inFront ? 2 : 0) });
    } else if (o.type === 'empty') {
      const s = toScreen(V().setFromMatrixPosition(worldMatrix(o)));
      const W = worldMatrix(o); let best = Math.hypot(x - s.x, y - s.y);
      for (const ax of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]]) {
        const e = toScreen(V(...ax).multiplyScalar(o.size).applyMatrix4(W)); best = Math.min(best, segDist2(x, y, s.x, s.y, e.x, e.y));
      }
      if (best < 10) cands.push({ id: o.id, d: best - 3 });
    }
  }
  if (meshId) cands.push({ id: meshId, d: 5 });
  cands.sort((a, b) => a.d - b.d);
  return cands;
}

let lastClick = { x: -99, y: -99, t: 0, list: [] };
function clickSelect(x, y, extend) {
  const a = active();
  if ((app.mode === 'pose' || app.mode === 'edit') && a?.type === 'armature') {
    const pose = vp.poses.get(a.id) || (app.mode === 'edit' ? restMats(a) : evalPose(a));
    const c = boneCandidates(a, x, y, pose, app.mode === 'edit');
    if (c.length) ops.selectBone(a, c[0].name, extend, c[0].part);
    else if (!extend) { ops.selectBone(a, null, false); }
    return;
  }
  if (app.mode === 'weight' && a?.armMod) {
    const arm = getObj(a.armMod); const c = boneCandidates(arm, x, y, vp.poses.get(arm.id) || evalPose(arm), false);
    if (c.length) ops.selectBone(arm, c[0].name, extend);
    return;
  }
  if (app.mode !== 'object') return;
  const cands = pickObjectAt(x, y);
  // click again on the same spot to cycle through what's under the mouse, like Blender
  let pick = cands[0]?.id || null;
  const same = Math.hypot(x - lastClick.x, y - lastClick.y) < 4 && performance.now() - lastClick.t < 1500;
  if (same && cands.length > 1 && cands[0].id === app.activeId) pick = cands[1].id;
  else if (same && cands.length > 1) { const i = cands.findIndex(c => c.id === app.activeId); if (i >= 0) pick = cands[(i + 1) % cands.length].id; }
  lastClick = { x, y, t: performance.now() };
  if (!pick && extend) return;
  ops.selectObject(pick, extend);
}

function boxSelect(r, extend) {
  const inBox = (s) => s.visible && s.x >= r.x0 && s.x <= r.x1 && s.y >= r.y0 && s.y <= r.y1;
  const a = active();
  if ((app.mode === 'pose' || app.mode === 'edit' || app.mode === 'weight') && a) {
    const arm = a.type === 'armature' ? a : getObj(a.armMod); if (!arm) return;
    const pose = vp.poses.get(arm.id) || evalPose(arm); const W = worldMatrix(arm);
    if (!extend) for (const b of arm.bones) { b.sel = false; b.selHead = false; b.selTail = false; }
    for (const b of arm.bones) {
      if (b.hide) continue;
      const M = pose.get(b.name); const h = inBox(toScreen(headOf(M).applyMatrix4(W))), t = inBox(toScreen(tailOf(M, b).applyMatrix4(W)));
      if (app.mode === 'edit') { if (h) b.selHead = true; if (t) b.selTail = true; if (h && t) b.sel = true; }
      else if (h || t) b.sel = true;
    }
    flag('box-select'); emit('changed'); return;
  }
  if (!extend) app.selected = new Set();
  for (const o of app.objects) {
    if (o.visible === false) continue;
    let p;
    if (o.type === 'mesh') { const n = vp.nodes.get(o.id); const bb = new THREE.Box3().setFromObject(n.mesh); p = bb.getCenter(V()); }
    else p = V().setFromMatrixPosition(worldMatrix(o));
    if (inBox(toScreen(p))) { app.selected.add(o.id); app.activeId ||= o.id; }
  }
  if (app.activeId && !app.selected.has(app.activeId) && app.selected.size) app.activeId = [...app.selected][0];
  flag('box-select'); emit('changed');
}

// ---------------------------------------------------------------- pointer
let drag = null; // { kind, button, x0, y0, lx, ly, pointers }
const touches = new Map();

function onDown(e) {
  canvas.focus?.();
  closeMenu();
  const p = local(e); mouse.x = p.x; mouse.y = p.y;
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, p);
    if (touches.size === 2) { if (strokeActive()) endStroke(); const [a, b] = [...touches.values()]; drag = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; return; }
  }
  canvas.setPointerCapture?.(e.pointerId);
  const mods = { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey };
  if (e.button === 1 || (e.button === 0 && e.altKey)) { e.preventDefault(); drag = { kind: e.shiftKey ? 'pan' : (e.ctrlKey ? 'zoom' : 'orbit'), lx: p.x, ly: p.y }; return; }
  if (e.button === 2) { drag = { kind: 'rmb', x0: p.x, y0: p.y }; return; }
  if (e.button !== 0) return;
  // brushes
  if (app.mode === 'sculpt') {
    if (beginStroke(p.x, p.y, mods)) { drag = { kind: 'stroke' }; return; }
    drag = { kind: e.pointerType === 'touch' ? 'orbit' : 'none', lx: p.x, ly: p.y }; return;
  }
  if (app.mode === 'weight') {
    // Ctrl+click picks a bone (and its vertex group). A plain click on a bone away from the mesh works too.
    const a = active(); const arm = a?.armMod && getObj(a.armMod);
    const boneAt = () => arm ? boneCandidates(arm, p.x, p.y, vp.poses.get(arm.id) || evalPose(arm), false)[0] : null;
    if (mods.ctrl) { const c = boneAt(); if (c) { ops.selectBone(arm, c.name, e.shiftKey); flag('ctrl-click-bone'); return; } }
    if (beginStroke(p.x, p.y, mods)) { drag = { kind: 'stroke' }; return; }
    const c = boneAt(); if (c) { ops.selectBone(arm, c.name, e.shiftKey); return; }
    drag = { kind: e.pointerType === 'touch' ? 'orbit' : 'none', lx: p.x, ly: p.y }; return;
  }
  drag = { kind: 'lmb', x0: p.x, y0: p.y, lx: p.x, ly: p.y, touch: e.pointerType === 'touch', mods };
}

function onMove(e) {
  const p = canvas ? local(e) : { x: 0, y: 0 };
  const dx = p.x - mouse.x, dy = p.y - mouse.y;
  mouse.x = p.x; mouse.y = p.y;
  if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
    touches.set(e.pointerId, p);
    if (drag?.kind === 'pinch' && touches.size === 2) {
      const [a, b] = [...touches.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y), c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (d > 0 && drag.d0 > 0) zoom(drag.d0 / d); pan(c.x - drag.c.x, c.y - drag.c.y);
      drag.d0 = d; drag.c = c; return;
    }
  }
  updateBrushCursor();
  const m = modalActive();
  if (m) { m.move({ x: p.x, y: p.y, cx: e.clientX, cy: e.clientY, shift: e.shiftKey, ctrl: e.ctrlKey }); return; }
  if (!drag) return;
  if (drag.kind === 'orbit') orbit(p.x - drag.lx, p.y - drag.ly);
  else if (drag.kind === 'pan') pan(p.x - drag.lx, p.y - drag.ly);
  else if (drag.kind === 'zoom') zoom(Math.pow(1.005, p.y - drag.ly));
  else if (drag.kind === 'stroke') moveStroke(p.x, p.y, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey });
  else if (drag.kind === 'lmb') {
    const dist = Math.hypot(p.x - drag.x0, p.y - drag.y0);
    if (dist > 6) {
      if (drag.touch) { drag.kind = 'orbit'; }
      else if (app.tool[app.mode] === 'move' || app.tool[app.mode] === 'rotate') {
        // tool-based transform: drag with the Move/Rotate tool
        const type = app.tool[app.mode] === 'move' ? 'G' : 'R';
        clickSelectIfNothing(drag.x0, drag.y0);
        startTransform(type, { x: drag.x0, y: drag.y0 }); const mm = modalActive(); drag = { kind: 'tooldrag' }; mm?.move({ x: p.x, y: p.y });
      } else drag.kind = 'box';
    }
  }
  if (drag?.kind === 'box') showBox(drag.x0, drag.y0, p.x, p.y);
  if (drag) { drag.lx = p.x; drag.ly = p.y; }
  void dx; void dy;
}
function clickSelectIfNothing(x, y) {
  const a = active();
  if (app.mode === 'object' && !app.selected.size) clickSelect(x, y, false);
  if (app.mode === 'pose' && a && !a.bones.some(b => b.sel)) clickSelect(x, y, false);
}

function onUp(e) {
  if (e.pointerType === 'touch') { touches.delete(e.pointerId); if (drag?.kind === 'pinch') { if (touches.size === 0) drag = null; return; } }
  if (!drag) return;
  const p = canvas ? local(e) : { x: 0, y: 0 };
  const d = drag; drag = null;
  if (d.kind === 'stroke') endStroke();
  else if (d.kind === 'tooldrag') { modalActive()?.confirm(); }
  else if (d.kind === 'lmb') clickSelect(p.x, p.y, d.mods.shift);
  else if (d.kind === 'box') { hideBox(); boxSelect({ x0: Math.min(d.x0, p.x), x1: Math.max(d.x0, p.x), y0: Math.min(d.y0, p.y), y1: Math.max(d.y0, p.y) }, d.mods.shift); }
  else if (d.kind === 'rmb' && Math.hypot(p.x - d.x0, p.y - d.y0) < 6) contextMenu(e.clientX, e.clientY);
}

function onWheel(e) {
  e.preventDefault();
  if (modalActive()) return;
  if (e.ctrlKey && Math.abs(e.deltaY) < 50) { zoom(Math.pow(1.01, e.deltaY)); return; } // trackpad pinch
  if (e.shiftKey) { pan(0, -e.deltaY * 0.5); return; }
  zoom(e.deltaY > 0 ? 1.12 : 1 / 1.12);
}

let boxEl = null;
function showBox(x0, y0, x1, y1) {
  if (!boxEl) { boxEl = document.createElement('div'); boxEl.style.cssText = 'position:absolute;border:1px dashed #fff;background:rgba(255,255,255,.06);pointer-events:none;z-index:5'; canvas.parentElement.appendChild(boxEl); }
  Object.assign(boxEl.style, { left: Math.min(x0, x1) + 'px', top: Math.min(y0, y1) + 'px', width: Math.abs(x1 - x0) + 'px', height: Math.abs(y1 - y0) + 'px', display: 'block' });
}
function hideBox() { if (boxEl) boxEl.style.display = 'none'; }

export function updateBrushCursor() {
  const el = document.getElementById('brush-cursor'); if (!el) return;
  const show = (app.mode === 'weight' || app.mode === 'sculpt') && mouse.inside && !modalActive() && !menuOpen();
  el.style.display = show ? 'block' : 'none';
  if (!show) return;
  const r = brushSettings().radius;
  Object.assign(el.style, { left: mouse.x - r + 'px', top: mouse.y - r + 'px', width: 2 * r + 'px', height: 2 * r + 'px' });
}

// ---------------------------------------------------------------- F / Shift+F: brush size and strength
function brushResize(strength) {
  const B = brushSettings(); const start = { ...B };
  const cx = mouse.x - (strength ? start.strength * 200 : start.radius), cy = mouse.y;
  const el = document.getElementById('brush-cursor');
  startModal({
    name: 'brush-resize',
    move(e) {
      const d = Math.hypot(e.x - cx, e.y - cy);
      if (strength) B.strength = Math.max(0.01, Math.min(1, d / 200)); else B.radius = Math.max(4, Math.min(400, d));
      setHud(strength ? `Strength: ${B.strength.toFixed(3)}` : `Radius: ${Math.round(B.radius)} px`);
      const r = strength ? B.strength * 200 : B.radius;
      Object.assign(el.style, { display: 'block', left: cx - r + 'px', top: cy - r + 'px', width: 2 * r + 'px', height: 2 * r + 'px' });
      emit('brush');
    },
    key(e) { if (e.key === 'Enter') { this.confirm(); return true; } if (e.key === 'Escape') { this.cancel(); return true; } return false; },
    confirm() { setHud(''); flag(strength ? 'brush-strength' : 'brush-radius'); emit('brush'); emit('changed'); updateBrushCursor(); },
    cancel() { Object.assign(B, start); setHud(''); emit('brush'); updateBrushCursor(); },
  });
  setHud(strength ? 'Move the mouse to set strength, click to confirm' : 'Move the mouse to set the brush size, click to confirm');
}

// ---------------------------------------------------------------- menus
export function addMenu(x, y) {
  if (app.mode === 'edit' && active()?.type === 'armature') {
    return showMenu({ x, y, title: 'Add', items: [{ label: 'Single Bone', icon: '🦴', action: () => ops.addObject('bone') }] });
  }
  if (app.mode !== 'object') return toast('Add objects in Object Mode (<kbd>Tab</kbd> out first)', 'warn');
  showMenu({
    x, y, title: 'Add', items: [
      { label: 'Cube', icon: '▣', action: () => ops.addObject('cube') },
      { label: 'UV Sphere', icon: '◍', action: () => ops.addObject('sphere') },
      { label: 'Cylinder', icon: '▯', action: () => ops.addObject('cylinder') },
      { label: 'Plane', icon: '▱', action: () => ops.addObject('plane') },
      { sep: true },
      { label: 'Armature', icon: '🦴', sc: 'single bone', action: () => ops.addObject('armature') },
      { label: 'Empty: Plain Axes', icon: '✛', action: () => ops.addObject('empty') },
      { label: 'Empty: Sphere', icon: '◯', action: () => ops.addObject('empty-sphere') },
      { sep: true },
      { label: 'Noodle (bendy tube)', icon: '🐛', action: () => ops.addObject('noodle') },
      { label: 'Beach ball', icon: '⚽', action: () => ops.addObject('ball') },
      { label: 'Clay blob (for sculpting)', icon: '🟤', action: () => ops.addObject('clay') },
      { sep: true },
      { label: 'Lofi the Yeti (rigged)', icon: '❄', action: () => ops.addCharacter('lofi') },
      { label: 'Blub (rigged)', icon: '🐟', action: () => ops.addCharacter('blub') },
      { label: 'Bear (rigged)', icon: '🐻', action: () => ops.addCharacter('bear') },
      { label: 'Katana (prop)', icon: '🗡', action: () => ops.addPropObj('katana') },
      { label: 'Kasa hat (prop)', icon: '👒', action: () => ops.addPropObj('kasa') },
    ],
  });
  flag('add-menu');
}

export function parentMenu(x, y) {
  const a = active(); const others = app.objects.filter(o => app.selected.has(o.id) && o !== a);
  if (app.mode === 'edit') return showMenu({ x, y, title: 'Make Parent', items: [{ label: 'Connected', action: () => ops.parentBonesOp(true) }, { label: 'Keep Offset', action: () => ops.parentBonesOp(false) }] });
  if (app.mode !== 'object') return;
  if (!a || !others.length) { toast('Ctrl+P needs two things: click the child, then <kbd>Shift</kbd>+click the parent', 'warn'); blip('error'); return; }
  const armParent = a.type === 'armature' && others.some(o => o.type === 'mesh');
  showMenu({
    x, y, title: 'Set Parent To', items: [
      { label: 'Object', action: () => ops.parentTo('object') },
      ...(armParent ? [{ sep: true }, { label: 'With Empty Groups', action: () => ops.parentTo('empty') }, { label: 'With Envelope Weights', action: () => ops.parentTo('envelope') }, { label: 'With Automatic Weights', action: () => ops.parentTo('auto'), id: 'auto' }] : []),
    ],
  });
  flag('parent-menu');
}

function deleteMenu(x, y) {
  if (app.mode === 'edit') return showMenu({ x, y, title: 'Delete', items: [{ label: 'Bones', action: () => ops.deleteSelected() }] });
  if (app.mode !== 'object') return;
  if (!app.selected.size) return;
  showMenu({ x, y, title: 'OK?', items: [{ label: 'Delete', action: () => ops.deleteSelected() }] });
}

function keyMenu(x, y) {
  showMenu({
    x, y, title: 'Insert Keyframe', items: [
      { label: 'Location', action: () => ops.insertKeyframe(['loc']) },
      { label: 'Rotation', action: () => ops.insertKeyframe(['rot']) },
      { label: 'Scale', action: () => ops.insertKeyframe(['scl']) },
      { label: 'Location, Rotation & Scale', action: () => ops.insertKeyframe() },
      { label: 'Location & Rotation', action: () => ops.insertKeyframe(['loc', 'rot']) },
    ],
  });
}

function contextMenu(x, y) {
  const a = active();
  const items = [];
  if (app.mode === 'object') {
    items.push({ label: 'Duplicate', sc: 'Shift D', action: () => { ops.duplicateSelected(); startTransform('G', mouse); } },
      { label: 'Parent…', sc: 'Ctrl P', action: () => parentMenu(x, y) }, { label: 'Clear Parent', sc: 'Alt P', action: () => ops.clearParentSel() },
      { label: 'Insert Keyframe', sc: 'I', action: () => ops.insertKeyframe() }, { sep: true }, { label: 'Delete', sc: 'X', action: () => ops.deleteSelected() });
  } else if (app.mode === 'pose') {
    items.push({ label: 'Insert Keyframe', sc: 'I', action: () => ops.insertKeyframe() }, { label: 'Add IK', sc: 'Shift I', action: () => ops.addIK() }, { label: 'Clear IK', sc: 'Ctrl Alt I', action: () => ops.clearIK() },
      { label: 'Copy Pose', sc: 'Ctrl C', action: () => copyPose(a) }, { label: 'Paste Pose', sc: 'Ctrl V', action: () => pastePose(a, false) }, { label: 'Paste Pose Flipped', sc: 'Shift Ctrl V', action: () => pastePose(a, true) },
      { label: 'Clear Transform', sc: 'Alt G/R/S', action: () => { ops.clearTransform('all'); } }, { label: 'Motion Paths', action: () => ops.calcPaths() });
  } else if (app.mode === 'edit') {
    items.push({ label: 'Extrude', sc: 'E', action: () => runExtrude() }, { label: 'Add Bone', sc: 'Shift A', action: () => ops.addObject('bone') }, { label: 'Make Parent', sc: 'Ctrl P', action: () => parentMenu(x, y) }, { label: 'Clear Parent', sc: 'Alt P', action: () => ops.clearBoneParent() }, { label: 'Symmetrize', action: () => ops.symmetrizeOp() }, { label: 'Rename', sc: 'F2', action: () => renamePrompt() }, { sep: true }, { label: 'Delete Bones', sc: 'X', action: () => ops.deleteSelected() });
  } else return;
  showMenu({ x, y, title: ops.MODES[app.mode] + ' Context Menu', items });
  flag('context-menu');
}

function runExtrude() {
  const made = ops.extrudeBones(); if (!made) return;
  const a = active();
  startTransform('G', mouse, { afterExtrude: true, onCancel: () => { /* restoreSnapshot already removed the new bones */ } });
  void a;
}

async function renamePrompt() {
  const a = active(); if (!a) return;
  const isBone = a.type === 'armature' && (app.mode === 'edit' || app.mode === 'pose') && a.activeBone;
  const v = await prompt(isBone ? 'Rename bone' : 'Rename object', isBone ? a.activeBone : a.name);
  if (v) ops.renameActive(v);
}

// ---------------------------------------------------------------- keyboard
const typing = (e) => { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };

function onKey(e) {
  if (typing(e) || menuOpen() || modalWindowOpen()) return;
  const m = modalActive();
  if (m) { if (m.key?.(e)) { e.preventDefault(); } return; }
  if (editorHovered() && editorKey(e)) { e.preventDefault(); return; }
  const lk = e.key.toLowerCase();
  if (lk === 'i' && !e.ctrlKey && !e.altKey && !e.shiftKey && hoverField?.onKey) { hoverField.onKey(); e.preventDefault(); return; }
  if (handleKey(e)) e.preventDefault();
}

/** Returns true if the key did something. Also used by the on-screen keypad. */
export function handleKey(e) {
  const k = e.key, code = e.code || '', ctrl = e.ctrlKey || e.metaKey, shift = e.shiftKey, alt = e.altKey;
  const a = active();
  const mx = mouse.inside ? mouse : { x: vp.width / 2, y: vp.height / 2 };
  const sx = canvas.getBoundingClientRect().left + mx.x, sy = canvas.getBoundingClientRect().top + mx.y;
  flag('key-' + (ctrl ? 'ctrl+' : '') + (shift ? 'shift+' : '') + (alt ? 'alt+' : '') + k.toLowerCase());
  // ---- everywhere
  if (ctrl && (k === 'z' || k === 'Z')) { shift ? redo() : undo(); return true; }
  if (ctrl && (k === 'y' || k === 'Y')) { redo(); return true; }
  if (code.startsWith('Numpad')) {
    const n = code.slice(6);
    const views = { 1: ctrl ? 'back' : 'front', 3: ctrl ? 'left' : 'right', 7: ctrl ? 'bottom' : 'top' };
    if (views[n]) { setView(views[n]); return true; }
    if (n === '5') { vp.isOrtho = !vp.isOrtho; vp.autoPersp = false; flag('ortho-toggle'); vp.dirty = true; return true; }
    if (n === '9') { vp.yaw += Math.PI; vp.pitch = Math.PI - vp.pitch; vp.dirty = true; return true; }
    if (n === 'Decimal') { ops.frameSelected(); return true; }
    if (n === '4') { orbit(-30.8, 0); return true; }
    if (n === '6') { orbit(30.8, 0); return true; }
    if (n === '8') { orbit(0, -30); return true; }
    if (n === '2') { orbit(0, 30); return true; }
    if (n === 'Add') { zoom(1 / 1.2); return true; }
    if (n === 'Subtract') { zoom(1.2); return true; }
  }
  if (k === 'Home') { ops.frameSelected(true); return true; }
  if (k === ' ' && !ctrl) { ops.togglePlay(shift && ctrl); return true; }
  if (k === 'ArrowLeft' && !alt) { shift ? ops.setFrame(app.frameStart) : ops.setFrame(app.frame - 1); return true; }
  if (k === 'ArrowRight' && !alt) { shift ? ops.setFrame(app.frameEnd) : ops.setFrame(app.frame + 1); return true; }
  if (k === 'ArrowUp') { ops.jumpKey(1); return true; }
  if (k === 'ArrowDown') { ops.jumpKey(-1); return true; }
  if (k === '`' || k === '~') {
    showPie(sx, sy, 'View', [{ label: 'Left', action: () => setView('left') }, { label: 'Right', action: () => setView('right') }, { label: 'Bottom', action: () => setView('bottom') }, { label: 'Top', action: () => setView('top') }, { label: 'Back', action: () => setView('back') }, { label: 'Front', action: () => setView('front') }, { label: 'Frame Selected', action: () => ops.frameSelected() }, { label: 'Frame All', action: () => ops.frameSelected(true) }]);
    flag('view-pie'); return true;
  }
  if ((k === 'z' || k === 'Z') && alt) { ops.toggleXray(); return true; }
  if ((k === 'z' || k === 'Z') && !ctrl && !shift) {
    showPie(sx, sy, 'Shading', [{ label: 'Wireframe', action: () => ops.setShading('wire') }, { label: 'Material Preview', action: () => ops.setShading('material') }, { label: 'Solid', action: () => ops.setShading('solid') }, { label: 'Toggle X-Ray', action: () => ops.toggleXray() }]);
    flag('shading-pie'); return true;
  }
  if ((k === 'n' || k === 'N') && !ctrl) { emit('toggle-npanel'); return true; }
  if ((k === 't' || k === 'T') && !ctrl && app.mode !== 'sculpt') { emit('toggle-toolbar'); return true; }
  if (k === 'Tab' && ctrl) { ops.togglePose(); return true; }
  if (k === 'Tab') { ops.toggleEdit(); return true; }
  if (k === 'F2') { renamePrompt(); return true; }
  if (k === 'Escape') return false;

  // ---- sculpt brushes
  if (app.mode === 'sculpt') {
    const map = { x: 'draw', c: 'clay', s: 'smooth', g: 'grab', i: 'inflate', p: 'pinch', C: 'crease', T: 'flatten' };
    const key = shift ? k.toUpperCase() : k.toLowerCase();
    if (k.toLowerCase() === 'f' && !ctrl) { brushResize(shift); return true; }
    if (map[key] && !ctrl && !alt) { app.tool.sculpt = map[key]; flag('sculpt-tool-' + map[key]); emit('changed'); toast('Brush: ' + map[key][0].toUpperCase() + map[key].slice(1)); return true; }
    if (k === 'x' && shift) { app.brush.sculpt.symX = !app.brush.sculpt.symX; toast('X symmetry ' + (app.brush.sculpt.symX ? 'on' : 'off')); emit('changed'); return true; }
    return false;
  }
  // ---- weight paint
  if (app.mode === 'weight') {
    if (k.toLowerCase() === 'f' && !ctrl) { brushResize(shift); return true; }
    if ((k === 'g' || k === 'r' || k === 's') && !ctrl && !alt) { startTransform(k.toUpperCase(), mx); return true; }
    if (alt && (k === 'r' || k === 'g' || k === 's' || k === 'R' || k === 'G' || k === 'S')) { ops.clearTransform({ r: 'rot', g: 'loc', s: 'scl' }[k.toLowerCase()]); return true; }
    if ((k === 'i' || k === 'I') && !alt) { ops.insertKeyframe(); return true; }
    if ((k === 'a' || k === 'A') && !ctrl && !shift) { ops.selectAll(alt ? 'deselect' : 'select'); return true; }
    return false;
  }

  // ---- transforms (object, pose, edit)
  const lk = k.toLowerCase();
  if ((lk === 'g' || lk === 'r' || lk === 's') && !ctrl && !alt && !shift) { startTransform(k.toUpperCase(), mx); return true; }
  if (alt && (lk === 'g' || lk === 'r' || lk === 's')) { ops.clearTransform({ g: 'loc', r: 'rot', s: 'scl' }[lk]); return true; }
  if (lk === 'a' && !ctrl && !shift) { ops.selectAll(alt ? 'deselect' : 'select'); return true; }
  if (lk === 'i' && ctrl && !shift && !alt) { ops.selectAll('invert'); return true; }
  if (lk === 'a' && shift) { addMenu(sx, sy); return true; }

  if (app.mode === 'object') {
    if (lk === 'x' && !ctrl || k === 'Delete') { k === 'Delete' ? ops.deleteSelected() : deleteMenu(sx, sy); return true; }
    if (lk === 'd' && shift) { const made = ops.duplicateSelected(); if (made) startTransform('G', mx); return true; }
    if (lk === 'p' && ctrl) { parentMenu(sx, sy); return true; }
    if (lk === 'p' && alt) { ops.clearParentSel(); return true; }
    if (lk === 'i' && alt) { ops.deleteKeyframe(); return true; }
    if (lk === 'i' && !ctrl) { ops.insertKeyframe(); return true; }
    if (lk === 'k') { keyMenu(sx, sy); return true; }
    if (lk === 'h' && !alt) { for (const o of app.objects) if (app.selected.has(o.id)) o.visible = false; app.selected = new Set(); emit('changed'); flag('hide'); return true; }
    if (lk === 'h' && alt) { for (const o of app.objects) o.visible = true; emit('changed'); return true; }
  }
  if (app.mode === 'pose') {
    if (lk === 'i' && shift && !ctrl) { ops.addIK(); return true; }
    if (lk === 'i' && ctrl && alt) { ops.clearIK(); return true; }
    if (lk === 'i' && alt) { ops.deleteKeyframe(); return true; }
    if (lk === 'i' && !ctrl) { ops.insertKeyframe(); return true; }
    if (lk === 'k') { keyMenu(sx, sy); return true; }
    if (lk === 'c' && ctrl) { copyPose(a); return true; }
    if (lk === 'v' && ctrl) { pastePose(a, shift); return true; }
  }
  if (app.mode === 'edit') {
    if (lk === 'e' && !ctrl) { runExtrude(); return true; }
    if ((lk === 'x' && !ctrl) || k === 'Delete') { k === 'Delete' ? ops.deleteSelected() : deleteMenu(sx, sy); return true; }
    if (lk === 'p' && ctrl) { parentMenu(sx, sy); return true; }
    if (lk === 'p' && alt) { ops.clearBoneParent(); return true; }
  }
  return false;
}

export { contextMenu, renamePrompt, runExtrude, keyMenu };
