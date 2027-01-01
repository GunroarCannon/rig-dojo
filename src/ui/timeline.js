// Bottom editor: Timeline, Dope Sheet and Graph Editor, drawn on one canvas.
import { app, active, getObj, on, emit, flag, toast, checkpoint, snapshot, commitSnapshot, restoreSnapshot, blip } from '../core/app.js';
import { channelsOf, evalCurve, curveColor, curveLabel, keyFrames, EASING_TYPES, autoSlope } from '../core/anim.js';
import { startModal, setHud, modalActive } from '../tools/modal.js';
import { showMenu } from './popup.js';
import { h, numField } from './widgets.js';
import * as ops from '../ops.js';

const RULER = 24, CHAN_W = 180, ROW = 22;
let canvas, ctx, header, W = 1, H = 1, dpr = 1;
const view = { f0: -2, f1: 100, v0: -2, v1: 2, scroll: 0 };
let hovered = false;
const hidden = new Set(); // graph: curves hidden by the user

export const editorHovered = () => hovered;

export function initTimeline(hdr, cv) {
  header = hdr; canvas = cv; ctx = cv.getContext('2d');
  buildHeader();
  new ResizeObserver(resize).observe(cv); resize();
  cv.addEventListener('pointerenter', () => { hovered = true; });
  cv.addEventListener('pointerleave', () => { hovered = false; });
  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('wheel', onWheel, { passive: false });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  let t = 0; const later = () => { if (!t) t = requestAnimationFrame(() => { t = 0; draw(); syncHeader(); }); };
  on('changed', later); on('frame', later); on('play', later); on('restored', later); on('mode', later);
  on('editor', () => { buildHeader(); fitView(); later(); });
  fitView(); draw();
}
function resize() { dpr = Math.min(2, window.devicePixelRatio || 1); W = canvas.clientWidth; H = canvas.clientHeight; canvas.width = W * dpr; canvas.height = H * dpr; draw(); }

// ---------------------------------------------------------------- header
let frameField, startField, endField, playBtn, recBtn;
function buildHeader() {
  header.innerHTML = '';
  const sel = h('select', { class: 'txt', style: 'width:auto', title: 'Editor type' });
  for (const [v, l] of [['timeline', '⏱ Timeline'], ['dopesheet', '◆ Dope Sheet'], ['graph', '📈 Graph Editor']]) { const o = h('option', { value: v }, l); if (v === app.editor) o.selected = true; sel.appendChild(o); }
  sel.addEventListener('change', () => { setEditor(sel.value); });
  sel.addEventListener('keydown', (e) => e.stopPropagation());
  sel.id = 'editor-type';
  const pb = (label, title, fn, cls = '') => h('button', { class: 'play-btn ' + cls, title, onclick: fn }, label);
  playBtn = pb('▶', 'Play (Space)', () => ops.togglePlay());
  recBtn = pb('●', 'Auto Keying: key every change', () => { app.autoKey = !app.autoKey; flag('autokey-' + app.autoKey); emit('changed'); }, 'rec');
  frameField = numField({ get: () => app.frame, set: (v) => ops.setFrame(v), step: 0.25, digits: 0 }); frameField.style.width = '60px'; frameField.style.flex = 'none'; frameField.title = 'Current frame';
  startField = numField({ label: 'Start', get: () => app.frameStart, set: (v) => { app.frameStart = Math.round(v); emit('changed'); }, step: 0.25, digits: 0 }); startField.style.width = '96px'; startField.style.flex = 'none';
  endField = numField({ label: 'End', get: () => app.frameEnd, set: (v) => { app.frameEnd = Math.max(app.frameStart + 1, Math.round(v)); emit('changed'); }, step: 0.25, digits: 0 }); endField.style.width = '92px'; endField.style.flex = 'none';
  header.append(sel, h('span', { class: 'sep' }),
    recBtn,
    pb('⏮', 'Jump to start (Shift ←)', () => ops.setFrame(app.frameStart)), pb('◆◀', 'Previous keyframe (↓)', () => ops.jumpKey(-1)),
    pb('◀', 'Play backwards', () => ops.togglePlay(true)), playBtn,
    pb('▶◆', 'Next keyframe (↑)', () => ops.jumpKey(1)), pb('⏭', 'Jump to end (Shift →)', () => ops.setFrame(app.frameEnd)),
    frameField, startField, endField,
  );
  if (app.editor !== 'timeline') header.append(
    h('span', { class: 'sep' }),
    h('button', { class: 'mini', onclick: (e) => interpMenu(e.clientX, e.clientY), title: 'Interpolation mode of selected keys (T)' }, 'Interpolation'),
    h('button', { class: 'mini', onclick: () => { fitView(); draw(); }, title: 'Frame all (Home)' }, 'View All'),
  );
  header.append(h('span', { class: 'lbl', style: 'margin-left:6px', id: 'ed-hint' }, hint()));
  syncHeader();
}
function hint() {
  return {
    timeline: 'Click or drag to scrub · diamonds are keys of what you selected',
    dopesheet: 'Click ◆ to select · G move · X delete · Shift D duplicate · T interpolation',
    graph: 'Click points to select · G move · T interpolation · Home view all · wheel zoom',
  }[app.editor];
}
function syncHeader() {
  if (!playBtn) return;
  playBtn.textContent = app.playing ? '⏸' : '▶'; playBtn.classList.toggle('on', !!app.playing);
  recBtn.classList.toggle('on', app.autoKey);
  frameField.refresh(); startField.refresh(); endField.refresh();
}
export function setEditor(e) { app.editor = e; flag('editor-' + e); emit('editor'); emit('changed'); }

// ---------------------------------------------------------------- data for drawing
function visibleObjects() {
  const a = active();
  const objs = app.objects.filter(o => o.action && (app.selected.has(o.id) || o === a));
  if (a?.type === 'mesh' && a.armMod && app.mode === 'weight') { const arm = getObj(a.armMod); if (arm?.action && !objs.includes(arm)) objs.push(arm); }
  return objs;
}
function selectedBoneNames(o) { return o.type === 'armature' && (app.mode === 'pose' || app.mode === 'weight') ? new Set(o.bones.filter(b => b.sel).map(b => b.name)) : null; }

/** Rows of the dope sheet: [{label, level, curves:[fc...], obj}] */
function dopeRows() {
  const rows = [];
  const objs = visibleObjects();
  const all = [];
  for (const o of objs) {
    const groups = channelsOf(o);
    const selB = selectedBoneNames(o);
    const sub = [];
    for (const [g, list] of groups) {
      if (selB && selB.size && g !== 'Object Transforms' && !selB.has(g)) continue;
      sub.push({ label: g, level: 2, curves: list, obj: o });
    }
    if (!sub.length) continue;
    const curves = sub.flatMap(r => r.curves);
    all.push(...curves.map(c => [o, c]));
    rows.push({ label: o.name, level: 1, curves, obj: o }, ...sub);
  }
  if (rows.length) rows.unshift({ label: 'Summary', level: 0, curves: all.map(x => x[1]), objs: all });
  return rows;
}
function graphCurves() {
  const out = [];
  for (const r of dopeRows()) if (r.level === 2) for (const c of r.curves) out.push({ fc: c, obj: r.obj, group: r.label });
  return out;
}

// ---------------------------------------------------------------- coordinates
const left = () => app.editor === 'timeline' ? 0 : CHAN_W;
const fx = (f) => left() + (f - view.f0) / (view.f1 - view.f0) * (W - left());
const xf = (x) => view.f0 + (x - left()) / (W - left()) * (view.f1 - view.f0);
const vy = (v) => RULER + (1 - (v - view.v0) / (view.v1 - view.v0)) * (H - RULER);
const yv = (y) => view.v0 + (1 - (y - RULER) / (H - RULER)) * (view.v1 - view.v0);
export function fitView() {
  view.f0 = app.frameStart - 3; view.f1 = app.frameEnd + 4;
  if (app.editor === 'graph') {
    let lo = Infinity, hi = -Infinity, f0 = Infinity, f1 = -Infinity;
    for (const { fc } of graphCurves()) { if (hidden.has(fc)) continue; for (const k of fc.keys) { lo = Math.min(lo, k.v); hi = Math.max(hi, k.v); f0 = Math.min(f0, k.f); f1 = Math.max(f1, k.f); } }
    if (lo === Infinity) { lo = -1; hi = 1; }
    if (hi - lo < 0.2) { lo -= 0.1; hi += 0.1; }
    const pad = (hi - lo) * 0.15; view.v0 = lo - pad; view.v1 = hi + pad;
    if (f0 !== Infinity) { view.f0 = Math.min(view.f0, f0 - 3); view.f1 = Math.max(view.f1, f1 + 3); }
  }
}

// ---------------------------------------------------------------- drawing
function draw() {
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#262626'; ctx.fillRect(0, 0, W, H);
  // frame range shading outside start/end
  ctx.fillStyle = '#1e1e1e';
  const sx = fx(app.frameStart), ex = fx(app.frameEnd);
  ctx.fillRect(left(), RULER, Math.max(0, sx - left()), H); ctx.fillRect(ex, RULER, W - ex, H);
  // grid
  const span = view.f1 - view.f0, pxPer = (W - left()) / span;
  const step = [1, 2, 5, 10, 20, 50, 100].find(s => s * pxPer > 42) || 200;
  ctx.font = '11px sans-serif'; ctx.textAlign = 'center';
  for (let f = Math.ceil(view.f0 / step) * step; f <= view.f1; f += step) {
    const x = Math.round(fx(f)) + .5; ctx.strokeStyle = '#333'; ctx.beginPath(); ctx.moveTo(x, RULER); ctx.lineTo(x, H); ctx.stroke();
  }
  if (app.editor === 'graph') drawGraph(); else if (app.editor === 'dopesheet') drawDope(); else drawTimeline();
  // ruler
  ctx.fillStyle = '#2f2f2f'; ctx.fillRect(left(), 0, W - left(), RULER);
  ctx.fillStyle = '#aaa';
  for (let f = Math.ceil(view.f0 / step) * step; f <= view.f1; f += step) ctx.fillText(String(f), fx(f), 15);
  // playhead
  const px = Math.round(fx(app.frame)) + .5;
  ctx.strokeStyle = '#4d8ef0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px, RULER); ctx.lineTo(px, H); ctx.stroke(); ctx.lineWidth = 1;
  const label = String(Math.round(app.frame)); const bw = Math.max(26, ctx.measureText(label).width + 12);
  ctx.fillStyle = '#4d8ef0'; roundRect(px - bw / 2, 3, bw, 18, 4); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 11px sans-serif'; ctx.fillText(label, px, 16);
  if (boxSel) { ctx.strokeStyle = '#fff'; ctx.setLineDash([4, 3]); ctx.strokeRect(boxSel.x0 + .5, boxSel.y0 + .5, boxSel.x1 - boxSel.x0, boxSel.y1 - boxSel.y0); ctx.setLineDash([]); }
}
function roundRect(x, y, w, hh, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + hh, r); ctx.arcTo(x + w, y + hh, x, y + hh, r); ctx.arcTo(x, y + hh, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function diamond(x, y, s, sel, color) {
  ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s, y); ctx.closePath();
  ctx.fillStyle = sel ? '#ffbe50' : (color || '#e8e8e8'); ctx.fill(); ctx.strokeStyle = '#111'; ctx.stroke();
}

function drawTimeline() {
  const frames = new Map(); // frame -> selected?
  for (const o of visibleObjects()) {
    const selB = selectedBoneNames(o);
    for (const fc of o.action.fcurves) {
      if (selB && selB.size && fc.bone && !selB.has(fc.bone)) continue;
      for (const k of fc.keys) frames.set(k.f, (frames.get(k.f) || false) || k.sel);
    }
  }
  const y = RULER + Math.min(40, (H - RULER) / 2);
  for (const [f, s] of frames) diamond(fx(f), y, 6, s);
  if (!frames.size) {
    ctx.fillStyle = '#777'; ctx.textAlign = 'left'; ctx.font = '12px sans-serif';
    ctx.fillText(app.objects.some(o => o.action) ? 'Select an animated object (or bones) to see its keys here' : 'No keyframes yet. Select something and press I to insert one.', 12, RULER + 22);
  }
}

function drawDope() {
  const rows = dopeRows();
  ctx.textAlign = 'left'; ctx.font = '12px sans-serif';
  rows.forEach((r, i) => {
    const y = RULER + i * ROW - view.scroll; if (y < RULER - ROW || y > H) return;
    ctx.fillStyle = r.level === 0 ? '#38393d' : r.level === 1 ? '#2f3238' : (i % 2 ? '#2b2b2b' : '#292929');
    ctx.fillRect(0, y, W, ROW);
    ctx.fillStyle = r.level === 2 ? '#d4d4d4' : '#fff'; ctx.fillText((r.level === 1 ? '▾ ' : r.level === 2 ? '    ' : '') + r.label, 8, y + 15);
    const fr = new Map();
    for (const c of r.curves) for (const k of c.keys) fr.set(k.f, (fr.get(k.f) || false) || k.sel);
    ctx.save(); ctx.beginPath(); ctx.rect(CHAN_W, y, W - CHAN_W, ROW); ctx.clip();
    for (const [f, s] of fr) diamond(fx(f), y + ROW / 2, r.level === 2 ? 5 : 6, s, r.level === 0 ? '#c8c8c8' : null);
    ctx.restore();
  });
  ctx.fillStyle = '#202020'; ctx.fillRect(CHAN_W - 1, RULER, 1, H);
  if (!rows.length) { ctx.fillStyle = '#777'; ctx.fillText('No keys to show. Select an animated object, or bones in Pose Mode.', CHAN_W + 12, RULER + 22); }
}

function drawGraph() {
  const curves = graphCurves();
  // value grid
  const vspan = view.v1 - view.v0; const vstep = niceStep(vspan / ((H - RULER) / 36));
  ctx.font = '10px sans-serif'; ctx.textAlign = 'left';
  for (let v = Math.ceil(view.v0 / vstep) * vstep; v <= view.v1; v += vstep) {
    const y = Math.round(vy(v)) + .5; ctx.strokeStyle = Math.abs(v) < vstep / 2 ? '#4a4a4a' : '#333'; ctx.beginPath(); ctx.moveTo(CHAN_W, y); ctx.lineTo(W, y); ctx.stroke();
    ctx.fillStyle = '#888'; ctx.fillText(+v.toFixed(3) + '', CHAN_W + 3, y - 2);
  }
  // curves
  ctx.save(); ctx.beginPath(); ctx.rect(CHAN_W, RULER, W - CHAN_W, H - RULER); ctx.clip();
  for (const { fc } of curves) {
    if (hidden.has(fc) || !fc.keys.length) continue;
    const col = curveColor(fc); const selAny = fc.keys.some(k => k.sel);
    ctx.strokeStyle = col; ctx.globalAlpha = selAny || !curves.some(c => c.fc.keys.some(k => k.sel)) ? 1 : 0.5; ctx.lineWidth = 1.6; ctx.beginPath();
    for (let x = CHAN_W; x <= W; x += 2) { const v = evalCurve(fc, xf(x)); const y = vy(v); x === CHAN_W ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
    ctx.stroke(); ctx.lineWidth = 1; ctx.globalAlpha = 1;
    fc.keys.forEach((k, i) => {
      const x = fx(k.f), y = vy(k.v);
      if (k.sel && k.ip === 'BEZIER') { // draw the (automatic) handles
        const m = autoSlope(fc.keys, i); const dfL = i > 0 ? (k.f - fc.keys[i - 1].f) / 3 : 4, dfR = i < fc.keys.length - 1 ? (fc.keys[i + 1].f - k.f) / 3 : 4;
        ctx.strokeStyle = '#bbb'; ctx.beginPath(); ctx.moveTo(fx(k.f - dfL), vy(k.v - m * dfL)); ctx.lineTo(fx(k.f + dfR), vy(k.v + m * dfR)); ctx.stroke();
        for (const [hx, hy] of [[fx(k.f - dfL), vy(k.v - m * dfL)], [fx(k.f + dfR), vy(k.v + m * dfR)]]) { ctx.fillStyle = '#ddd'; ctx.beginPath(); ctx.arc(hx, hy, 2.5, 0, 7); ctx.fill(); }
      }
      ctx.fillStyle = k.sel ? '#ffbe50' : '#111'; ctx.strokeStyle = k.sel ? '#fff' : col; ctx.fillRect(x - 3.5, y - 3.5, 7, 7); ctx.strokeRect(x - 3.5, y - 3.5, 7, 7);
    });
  }
  ctx.restore();
  // channel list
  ctx.fillStyle = '#2b2b2b'; ctx.fillRect(0, RULER, CHAN_W, H); ctx.fillStyle = '#2f2f2f'; ctx.fillRect(0, 0, CHAN_W, RULER);
  ctx.font = '12px sans-serif';
  let lastGroup = null, i = 0;
  for (const { fc, group } of curves) {
    if (group !== lastGroup) { const y = RULER + i * ROW - view.scroll; ctx.fillStyle = '#34363b'; ctx.fillRect(0, y, CHAN_W, ROW); ctx.fillStyle = '#fff'; ctx.fillText(group, 8, y + 15); i++; lastGroup = group; }
    const y = RULER + i * ROW - view.scroll;
    ctx.fillStyle = curveColor(fc); ctx.fillRect(12, y + 7, 8, 8);
    ctx.fillStyle = hidden.has(fc) ? '#666' : '#ddd'; ctx.fillText(curveLabel(fc), 26, y + 15);
    fc._row = y; i++;
  }
  ctx.fillStyle = '#202020'; ctx.fillRect(CHAN_W - 1, RULER, 1, H);
  if (!curves.length) { ctx.fillStyle = '#777'; ctx.fillText('No curves to show. Select an animated object, or bones in Pose Mode.', CHAN_W + 12, RULER + 22); }
}
function niceStep(raw) { const p = 10 ** Math.floor(Math.log10(raw)); const m = raw / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }

// ---------------------------------------------------------------- interaction
let drag = null, boxSel = null;
function local(e) { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

function allKeys() {
  const out = [];
  if (app.editor === 'graph') { for (const { fc, obj } of graphCurves()) if (!hidden.has(fc)) for (const k of fc.keys) out.push({ k, fc, obj }); }
  else if (app.editor === 'dopesheet') { const seen = new Set(); for (const r of dopeRows()) if (r.level === 2) for (const c of r.curves) if (!seen.has(c)) { seen.add(c); for (const k of c.keys) out.push({ k, fc: c, obj: r.obj }); } }
  else for (const o of visibleObjects()) { const selB = selectedBoneNames(o); for (const fc of o.action.fcurves) { if (selB && selB.size && fc.bone && !selB.has(fc.bone)) continue; for (const k of fc.keys) out.push({ k, fc, obj: o }); } }
  return out;
}
function keysAt(x, y) {
  if (app.editor === 'graph') {
    const hit = []; for (const it of allKeys()) { if (Math.hypot(fx(it.k.f) - x, vy(it.k.v) - y) < 7) hit.push(it); }
    return hit.slice(0, 1);
  }
  if (app.editor === 'dopesheet') {
    const rows = dopeRows(); const i = Math.floor((y - RULER + view.scroll) / ROW); const r = rows[i]; if (!r) return [];
    const out = []; for (const c of r.curves) for (const k of c.keys) if (Math.abs(fx(k.f) - x) < 7) out.push({ k, fc: c });
    return out;
  }
  return allKeys().filter(it => Math.abs(fx(it.k.f) - x) < 7 && y > RULER);
}

function onDown(e) {
  const p = local(e);
  if (e.button === 1) { drag = { kind: 'pan', x: p.x, y: p.y, f0: view.f0, f1: view.f1, v0: view.v0, v1: view.v1 }; e.preventDefault(); return; }
  if (e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  if (p.y < RULER || app.editor === 'timeline') {
    // scrub (clicking keys in the timeline body still selects them)
    if (app.editor === 'timeline' && p.y > RULER) { const hit = keysAt(p.x, p.y); if (hit.length && e.shiftKey) { hit.forEach(it => { it.k.sel = !it.k.sel; }); draw(); return; } }
    drag = { kind: 'scrub' }; scrubTo(p.x); return;
  }
  if (p.x < CHAN_W) {
    if (app.editor === 'graph') { for (const { fc } of graphCurves()) if (fc._row !== undefined && p.y >= fc._row && p.y < fc._row + ROW) { hidden.has(fc) ? hidden.delete(fc) : hidden.add(fc); draw(); break; } }
    return;
  }
  const hit = keysAt(p.x, p.y);
  if (hit.length) {
    if (!e.shiftKey) for (const it of allKeys()) it.k.sel = false;
    const on = e.shiftKey ? !hit.every(it => it.k.sel) : true;
    for (const it of hit) it.k.sel = on;
    flag('key-selected'); draw(); emit('changed');
    drag = { kind: 'maybe-move', x: p.x, y: p.y };
    return;
  }
  drag = { kind: 'box', x0: p.x, y0: p.y, shift: e.shiftKey };
}
function onMove(e) {
  if (!drag) return;
  const p = local(e);
  if (drag.kind === 'scrub') scrubTo(p.x);
  else if (drag.kind === 'pan') {
    const df = (p.x - drag.x) / (W - left()) * (drag.f1 - drag.f0); view.f0 = drag.f0 - df; view.f1 = drag.f1 - df;
    if (app.editor === 'graph') { const dv = (p.y - drag.y) / (H - RULER) * (drag.v1 - drag.v0); view.v0 = drag.v0 + dv; view.v1 = drag.v1 + dv; }
    draw();
  } else if (drag.kind === 'maybe-move') {
    if (Math.hypot(p.x - drag.x, p.y - drag.y) > 4) { const start = { x: drag.x, y: drag.y }; drag = null; grabKeys(start, e); }
  } else if (drag.kind === 'box') { boxSel = { x0: Math.min(drag.x0, p.x), y0: Math.min(drag.y0, p.y), x1: Math.max(drag.x0, p.x), y1: Math.max(drag.y0, p.y) }; draw(); }
}
function onUp(e) {
  if (!drag) return;
  const d = drag; drag = null;
  if (d.kind === 'box') {
    const b = boxSel; boxSel = null;
    if (!b || (b.x1 - b.x0 < 3 && b.y1 - b.y0 < 3)) { if (!d.shift) { for (const it of allKeys()) it.k.sel = false; } draw(); emit('changed'); return; }
    if (!d.shift) for (const it of allKeys()) it.k.sel = false;
    if (app.editor === 'graph') { for (const it of allKeys()) { const x = fx(it.k.f), y = vy(it.k.v); if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) it.k.sel = true; } }
    else { const rows = dopeRows(); rows.forEach((r, i) => { const y = RULER + i * ROW - view.scroll + ROW / 2; if (y < b.y0 || y > b.y1) return; for (const c of r.curves) for (const k of c.keys) { const x = fx(k.f); if (x >= b.x0 && x <= b.x1) k.sel = true; } }); }
    flag('key-box'); draw(); emit('changed');
  }
  void e;
}
function scrubTo(x) { ops.setFrame(Math.round(xf(x))); flag('scrubbed'); }
function onWheel(e) {
  e.preventDefault();
  const p = local(e);
  if (app.editor === 'dopesheet' && e.shiftKey) { view.scroll = Math.max(0, view.scroll + e.deltaY * 0.5); draw(); return; }
  const k = e.deltaY > 0 ? 1.15 : 1 / 1.15;
  if (app.editor === 'graph' && e.ctrlKey) { const v = yv(p.y); view.v0 = v + (view.v0 - v) * k; view.v1 = v + (view.v1 - v) * k; }
  else { const f = xf(p.x); view.f0 = f + (view.f0 - f) * k; view.f1 = f + (view.f1 - f) * k; }
  draw();
}

// ---------------------------------------------------------------- key operations
function selected() { return allKeys().filter(it => it.k.sel); }
function sortAll() { for (const o of app.objects) if (o.action) for (const fc of o.action.fcurves) fc.keys.sort((a, b) => a.f - b.f); }

function grabKeys(start, e) {
  const sel = selected(); if (!sel.length) return toast('Select keys first', 'warn');
  const snap = snapshot();
  const orig = sel.map(it => ({ it, f: it.k.f, v: it.k.v }));
  const r = canvas.getBoundingClientRect();
  let lock = app.editor === 'graph' ? null : 'x';
  const apply = (cx, cy) => {
    const x = cx - r.left, y = cy - r.top;
    const df = Math.round(xf(x) - xf(start.x));
    const dv = yv(y) - yv(start.y);
    for (const o of orig) { if (lock !== 'y') o.it.k.f = o.f + df; if (app.editor === 'graph' && lock !== 'x') o.it.k.v = o.v + dv; }
    setHud(app.editor === 'graph' ? `Move keys: ${df} frames, ${dv.toFixed(3)} value ${lock ? '(' + lock.toUpperCase() + ' only)' : ''}` : `Move keys: ${df > 0 ? '+' : ''}${df} frames`);
    ops.setFrame(app.frame, { force: true }); draw();
  };
  apply(e.clientX, e.clientY);
  startModal({
    name: 'ed-grab',
    move(ev) { apply(ev.cx ?? ev.x, ev.cy ?? ev.y); this.last = ev; },
    key(ev) {
      if (ev.key === 'Escape') { this.cancel(); return true; } if (ev.key === 'Enter') { this.confirm(); return true; }
      if (app.editor === 'graph' && (ev.key === 'x' || ev.key === 'y')) { lock = lock === ev.key ? null : ev.key; return true; }
      return false;
    },
    confirm() {
      setHud(''); sortAll();
      // keys landing on the same frame: the moved (selected) one wins
      for (const o of app.objects) if (o.action) for (const fc of o.action.fcurves) {
        const byF = new Map();
        for (const k of fc.keys) { k.f = Math.round(k.f * 100) / 100; const prev = byF.get(k.f); if (!prev || (k.sel && !prev.sel)) byF.set(k.f, k); }
        fc.keys = [...byF.values()].sort((a, b) => a.f - b.f);
      }
      commitSnapshot('Move keys', snap); flag('keys-moved'); ops.setFrame(app.frame, { force: true }); emit('changed'); draw();
    },
    cancel() { setHud(''); restoreSnapshot(snap); emit('changed'); draw(); },
  });
}

/** S in the Dope Sheet: stretch or squeeze the timing of the selected keys around the current frame. */
function scaleKeys() {
  const sel = selected(); if (!sel.length) return toast('Select keys first (hover here and press A)', 'warn');
  const snap = snapshot(); const orig = sel.map(it => ({ it, f: it.k.f }));
  const r = canvas.getBoundingClientRect(), pivot = app.frame, px = r.left + fx(pivot);
  let startX = null, factor = 1;
  const apply = (cx) => {
    if (startX === null) startX = cx;
    const d0 = startX - px; factor = Math.abs(d0) < 4 ? 1 : Math.max(0.05, (cx - px) / d0);
    for (const o of orig) o.it.k.f = Math.round(pivot + (o.f - pivot) * factor);
    setHud(`Scale keys: ${factor.toFixed(2)}×  (around frame ${pivot})`); ops.setFrame(app.frame, { force: true }); draw();
  };
  startModal({
    name: 'ed-scale',
    move(ev) { apply(ev.cx ?? ev.x); },
    key(ev) { if (ev.key === 'Escape') { this.cancel(); return true; } if (ev.key === 'Enter') { this.confirm(); return true; } return false; },
    confirm() {
      setHud('');
      for (const o of app.objects) if (o.action) for (const fc of o.action.fcurves) {
        const byF = new Map(); for (const k of fc.keys) { const prev = byF.get(k.f); if (!prev || (k.sel && !prev.sel)) byF.set(k.f, k); }
        fc.keys = [...byF.values()].sort((a, b) => a.f - b.f);
      }
      commitSnapshot('Scale keys', snap); flag('keys-scaled'); app.counters.keyScale = factor; ops.setFrame(app.frame, { force: true }); emit('changed'); draw();
    },
    cancel() { setHud(''); restoreSnapshot(snap); emit('changed'); draw(); },
  });
  setHud('Move the mouse to stretch or squeeze the timing, click to confirm');
}

function deleteKeys() {
  if (!selected().length) return toast('Select keys to delete', 'warn');
  checkpoint('Delete keys', () => { for (const o of app.objects) if (o.action) { for (const fc of o.action.fcurves) fc.keys = fc.keys.filter(k => !k.sel); o.action.fcurves = o.action.fcurves.filter(fc => fc.keys.length); } });
  ops.setFrame(app.frame, { force: true }); flag('keys-deleted'); draw();
}
function duplicateKeys(e) {
  const sel = selected(); if (!sel.length) return;
  checkpoint('Duplicate keys', () => { for (const it of sel) { it.k.sel = false; it.fc.keys.push({ ...it.k, sel: true }); } sortAll(); });
  flag('keys-duplicated');
  grabKeys({ x: fx(sel[0].k.f), y: vy(sel[0].k.v) }, { clientX: canvas.getBoundingClientRect().left + fx(sel[0].k.f), clientY: canvas.getBoundingClientRect().top + vy(sel[0].k.v) });
  void e;
}
export function setInterp(ip) {
  const sel = selected(); if (!sel.length) return toast('Select keys first (click the ◆ or points)', 'warn');
  checkpoint('Interpolation', () => { for (const it of sel) it.k.ip = ip; });
  ops.setFrame(app.frame, { force: true }); flag('interp-' + ip.toLowerCase()); toast('Interpolation: ' + ip[0] + ip.slice(1).toLowerCase()); draw();
}
function setEase(mode) {
  const sel = selected(); if (!sel.length) return;
  checkpoint('Easing', () => { for (const it of sel) it.k.ease = mode; });
  ops.setFrame(app.frame, { force: true }); flag('ease-' + mode.toLowerCase()); draw();
}
function interpMenu(x, y) {
  showMenu({ x, y, title: 'Set Keyframe Interpolation', items: [
    { label: 'Constant', title: 'Hold, then jump (stepped, for blocking)', action: () => setInterp('CONSTANT') },
    { label: 'Linear', title: 'Straight line, steady speed', action: () => setInterp('LINEAR') },
    { label: 'Bezier', title: 'Smooth ease in and out (default)', action: () => setInterp('BEZIER') },
    { sep: true },
    ...EASING_TYPES.map(t => ({ label: t[0] + t.slice(1).toLowerCase(), action: () => setInterp(t) })),
  ] });
}
function easeMenu(x, y) {
  showMenu({ x, y, title: 'Set Keyframe Easing', items: [['AUTO', 'Automatic Easing'], ['IN', 'Ease In'], ['OUT', 'Ease Out'], ['IN_OUT', 'Ease In and Out']].map(([v, l]) => ({ label: l, action: () => setEase(v) })) });
}

/** Keys while the mouse is over the bottom editor. Returns true if handled. */
export function editorKey(e) {
  const k = e.key.toLowerCase(), r = canvas.getBoundingClientRect();
  const mx = r.left + W / 2, my = r.top + H / 2;
  if (app.editor === 'timeline') return false;
  if (k === 'a' && !e.ctrlKey) { const all = allKeys(); const any = all.some(it => it.k.sel); for (const it of all) it.k.sel = e.altKey ? false : !any; draw(); return true; }
  if (k === 's' && !e.ctrlKey && app.editor === 'dopesheet') { scaleKeys(); return true; }
  if (k === 'g' && !e.ctrlKey) { const s = selected()[0]; if (!s) { toast('Select keys first', 'warn'); return true; } grabKeys({ x: fx(s.k.f), y: vy(s.k.v) }, { clientX: r.left + fx(s.k.f), clientY: r.top + vy(s.k.v) }); return true; }
  if ((k === 'x' || e.key === 'Delete') && !e.ctrlKey) { deleteKeys(); return true; }
  if (k === 'd' && e.shiftKey) { duplicateKeys(e); return true; }
  if (k === 't' && !e.ctrlKey) { interpMenu(mx, my); return true; }
  if (k === 'e' && e.ctrlKey) { easeMenu(mx, my); return true; }
  if (e.key === 'Home') { fitView(); draw(); return true; }
  return false;
}
/** For tests: page position of a key in the current editor. */
export function keyPagePos(objName, prop, index, f) {
  const o = app.objects.find(x => x.name === objName); const fc = o?.action?.fcurves.find(c => c.prop === prop && c.index === index && c.bone === null);
  const k = fc?.keys.find(k => Math.abs(k.f - f) < 0.5); if (!k) return null;
  const r = canvas.getBoundingClientRect(); return { x: r.left + fx(k.f), y: r.top + (app.editor === 'graph' ? vy(k.v) : RULER + 30) };
}
export { draw as drawEditor, keyFrames, blip };
