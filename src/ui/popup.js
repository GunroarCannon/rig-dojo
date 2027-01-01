// Menus, pie menus, little prompts and the big overlay windows.
const layer = () => document.getElementById('popup-layer');
let openMenu = null;
export const menuOpen = () => !!openMenu;

export function closeMenu() { if (openMenu) { const m = openMenu; openMenu = null; m.close(); } }

export function showMenu({ x, y, title, items, anchor }) {
  closeMenu();
  const el = document.createElement('div'); el.className = 'popup';
  if (title) { const h = document.createElement('div'); h.className = 'ph'; h.textContent = title; el.appendChild(h); }
  const rows = [];
  for (const it of items) {
    if (!it) continue;
    if (it.sep) { const s = document.createElement('div'); s.className = 'psep'; el.appendChild(s); continue; }
    const r = document.createElement('div'); r.className = 'pi' + (it.disabled ? ' disabled' : '');
    r.innerHTML = `<span class="ico">${it.icon || ''}</span><span>${it.label}</span>${it.sc ? `<span class="sc">${it.sc}</span>` : ''}`;
    if (it.title) r.title = it.title;
    r.dataset.id = it.id || it.label;
    r.addEventListener('pointerup', (e) => { e.stopPropagation(); if (it.disabled) return; closeMenu(); it.action?.(); });
    r.addEventListener('pointerdown', (e) => e.stopPropagation());
    r.addEventListener('pointerenter', () => { rows.forEach(q => q.classList.remove('hl')); r.classList.add('hl'); });
    el.appendChild(r); rows.push(r);
  }
  layer().appendChild(el);
  const W = window.innerWidth, H = window.innerHeight, rc = el.getBoundingClientRect();
  let px = x, py = y;
  if (anchor) { const a = anchor.getBoundingClientRect(); px = a.left; py = a.bottom + 2; }
  else { px = x - 20; py = y - 14; }
  el.style.left = Math.max(4, Math.min(W - rc.width - 4, px)) + 'px';
  el.style.top = Math.max(4, Math.min(H - rc.height - 4, py)) + 'px';
  let hl = -1;
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      const live = rows.filter(r => !r.classList.contains('disabled')); if (!live.length) return;
      hl = (hl + (e.key === 'ArrowDown' ? 1 : -1) + live.length) % live.length;
      rows.forEach(r => r.classList.remove('hl')); live[hl].classList.add('hl');
    } else if (e.key === 'Enter') {
      const r = rows.find(q => q.classList.contains('hl')); if (r) { e.preventDefault(); e.stopPropagation(); r.dispatchEvent(new PointerEvent('pointerup')); }
    }
  };
  const onDown = (e) => { if (!el.contains(e.target)) closeMenu(); };
  setTimeout(() => { window.addEventListener('pointerdown', onDown, true); }, 0);
  window.addEventListener('keydown', onKey, true);
  openMenu = { el, close() { el.remove(); window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey, true); } };
  return closeMenu;
}

/** Pie menu (Blender's Z and ~ menus): items placed around the mouse. Click one, or release toward it. */
export function showPie(x, y, title, items) {
  closeMenu();
  const el = document.createElement('div'); el.className = 'pie';
  el.style.left = x + 'px'; el.style.top = y + 'px';
  const c = document.createElement('div'); c.className = 'pie-c'; el.appendChild(c);
  const pos = [[-1, 0], [1, 0], [0, 1], [0, -1], [-0.72, -0.72], [0.72, -0.72], [-0.72, 0.72], [0.72, 0.72]];
  items.forEach((it, i) => {
    const [dx, dy] = pos[i % 8]; const r = document.createElement('div'); r.className = 'pi';
    r.style.left = dx * 115 + 'px'; r.style.top = dy * 70 + 'px'; r.innerHTML = it.label;
    r.addEventListener('pointerup', (e) => { e.stopPropagation(); closeMenu(); it.action?.(); });
    r.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.appendChild(r);
  });
  if (title) { const t = document.createElement('div'); t.className = 'pi'; t.style.cssText = 'left:0;top:-120px;background:transparent;border:0;box-shadow:none;color:#aaa;pointer-events:none'; t.textContent = title; el.appendChild(t); }
  layer().appendChild(el);
  const onDown = (e) => { if (!el.contains(e.target)) closeMenu(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); } };
  setTimeout(() => window.addEventListener('pointerdown', onDown, true), 0);
  window.addEventListener('keydown', onKey, true);
  openMenu = { el, close() { el.remove(); window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey, true); } };
}

export function prompt(title, value, x = window.innerWidth / 2, y = window.innerHeight / 3) {
  return new Promise((resolve) => {
    closeMenu();
    const el = document.createElement('div'); el.className = 'popup'; el.style.padding = '8px';
    el.innerHTML = `<div class="ph">${title}</div><input class="txt" style="min-width:220px" />`;
    const inp = el.querySelector('input'); inp.value = value;
    layer().appendChild(el);
    el.style.left = Math.max(4, x - 120) + 'px'; el.style.top = Math.max(4, y - 20) + 'px';
    const done = (v) => { el.remove(); window.removeEventListener('pointerdown', onDown, true); openMenu = null; resolve(v); };
    const onDown = (e) => { if (!el.contains(e.target)) done(null); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(inp.value); if (e.key === 'Escape') done(null); });
    setTimeout(() => { window.addEventListener('pointerdown', onDown, true); inp.focus(); inp.select(); }, 0);
    openMenu = { el, close() { done(null); } };
  });
}

// big windows (Lessons, Tips)
let openModal = null;
export const modalWindowOpen = () => !!openModal;
export function showWindow(title, body, { onClose, wide } = {}) {
  closeWindow();
  const back = document.createElement('div'); back.className = 'modal-back';
  const m = document.createElement('div'); m.className = 'modal'; if (wide) m.style.width = 'min(1040px,96vw)';
  m.innerHTML = `<div class="modal-head"><h2></h2><button class="btn x">Close <kbd>Esc</kbd></button></div><div class="modal-body"></div>`;
  m.querySelector('h2').innerHTML = title;
  m.querySelector('.modal-body').appendChild(body);
  back.appendChild(m);
  document.getElementById('modal-layer').appendChild(back);
  const close = () => closeWindow();
  m.querySelector('.x').onclick = close;
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  openModal = { back, onKey, onClose };
  return m;
}
export function closeWindow() {
  if (!openModal) return;
  const o = openModal; openModal = null;
  o.back.remove(); window.removeEventListener('keydown', o.onKey, true); o.onClose?.();
}
