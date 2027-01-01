// The frame around everything: top bar, workspace tabs, 3D view header, tool shelf, nav gizmo, N panel, status bar, keypad.
import * as THREE from 'three';
import { app, active, getObj, on, emit, flag, toast, undo, redo, undoInfo } from '../core/app.js';
import { activeBone } from '../core/armature.js';
import { vp, orbit, pan, zoom, setView } from '../render/viewport.js';
import { h, numField, vec, row } from './widgets.js';
import { showMenu } from './popup.js';
import * as ops from '../ops.js';
import { addMenu, parentMenu, handleKey, getMouse, contextMenu, runExtrude, renamePrompt, keyMenu } from '../tools/input.js';
import { modalActive } from '../tools/modal.js';
import { setEditor } from './timeline.js';
import { copyPose, pastePose } from '../core/posecopy.js';
import { keyState, insertKey } from '../core/anim.js';
import { checkpoint } from '../core/app.js';

export const WORKSPACES = [
  ['layout', 'Layout'], ['rigging', 'Rigging'], ['weight', 'Weight Paint'], ['animation', 'Animation'], ['graph', 'Graph'], ['sculpting', 'Sculpting'],
];
let ws = 'layout';
export function setWorkspace(id, quiet = false) {
  ws = id; const a = active();
  if (id === 'layout') { ops.setMode('object', true); setEditor('timeline'); }
  if (id === 'rigging') { const arm = a?.type === 'armature' ? a : app.objects.find(o => o.type === 'armature'); if (arm) { ops.setMode('object', true); ops.selectObject(arm.id); ops.setMode('edit', true); } else if (!quiet) toast('Add an armature first (Shift+A)', 'warn'); setEditor('timeline'); }
  if (id === 'weight') { const m = a?.type === 'mesh' ? a : app.objects.find(o => o.type === 'mesh' && o.armMod) || app.objects.find(o => o.type === 'mesh'); if (m) { ops.setMode('object', true); ops.selectObject(m.id); ops.setMode('weight', true); } setEditor('timeline'); }
  if (id === 'animation' || id === 'graph') { const arm = a?.type === 'armature' ? a : app.objects.find(o => o.type === 'armature'); if (arm) { ops.setMode('object', true); ops.selectObject(arm.id); ops.setMode('pose', true); } setEditor(id === 'graph' ? 'graph' : 'dopesheet'); }
  if (id === 'sculpting') { const m = a?.type === 'mesh' ? a : app.objects.find(o => o.type === 'mesh'); if (m) { ops.setMode('object', true); ops.selectObject(m.id); ops.setMode('sculpt', true); } else if (!quiet) toast('Add a mesh first (Shift+A > Clay blob)', 'warn'); setEditor('timeline'); }
  flag('workspace-' + id); renderWorkspaces(); emit('changed');
}
function renderWorkspaces() {
  const el = document.getElementById('workspaces'); el.innerHTML = '';
  for (const [id, label] of WORKSPACES) el.appendChild(h('button', { class: 'ws-tab' + (ws === id ? ' active' : ''), 'data-ws': id, onclick: () => setWorkspace(id) }, label));
}

// ---------------------------------------------------------------- top menus
export function initTopbar({ onLessons, onTips, onNew, onSave, onOpen, onExport, onAbout, onShortcuts }) {
  const menus = document.getElementById('menus');
  const defs = {
    File: () => [
      { label: 'New Scene', sc: '', action: onNew }, { sep: true },
      { label: 'Save Project (.json)', sc: 'Ctrl S', action: onSave }, { label: 'Open Project…', sc: 'Ctrl O', action: onOpen }, { sep: true },
      { label: 'Export glTF 2.0 (.glb) for Blender', action: onExport },
    ],
    Edit: () => [
      { label: 'Undo', sc: 'Ctrl Z', action: undo, disabled: !undoInfo().canUndo }, { label: 'Redo', sc: 'Shift Ctrl Z', action: redo, disabled: !undoInfo().canRedo },
    ],
    Add: () => { const r = document.getElementById('menus').getBoundingClientRect(); addMenu(r.left + 90, r.bottom + 20); return null; },
    View: () => [
      { label: 'Frame All', sc: 'Home', action: () => ops.frameSelected(true) }, { label: 'Frame Selected', sc: 'Numpad .', action: () => ops.frameSelected() }, { sep: true },
      { label: 'Front', sc: 'Numpad 1', action: () => setView('front') }, { label: 'Right', sc: 'Numpad 3', action: () => setView('right') }, { label: 'Top', sc: 'Numpad 7', action: () => setView('top') },
      { label: 'Perspective / Orthographic', sc: 'Numpad 5', action: () => { vp.isOrtho = !vp.isOrtho; vp.autoPersp = false; vp.dirty = true; } }, { sep: true },
      { label: 'Sidebar', sc: 'N', action: () => emit('toggle-npanel') }, { label: 'Toolbar', sc: 'T', action: () => emit('toggle-toolbar') },
      { label: 'Timeline', action: () => setEditor('timeline') }, { label: 'Dope Sheet', action: () => setEditor('dopesheet') }, { label: 'Graph Editor', action: () => setEditor('graph') },
    ],
    Help: () => [
      { label: 'Lessons', action: onLessons }, { label: 'Tips & tricks', action: onTips }, { label: 'Keyboard shortcuts', action: onShortcuts }, { sep: true }, { label: 'About Rig Dojo', action: onAbout },
    ],
  };
  for (const name of Object.keys(defs)) {
    const b = h('button', { class: 'menu-btn' }, name);
    b.addEventListener('click', () => { const items = defs[name](); if (items) showMenu({ anchor: b, items }); });
    menus.appendChild(b);
  }
  renderWorkspaces();
  document.getElementById('btn-lessons').onclick = onLessons;
  document.getElementById('btn-tips').onclick = onTips;
  const snd = document.getElementById('btn-sound'); snd.classList.toggle('muted', !app.sound);
  snd.onclick = () => { app.sound = !app.sound; snd.classList.toggle('muted', !app.sound); try { localStorage.setItem('rigdojo.sound', app.sound ? '1' : '0'); } catch {} };
  const kb = document.getElementById('btn-keys');
  kb.onclick = () => { const k = document.getElementById('keypad'); k.classList.toggle('open'); kb.classList.toggle('on', k.classList.contains('open')); };
  if (matchMedia('(pointer: coarse)').matches) { document.getElementById('keypad').classList.add('open'); kb.classList.add('on'); }
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); onSave(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') { e.preventDefault(); onOpen(); }
  });
}

// ---------------------------------------------------------------- 3D view header
export function initViewportHeader() {
  const el = document.getElementById('vp-header');
  const render = () => {
    const a = active();
    el.innerHTML = '';
    const modeBtn = h('button', { class: 'sel', id: 'mode-select', title: 'Interaction mode (Tab, Ctrl Tab)' }, ops.MODES[app.mode]);
    modeBtn.onclick = () => showMenu({ anchor: modeBtn, title: 'Mode', items: ops.modesFor(a).map(m => ({ label: ops.MODES[m], icon: app.mode === m ? '•' : '', action: () => ops.setMode(m) })) });
    el.appendChild(modeBtn);
    const menu = (label, items) => { const b = h('button', { class: 'menu-btn' }, label); b.onclick = () => showMenu({ anchor: b, items: items() }); return b; };
    el.appendChild(menu('View', () => [
      { label: 'Frame Selected', sc: 'Numpad .', action: () => ops.frameSelected() }, { label: 'Frame All', sc: 'Home', action: () => ops.frameSelected(true) },
      { label: 'Front', sc: 'Numpad 1', action: () => setView('front') }, { label: 'Right', sc: 'Numpad 3', action: () => setView('right') }, { label: 'Top', sc: 'Numpad 7', action: () => setView('top') },
      { label: 'Toggle Perspective', sc: 'Numpad 5', action: () => { vp.isOrtho = !vp.isOrtho; vp.dirty = true; } },
      { label: 'Sidebar', sc: 'N', action: () => emit('toggle-npanel') },
    ]));
    el.appendChild(menu('Select', () => [{ label: 'All', sc: 'A', action: () => ops.selectAll('select') }, { label: 'None', sc: 'Alt A', action: () => ops.selectAll('deselect') }, { label: 'Invert', sc: 'Ctrl I', action: () => ops.selectAll('invert') }]));
    if (app.mode === 'object' || app.mode === 'edit') { const b = h('button', { class: 'menu-btn' }, 'Add'); b.onclick = () => { const r = b.getBoundingClientRect(); addMenu(r.left + 20, r.bottom + 16); }; el.appendChild(b); }
    if (app.mode === 'object') el.appendChild(menu('Object', () => [
      { label: 'Parent…', sc: 'Ctrl P', action: () => { const r = el.getBoundingClientRect(); parentMenu(r.left + 200, r.bottom + 20); } }, { label: 'Clear Parent', sc: 'Alt P', action: () => ops.clearParentSel() },
      { label: 'Duplicate', sc: 'Shift D', action: () => ops.duplicateSelected() }, { label: 'Insert Keyframe', sc: 'I', action: () => ops.insertKeyframe() }, { label: 'Rename', sc: 'F2', action: () => renamePrompt() },
      { label: 'Clear Location', sc: 'Alt G', action: () => ops.clearTransform('loc') }, { label: 'Clear Rotation', sc: 'Alt R', action: () => ops.clearTransform('rot') }, { label: 'Clear Scale', sc: 'Alt S', action: () => ops.clearTransform('scl') },
      { sep: true }, { label: 'Delete', sc: 'X', action: () => ops.deleteSelected() },
    ]));
    if (app.mode === 'edit') el.appendChild(menu('Armature', () => [
      { label: 'Extrude', sc: 'E', action: () => runExtrude() }, { label: 'Add Bone', sc: 'Shift A', action: () => ops.addObject('bone') },
      { label: 'Make Parent…', sc: 'Ctrl P', action: () => { const r = el.getBoundingClientRect(); parentMenu(r.left + 200, r.bottom + 20); } }, { label: 'Clear Parent', sc: 'Alt P', action: () => ops.clearBoneParent() },
      { label: 'Symmetrize', action: () => ops.symmetrizeOp() }, { label: 'Rename Bone', sc: 'F2', action: () => renamePrompt() }, { sep: true }, { label: 'Delete Bones', sc: 'X', action: () => ops.deleteSelected() },
    ]));
    if (app.mode === 'pose') el.appendChild(menu('Pose', () => [
      { label: 'Insert Keyframe', sc: 'I', action: () => ops.insertKeyframe() }, { label: 'Keying menu…', sc: 'K', action: () => { const r = el.getBoundingClientRect(); keyMenu(r.left + 200, r.bottom + 20); } }, { label: 'Delete Keyframe', sc: 'Alt I', action: () => ops.deleteKeyframe() },
      { label: 'Clear Rotation', sc: 'Alt R', action: () => ops.clearTransform('rot') }, { label: 'Clear Location', sc: 'Alt G', action: () => ops.clearTransform('loc') }, { label: 'Clear Scale', sc: 'Alt S', action: () => ops.clearTransform('scl') },
      { sep: true }, { label: 'Add IK', sc: 'Shift I', action: () => ops.addIK() }, { label: 'Clear IK', sc: 'Ctrl Alt I', action: () => ops.clearIK() },
      { label: 'Copy Pose', sc: 'Ctrl C', action: () => copyPose(a) }, { label: 'Paste Pose', sc: 'Ctrl V', action: () => pastePose(a, false) }, { label: 'Paste Pose Flipped', sc: 'Shift Ctrl V', action: () => pastePose(a, true) },
      { sep: true }, { label: 'Calculate Motion Paths', action: () => ops.calcPaths() }, { label: 'Clear Motion Paths', action: () => ops.clearPaths() },
    ]));
    el.appendChild(h('div', { class: 'sep' }));
    const arm = a?.type === 'armature' ? a : a?.armMod && getObj(a.armMod);
    if (arm) el.appendChild(h('button', { class: 'mini' + (arm.inFront ? ' on' : ''), id: 'btn-infront', title: 'Armature > Viewport Display > In Front: draw bones over the mesh', onclick: () => ops.toggleInFront() }, '🦴 In Front'));
    el.appendChild(h('button', { class: 'mini' + (app.xray ? ' on' : ''), title: 'Toggle X-Ray (Alt Z)', onclick: () => ops.toggleXray() }, 'X-Ray'));
    el.appendChild(h('div', { class: 'seg', title: 'Viewport shading (Z)' },
      ...[['wire', '◌', 'Wireframe'], ['solid', '●', 'Solid'], ['material', '◐', 'Material Preview']].map(([id, ic, t]) => h('button', { class: 'mini' + (app.shading === id ? ' on' : ''), title: t, 'data-shading': id, onclick: () => ops.setShading(id) }, ic))));
    el.appendChild(h('span', { class: 'vp-title' }, (vp.isOrtho ? 'User Orthographic' : 'User Perspective')));
  };
  on('changed', render); on('mode', render); render();
}

// ---------------------------------------------------------------- tool shelf
const TOOLS = {
  object: [['select', '⬚', 'Select Box (drag to box-select)'], ['move', '✥', 'Move (drag, or press G)'], ['rotate', '⟳', 'Rotate (drag, or press R)']],
  edit: [['select', '⬚', 'Select Box'], ['move', '✥', 'Move (G)'], ['rotate', '⟳', 'Rotate (R)'], ['extrude', '⤴', 'Extrude (E)']],
  pose: [['select', '⬚', 'Select Box'], ['move', '✥', 'Move (G)'], ['rotate', '⟳', 'Rotate (R)']],
  weight: [['draw', '🖌', 'Draw'], ['blur', '💧', 'Blur'], ['average', '≋', 'Average'], ['sample', '💉', 'Sample Weight']],
  sculpt: [['draw', '✎', 'Draw (X)'], ['clay', '▤', 'Clay Strips (C)'], ['smooth', '◌', 'Smooth (S, or hold Shift)'], ['grab', '✋', 'Grab (G)'], ['inflate', '⊕', 'Inflate (I)'], ['crease', '⌄', 'Crease (Shift C)'], ['pinch', '⟩⟨', 'Pinch (P)'], ['flatten', '▭', 'Flatten (Shift T)']],
};
export function initToolbar() {
  const el = document.getElementById('toolbar');
  let shown = true;
  on('toggle-toolbar', () => { shown = !shown; el.style.display = shown ? '' : 'none'; });
  const render = () => {
    el.innerHTML = '';
    const list = TOOLS[app.mode] || [];
    for (const [id, icon, title] of list) {
      const b = h('button', { class: 'tool' + (app.tool[app.mode] === id ? ' active' : ''), title, 'data-tool': id }, icon);
      b.onclick = () => { if (id === 'extrude') { runExtrude(); return; } app.tool[app.mode] = id; flag('tool-' + app.mode + '-' + id); emit('changed'); };
      el.appendChild(b);
    }
  };
  on('changed', render); on('mode', render); render();
}

// ---------------------------------------------------------------- overlay text (top-left, like Blender)
export function initOverlayText() {
  const el = document.getElementById('vp-overlay-text');
  const render = () => {
    const a = active();
    let name = a ? a.name : '—';
    if (a?.type === 'armature' && (app.mode === 'pose' || app.mode === 'edit') && a.activeBone) name += ' : ' + a.activeBone;
    if (app.mode === 'weight' && a?.activeGroup) name += ' · group: ' + a.activeGroup;
    el.innerHTML = `<div class="big">${vp.isOrtho ? 'User Orthographic' : 'User Perspective'}</div><div>(${Math.round(app.frame)}) Scene Collection | ${escapeHtml(name)}</div>`;
  };
  on('changed', render); on('frame', render); render();
}
const escapeHtml = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

// ---------------------------------------------------------------- navigation gizmo (top right)
export function initNavGizmo() {
  const el = document.getElementById('nav-gizmo');
  const c = h('canvas', { width: 184, height: 184, title: 'Drag to orbit, click an axis to look along it' });
  el.appendChild(c);
  const g = c.getContext('2d');
  const btn = (icon, title, drag) => { const b = h('button', { class: 'nav-btn', title }, icon); hookDrag(b, drag); return b; };
  el.append(
    btn('✋', 'Drag to pan (Shift + middle mouse)', (dx, dy) => pan(dx, dy)),
    btn('🔍', 'Drag to zoom (mouse wheel)', (dx, dy) => zoom(Math.pow(1.01, dy))),
  );
  const cam = h('button', { class: 'nav-btn', title: 'Toggle perspective / orthographic (Numpad 5)' }, '▦'); cam.onclick = () => { vp.isOrtho = !vp.isOrtho; vp.autoPersp = false; vp.dirty = true; emit('changed'); };
  const home = h('button', { class: 'nav-btn', title: 'Frame all (Home)' }, '⌂'); home.onclick = () => ops.frameSelected(true);
  el.append(cam, home);
  let axes = [];
  const draw = () => {
    g.clearRect(0, 0, 184, 184);
    const q = vp.camera.quaternion.clone().invert();
    const list = [['X', [1, 0, 0], '#ff3352'], ['Y', [0, 1, 0], '#8bdc00'], ['Z', [0, 0, 1], '#2890ff'], ['-X', [-1, 0, 0], '#ff3352'], ['-Y', [0, -1, 0], '#8bdc00'], ['-Z', [0, 0, -1], '#2890ff']];
    axes = list.map(([n, v, col]) => { const p = new THREE.Vector3(...v).applyQuaternion(q); return { n, col, x: 92 + p.x * 62, y: 92 - p.y * 62, z: p.z }; }).sort((a, b) => a.z - b.z);
    g.fillStyle = 'rgba(80,80,80,.25)'; g.beginPath(); g.arc(92, 92, 86, 0, 7); g.fill();
    for (const a of axes) {
      const pos = !a.n.startsWith('-');
      if (pos) { g.strokeStyle = a.col; g.lineWidth = 4; g.beginPath(); g.moveTo(92, 92); g.lineTo(a.x, a.y); g.stroke(); }
      g.fillStyle = pos ? a.col : a.col + '66'; g.beginPath(); g.arc(a.x, a.y, pos ? 15 : 12, 0, 7); g.fill();
      if (pos) { g.fillStyle = '#111'; g.font = 'bold 17px sans-serif'; g.textAlign = 'center'; g.fillText(a.n, a.x, a.y + 6); }
    }
  };
  hookDrag(c, (dx, dy) => orbit(dx * 1.4, dy * 1.4), (x, y) => {
    const hit = [...axes].reverse().find(a => Math.hypot(a.x / 2 - x, a.y / 2 - y) < 10);
    if (!hit) return;
    setView({ X: 'right', '-X': 'left', Y: 'back', '-Y': 'front', Z: 'top', '-Z': 'bottom' }[hit.n]);
  });
  (function loop() { draw(); requestAnimationFrame(loop); })();
}
function hookDrag(el, onDrag, onClick) {
  let d = null;
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); d = { x: e.clientX, y: e.clientY, moved: false }; });
  el.addEventListener('pointermove', (e) => { if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true; if (d.moved) onDrag(dx, dy); d.x = e.clientX; d.y = e.clientY; });
  el.addEventListener('pointerup', (e) => { if (d && !d.moved && onClick) { const r = el.getBoundingClientRect(); onClick(e.clientX - r.left, e.clientY - r.top); } d = null; });
}

// ---------------------------------------------------------------- N panel
export function initNPanel() {
  const el = document.getElementById('npanel');
  on('toggle-npanel', () => { el.classList.toggle('open'); flag('npanel'); render(); });
  const render = () => {
    if (!el.classList.contains('open')) return;
    const a = active(); el.innerHTML = '';
    el.appendChild(h('div', { class: 'p-title', style: 'padding-top:0' }, 'Item'));
    if (!a) { el.appendChild(h('div', { class: 'dim' }, 'Nothing selected')); return; }
    const bone = (app.mode === 'pose' && a.type === 'armature') ? activeBone(a) : null;
    el.appendChild(h('div', { class: 'dim', style: 'margin-bottom:6px' }, bone ? `Bone: ${bone.name}` : a.name));
    const tgt = () => bone ? bone.basis : a;
    const L = ['X', 'Y', 'Z'];
    const f = (p, i, unit) => numField({ label: L[i], unit, get: () => tgt()[p][i], set: (v, fin) => { tgt()[p][i] = v; emit('changed'); if (fin && app.autoKey) insertKey(a, bone?.name ?? null, p, i, app.frame, v); }, keyState: () => keyState(a, bone?.name ?? null, p, i), onKey: () => checkpoint('Key', () => insertKey(a, bone?.name ?? null, p, i, app.frame, tgt()[p][i])) });
    el.append(h('div', { class: 'dim' }, 'Location'), vec([0, 1, 2].map(i => f('loc', i, 'm'))), h('div', { class: 'dim', style: 'margin-top:4px' }, 'Rotation'), vec([0, 1, 2].map(i => f('rot', i, 'deg'))), h('div', { class: 'dim', style: 'margin-top:4px' }, 'Scale'), vec([0, 1, 2].map(i => f('scl', i, ''))));
  };
  let t = 0; on('changed', () => { if (!t) t = requestAnimationFrame(() => { t = 0; render(); }); }); on('frame', render);
}

// ---------------------------------------------------------------- status bar
export function initStatusbar() {
  const el = document.getElementById('statusbar');
  const render = () => {
    const a = active(); const m = modalActive();
    const mb = (btn) => `<span class="mouse"></span>${btn}`;
    let hints;
    if (m) hints = [['LMB', 'Confirm'], ['RMB / Esc', 'Cancel'], ['X Y Z', 'Axis'], ['0-9', 'Type a value'], ['Ctrl', 'Snap'], ['Shift', 'Precise']];
    else hints = {
      object: [[mb('LMB'), 'Select'], [mb('MMB'), 'Rotate view'], ['Shift A', 'Add'], ['G R S', 'Move, rotate, scale'], ['Tab', 'Edit'], ['Ctrl Tab', 'Pose']],
      edit: [[mb('LMB'), 'Select bone / joint'], ['E', 'Extrude'], ['Shift A', 'Add bone'], ['G R S', 'Transform'], ['Ctrl P', 'Parent'], ['Tab', 'Back to Object']],
      pose: [[mb('LMB'), 'Select bone'], ['R', 'Rotate'], ['I', 'Keyframe'], ['Alt R', 'Reset rotation'], ['Shift I', 'Add IK'], ['Space', 'Play']],
      weight: [[mb('LMB'), 'Paint'], ['Ctrl LMB', 'Pick bone'], ['F', 'Radius'], ['Shift F', 'Strength'], ['R', 'Bend the selected bone']],
      sculpt: [[mb('LMB'), 'Sculpt'], ['Ctrl', 'Invert'], ['Shift', 'Smooth'], ['F', 'Radius'], ['X C S G I', 'Brushes']],
    }[app.mode];
    let stats = '';
    if (a?.type === 'mesh') { const md = app.meshes.get(a.mesh); stats = `${a.name} | Verts ${md.geom.attributes.position.count.toLocaleString()}`; }
    else if (a?.type === 'armature') stats = `${a.name} | Bones ${a.bones.length}`;
    el.innerHTML = hints.map(([k, v]) => `<span class="hint"><b>${k}</b> ${v}</span>`).join('') + `<span class="right">${stats} · Objects ${app.selected.size}/${app.objects.length} · frame ${Math.round(app.frame)}</span>`;
  };
  on('changed', render); on('mode', render); on('transforming', render); on('frame', render); render();
  setInterval(render, 600);
}

// ---------------------------------------------------------------- on-screen keys (touch screens)
export function initKeypad() {
  const el = document.getElementById('keypad');
  const keys = [
    ['Tab', { key: 'Tab' }, 'Edit'], ['Ctrl Tab', { key: 'Tab', ctrlKey: true }, 'Pose'], ['G', { key: 'g' }, 'Move'], ['R', { key: 'r' }, 'Rotate'], ['S', { key: 's' }, 'Scale'],
    ['X', { key: 'x' }, 'Axis/Del'], ['Y', { key: 'y' }, 'Axis'], ['Z', { key: 'z' }, 'Axis'], ['E', { key: 'e' }, 'Extrude'], ['I', { key: 'i' }, 'Key'],
    ['A', { key: 'a' }, 'Select'], ['⇧A', { key: 'A', shiftKey: true }, 'Add'], ['^P', { key: 'p', ctrlKey: true }, 'Parent'], ['⇧I', { key: 'I', shiftKey: true }, 'IK'],
    ['F', { key: 'f' }, 'Radius'], ['Space', { key: ' ' }, 'Play'], ['←', { key: 'ArrowLeft' }, 'Frame'], ['→', { key: 'ArrowRight' }, 'Frame'],
    ['↵', { key: 'Enter' }, 'OK'], ['Esc', { key: 'Escape' }, 'Cancel'], ['↶', { key: 'z', ctrlKey: true }, 'Undo'],
  ];
  for (const [label, ev, sub] of keys) {
    const b = h('button', {}, label, h('small', {}, sub));
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); });
    b.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const fake = { key: ev.key, code: '', ctrlKey: !!ev.ctrlKey, shiftKey: !!ev.shiftKey, altKey: false, metaKey: false, preventDefault() {} };
      const m = modalActive();
      if (m) { if (!m.key?.(fake) && ev.key === 'Enter') m.confirm(); return; }
      handleKey(fake);
    });
    el.appendChild(b);
  }
}

// ---------------------------------------------------------------- splitters
export function initSplitters() {
  const main = document.getElementById('main'), center = document.getElementById('center'), side = document.getElementById('side');
  const drag = (el, fn) => { el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); const mv = (ev) => fn(ev); const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); }); };
  drag(document.getElementById('split-h'), (e) => { const r = center.getBoundingClientRect(); const hh = Math.max(60, Math.min(r.height - 120, r.bottom - e.clientY)); center.style.setProperty('--ed-h', hh + 'px'); });
  drag(document.getElementById('split-v'), (e) => { const r = main.getBoundingClientRect(); const w = Math.max(200, Math.min(520, r.right - e.clientX)); main.style.setProperty('--side-w', w + 'px'); });
  drag(document.getElementById('split-side'), (e) => { const r = side.getBoundingClientRect(); const hh = Math.max(60, Math.min(r.height - 100, e.clientY - r.top)); side.style.setProperty('--out-h', hh + 'px'); });
}

export { contextMenu, getMouse, row };
