// Blender-style number fields: drag left/right to change, click to type, right-click for keyframe options.
import { showMenu } from './popup.js';

export let draggingField = false;

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v; else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  return el;
}

/**
 * opts: { label, get(), set(v, final), step (per px), unit: 'm'|'deg'|'', min, max, digits, keyState(): null|'keyed'|'on', onKey(), onRmb }
 */
export function numField(opts) {
  const el = h('div', { class: 'field' });
  const lab = h('span', { class: 'fl' }, opts.label || '');
  const val = h('span', { class: 'fv' });
  const fill = opts.slider ? h('div', { class: 'fill' }) : null;
  if (fill) el.appendChild(fill);
  el.append(lab, val);
  const unit = opts.unit || '';
  const toShow = (v) => unit === 'deg' ? v * 180 / Math.PI : v;
  const fromShow = (v) => unit === 'deg' ? v * Math.PI / 180 : v;
  const digits = opts.digits ?? (unit === 'deg' ? 1 : 3);
  const refresh = () => {
    const v = opts.get();
    val.textContent = (typeof v === 'number' ? toShow(v).toFixed(digits) : v) + (unit === 'm' ? ' m' : unit === 'deg' ? '°' : unit === '%' ? '%' : '');
    if (fill) fill.style.width = Math.max(0, Math.min(1, (v - (opts.min ?? 0)) / ((opts.max ?? 1) - (opts.min ?? 0)))) * 100 + '%';
    const ks = opts.keyState?.();
    el.classList.toggle('keyed', ks === 'keyed'); el.classList.toggle('keyed-on', ks === 'on');
  };
  refresh();
  el.refresh = refresh;
  let down = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.button === 2) return;
    e.preventDefault(); el.setPointerCapture(e.pointerId);
    down = { x: e.clientX, v: opts.get(), moved: false };
  });
  el.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dx = e.clientX - down.x;
    if (Math.abs(dx) > 3) down.moved = true;
    if (!down.moved) return;
    draggingField = true;
    const step = (opts.step ?? (unit === 'deg' ? 0.5 * Math.PI / 180 : 0.01)) * (e.shiftKey ? 0.1 : 1);
    let v = down.v + dx * step;
    if (e.ctrlKey) v = unit === 'deg' ? Math.round(v / (5 * Math.PI / 180)) * 5 * Math.PI / 180 : Math.round(v * 10) / 10;
    if (opts.min != null) v = Math.max(opts.min, v); if (opts.max != null) v = Math.min(opts.max, v);
    opts.set(v, false); refresh();
  });
  el.addEventListener('pointerup', (e) => {
    if (!down) return;
    const d = down; down = null; draggingField = false;
    if (d.moved) { opts.set(opts.get(), true); refresh(); return; }
    // click: type a value
    const inp = h('input', {}); inp.value = toShow(opts.get()).toFixed(digits);
    el.appendChild(inp); inp.focus(); inp.select();
    const done = (ok) => {
      if (ok) {
        let v = parseFloat(evalMath(inp.value));
        if (!isNaN(v)) { v = fromShow(v); if (opts.min != null) v = Math.max(opts.min, v); if (opts.max != null) v = Math.min(opts.max, v); opts.set(v, true); }
      }
      inp.remove(); refresh();
    };
    inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true));
    void e;
  });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!opts.onKey) return;
    showMenu({ x: e.clientX, y: e.clientY, title: opts.label, items: [
      { label: 'Insert Keyframe', sc: 'I', action: opts.onKey },
      ...(opts.onClearKey ? [{ label: 'Delete Keyframe', sc: 'Alt I', action: opts.onClearKey }] : []),
      { label: 'Reset to Default', sc: 'Backspace', action: () => { opts.set(opts.default ?? 0, true); refresh(); } },
    ] });
  });
  // hover + I inserts a key, like Blender
  el.addEventListener('pointerenter', () => { hoverField = opts; });
  el.addEventListener('pointerleave', () => { if (hoverField === opts) hoverField = null; });
  return el;
}
export let hoverField = null;

/** Tiny calculator for typed values ("1.5*2", "90/4") like Blender's fields. */
function evalMath(s) {
  if (!/^[0-9+\-*/().\s]+$/.test(s)) return s;
  try { return String(Function('"use strict";return (' + s + ')')()); } catch { return s; }
}

export function row(label, ...kids) { return h('div', { class: 'row' }, h('label', {}, label), h('div', { class: 'grow' }, ...kids)); }
export function vec(fields) { return h('div', { class: 'vec' }, ...fields); }
export function check(label, get, set) {
  const inp = h('input', { type: 'checkbox' }); inp.checked = !!get();
  inp.addEventListener('change', () => set(inp.checked));
  return h('label', { class: 'chk' }, inp, label);
}
export function panel(title, open, ...kids) {
  const d = h('details', { class: 'panel' }, h('summary', {}, title), h('div', { class: 'pc' }, ...kids));
  if (open) d.open = true;
  return d;
}
export function select(options, value, onChange) {
  const s = h('select', { class: 'txt' });
  for (const [v, label] of options) { const o = h('option', { value: v }, label); if (v === value) o.selected = true; s.appendChild(o); }
  s.addEventListener('change', () => onChange(s.value));
  s.addEventListener('keydown', (e) => e.stopPropagation());
  return s;
}
