// The Outliner: every object in the scene, with bones under armatures.
import { app, active, getObj, on, emit, flag, checkpoint } from '../core/app.js';
import { h } from './widgets.js';
import * as ops from '../ops.js';
import { renameBone } from '../core/armature.js';

let body; const open = new Set();
export function initOutliner(el) {
  el.append(h('div', { class: 'region-head' }, '☰ Outliner', h('span', { style: 'margin-left:auto' }, 'Scene Collection')));
  body = h('div', { class: 'ol-body' }); el.appendChild(body);
  let t = 0; const later = () => { if (!t) t = requestAnimationFrame(() => { t = 0; render(); }); };
  on('changed', later); on('mode', later); on('restored', later);
  render();
}

function icon(o) { return { mesh: ['▲', 'ic-mesh'], armature: ['🦴', 'ic-arm'], empty: ['✛', 'ic-empty'] }[o.type]; }

export function render() {
  if (!body) return;
  body.innerHTML = '';
  const kids = (id) => app.objects.filter(o => (o.parent || null) === id);
  const walk = (o, depth) => {
    const [ic, cls] = icon(o);
    const hasKids = kids(o.id).length || o.type === 'armature' || o.armMod;
    const act = app.activeId && getObj(app.activeId);
    const holdsActive = !!act && (() => { let p = act.parent, n = 0; while (p && n++ < 50) { if (p === o.id) return true; p = getObj(p)?.parent; } return false; })();
    const isOpen = open.has(o.id) || holdsActive || (o.type === 'armature' && app.activeId === o.id && (app.mode === 'pose' || app.mode === 'edit'));
    const row = h('div', { class: 'ol-row' + (app.selected.has(o.id) ? ' selected' : '') + (app.activeId === o.id ? ' active' : ''), style: `padding-left:${depth * 14 + 2}px`, 'data-obj': o.name });
    const tw = h('span', { class: 'tw' }, hasKids ? (isOpen ? '▾' : '▸') : '');
    tw.addEventListener('click', (e) => { e.stopPropagation(); open.has(o.id) ? open.delete(o.id) : open.add(o.id); render(); });
    const nm = h('span', { class: 'nm' }, o.name);
    nm.addEventListener('dblclick', (e) => { e.stopPropagation(); inlineRename(nm, o.name, (v) => { checkpoint('Rename', () => { o.name = v; }); flag('renamed'); }); });
    const eye = h('span', { class: 'eye' + (o.visible === false ? ' off' : ''), title: 'Hide in viewport (H)' }, '👁');
    eye.addEventListener('click', (e) => { e.stopPropagation(); o.visible = o.visible === false; if (!o.visible) app.selected.delete(o.id); emit('changed'); });
    row.append(tw, h('span', { class: 'ic ' + cls }, ic), nm, eye);
    row.addEventListener('click', (e) => {
      if (app.mode !== 'object' && app.activeId !== o.id) ops.setMode('object', true);
      ops.selectObject(o.id, e.ctrlKey || e.shiftKey); flag('outliner-select');
    });
    body.appendChild(row);
    if (!isOpen) return;
    if (o.type === 'mesh' && o.armMod) body.appendChild(h('div', { class: 'ol-row', style: `padding-left:${(depth + 1) * 14 + 18}px` }, h('span', { class: 'ic ic-mod' }, '🔧'), h('span', { class: 'nm dim' }, 'Armature → ' + (getObj(o.armMod)?.name || '?'))));
    if (o.type === 'armature') boneRows(o, null, depth + 1);
    for (const c of kids(o.id)) walk(c, depth + 1);
  };
  for (const o of kids(null)) walk(o, 0);
  // orphans whose parent vanished
  for (const o of app.objects) if (o.parent && !getObj(o.parent)) walk(o, 0);
  if (!app.objects.length) body.appendChild(h('div', { class: 'p-help', style: 'padding:8px' }, 'Empty scene. Press Shift+A in the 3D view to add something.'));
}

function boneRows(arm, parent, depth) {
  for (const b of arm.bones.filter(x => (x.parent || null) === parent)) {
    const row = h('div', { class: 'ol-row' + (b.sel ? ' selected' : '') + (arm.activeBone === b.name && b.sel ? ' active' : ''), style: `padding-left:${depth * 14 + 18}px`, 'data-bone': b.name },
      h('span', { class: 'ic ic-bone' }, '⟋'), h('span', { class: 'nm' }, b.name + (b.constraints.length ? '  ⛓' : '')));
    row.addEventListener('click', (e) => {
      if (app.activeId !== arm.id) { if (app.mode !== 'object') ops.setMode('object', true); ops.selectObject(arm.id); }
      if (app.mode !== 'pose' && app.mode !== 'edit') ops.setMode('pose', true);
      ops.selectBone(arm, b.name, e.ctrlKey || e.shiftKey);
    });
    row.querySelector('.nm').addEventListener('dblclick', (e) => { e.stopPropagation(); const nm = e.target; inlineRename(nm, b.name, (v) => { checkpoint('Rename bone', () => renameBone(arm, b.name, v), { meshes: app.objects.filter(o => o.armMod === arm.id).map(o => o.id) }); flag('renamed-bone'); }); });
    body.appendChild(row);
    boneRows(arm, b.name, depth + 1);
  }
}

function inlineRename(el, value, done) {
  const inp = h('input', {}); inp.value = value; el.innerHTML = ''; el.appendChild(inp); inp.focus(); inp.select();
  const fin = (ok) => { if (ok && inp.value.trim() && inp.value !== value) done(inp.value.trim()); render(); };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); });
  inp.addEventListener('blur', () => fin(true));
  inp.addEventListener('click', (e) => e.stopPropagation());
}
export { active };
