// One modal operator at a time (transform, brush resize...). While one runs it gets the mouse and keys first.
let current = null;
export const modalActive = () => current;
export function startModal(m) {
  if (current) { const c = current; current = null; c.cancel?.(); }
  const confirm = m.confirm, cancel = m.cancel;
  m.confirm = function () { if (current === m) current = null; confirm?.call(m); };
  m.cancel = function () { if (current === m) current = null; cancel?.call(m); };
  current = m;
}
export function setHud(html) {
  const el = document.getElementById('hud'); if (!el) return;
  el.innerHTML = html; el.classList.toggle('show', !!html);
}
