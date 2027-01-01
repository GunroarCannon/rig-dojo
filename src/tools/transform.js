// G / R / S, the Blender way: press the key, move the mouse, X/Y/Z to lock an axis, type a number, click or Enter to confirm.
import * as THREE from 'three';
import { app, active, getObj, emit, flag, toast, snapshot, commitSnapshot, restoreSnapshot, blip } from '../core/app.js';
import { worldMatrix, setWorldMatrix } from '../core/objects.js';
import { evalPose, restMats, basisFrame, descendants, boneMap, enforceConnections, headOf } from '../core/armature.js';
import { decomposeLRS, V, v3, DEG, compatibleEuler } from '../core/mathx.js';
import { keyTransforms } from '../core/anim.js';
import { vp, toScreen, rayAt, viewDir, pixelSize } from '../render/viewport.js';
import { setHud, startModal } from './modal.js';

const AXIS_COL = [0xff3352, 0x8bdc00, 0x2890ff];
const AX = ['X', 'Y', 'Z'];

function collectTargets() {
  let a = active();
  if (app.mode === 'weight' && a?.type === 'mesh') a = a.armMod ? getObj(a.armMod) : null; // pose bones while painting
  if (app.mode === 'object') {
    const sel = app.objects.filter(o => app.selected.has(o.id));
    const ids = new Set(sel.map(o => o.id));
    // a child whose parent moves too already follows it
    const top = sel.filter(o => { let p = o.parent; while (p) { if (ids.has(p)) return false; p = getObj(p)?.parent; } return true; });
    return top.length ? { kind: 'object', items: top.map(o => ({ o, W0: worldMatrix(o), rot0: o.rot.slice(), scl0: o.scl.slice(), loc0: o.loc.slice() })) } : null;
  }
  if (!a || a.type !== 'armature') return null;
  if (app.mode === 'pose' || app.mode === 'weight') {
    const sel = a.bones.filter(b => b.sel && !b.hide);
    const names = new Set(sel.map(b => b.name));
    const top = sel.filter(b => { let p = b.parent; const m = boneMap(a); while (p) { if (names.has(p)) return false; p = m.get(p)?.parent; } return true; });
    if (!top.length) return null;
    const rest = restMats(a), pose = evalPose(a, { rest });
    return { kind: 'pose', arm: a, AW: worldMatrix(a), items: top.map(b => ({ b, P0: pose.get(b.name).clone(), F: basisFrame(a, b, pose, rest), basis0: JSON.parse(JSON.stringify(b.basis)) })) };
  }
  if (app.mode === 'edit') {
    const pts = [];
    for (const b of a.bones) {
      if (b.selHead && !(b.connected && b.parent && a.bones.find(x => x.name === b.parent)?.selTail)) pts.push({ b, end: 'head', p0: b.head.slice() });
      if (b.selTail) pts.push({ b, end: 'tail', p0: b.tail.slice() });
    }
    return pts.length ? { kind: 'edit', arm: a, AW: worldMatrix(a), items: pts } : null;
  }
  return null;
}

function centerOf(t) {
  const c = V(); let n = 0;
  for (const it of t.items) {
    if (t.kind === 'object') c.add(V().setFromMatrixPosition(it.W0));
    else if (t.kind === 'pose') c.add(headOf(it.P0).applyMatrix4(t.AW));
    else c.add(v3(it.p0).applyMatrix4(t.AW));
    n++;
  }
  return c.multiplyScalar(1 / Math.max(1, n));
}

export function startTransform(type, mouse, opts = {}) {
  const t = collectTargets();
  if (!t) { toast(app.mode === 'pose' ? 'Select a bone first (click it)' : app.mode === 'edit' ? 'Select a bone or joint first' : 'Select something first (click it)', 'warn'); blip('error'); return false; }
  if (type === 'G' && t.kind === 'pose' && t.items.every(it => it.b.connected)) {
    toast('Connected bones can only rotate. Press <kbd>R</kbd> instead, or move the parent.', 'warn'); blip('error'); return false;
  }
  const snap = snapshot();
  const center = centerOf(t);
  const cs = toScreen(center);
  const planeN = viewDir().negate();
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(planeN, center);
  const hitPlane = (x, y) => rayAt(x, y).intersectPlane(plane, V()) || center.clone();
  const start = { x: mouse.x, y: mouse.y, p: hitPlane(mouse.x, mouse.y) };
  let axis = -1, local = false, typed = '', precise = false, snapOn = false, excl = -1; // excl: Shift+axis locks to the plane without that axis
  let last = { x: mouse.x, y: mouse.y };
  const startAng = Math.atan2(-(mouse.y - cs.y), mouse.x - cs.x);
  let accAng = 0, prevAng = startAng;
  const startDist = Math.max(8, Math.hypot(mouse.x - cs.x, mouse.y - cs.y));
  let fineAnchor = null;

  function axisVec(i) {
    const v = V(0, 0, 0); v.setComponent(i, 1);
    if (local) {
      let m = null;
      if (t.kind === 'object') m = t.items[0].W0; else if (t.kind === 'pose') m = t.AW.clone().multiply(t.items[0].P0); else m = t.AW;
      v.applyMatrix3(new THREE.Matrix3().setFromMatrix4(m)).normalize();
    }
    return v;
  }

  function apply(mx, my) {
    const typedVal = typed !== '' && typed !== '-' && !isNaN(parseFloat(typed)) ? parseFloat(typed) : null;
    let hud = '';
    if (type === 'G') {
      let d;
      if (typedVal !== null) { d = excl >= 0 ? V(1, 1, 1).setComponent(excl, 0).multiplyScalar(typedVal) : axisVec(axis < 0 ? 0 : axis).multiplyScalar(typedVal); }
      else {
        let x = mx, y = my;
        if (precise && fineAnchor) { x = fineAnchor.x + (mx - fineAnchor.x) * 0.1; y = fineAnchor.y + (my - fineAnchor.y) * 0.1; }
        d = hitPlane(x, y).sub(start.p);
        if (axis >= 0) {
          // movement along the axis: take the mouse's screen motion along the axis' screen direction
          const a = axisVec(axis);
          const s0 = toScreen(center), s1 = toScreen(center.clone().add(a));
          const sd = V(s1.x - s0.x, s1.y - s0.y, 0); const sl = sd.length();
          if (sl > 1e-3) { sd.multiplyScalar(1 / sl); const mv = (x - start.x) * sd.x + (y - start.y) * sd.y; d = a.multiplyScalar(mv / sl); }
          else d = a.multiplyScalar(d.dot(a));
        }
        if (excl >= 0) d.setComponent(excl, 0);
        if (snapOn) { const step = precise ? 0.01 : 0.1; d.set(Math.round(d.x / step) * step, Math.round(d.y / step) * step, Math.round(d.z / step) * step); }
      }
      moveBy(t, d);
      hud = excl >= 0 ? `D: ${d.x.toFixed(3)} | ${d.y.toFixed(3)} | ${d.z.toFixed(3)}  (locked ${AX[excl]})` : axis >= 0 ? `D: ${d.getComponent(axis).toFixed(3)} m along ${local ? 'local' : 'global'} ${AX[axis]}` : `D: ${d.x.toFixed(3)} | ${d.y.toFixed(3)} | ${d.z.toFixed(3)}  (${d.length().toFixed(3)} m)`;
    } else if (type === 'R') {
      let ang;
      if (typedVal !== null) ang = typedVal * DEG;
      else {
        const a = Math.atan2(-(my - cs.y), mx - cs.x);
        let da = a - prevAng; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
        accAng += precise ? da * 0.1 : da; prevAng = a;
        ang = accAng;
        if (snapOn) ang = Math.round(ang / (5 * DEG)) * 5 * DEG;
      }
      let ax;
      if (axis >= 0) { ax = axisVec(axis); if (typedVal === null && ax.dot(viewDir()) > 0) { ang = -ang; } }
      else ax = viewDir().negate();
      rotateBy(t, ax, ang, center);
      hud = `Rot: ${(ang / DEG).toFixed(1)}°` + (axis >= 0 ? ` along ${local ? 'local' : 'global'} ${AX[axis]}` : '');
    } else {
      let f;
      if (typedVal !== null) f = typedVal;
      else {
        f = Math.hypot(mx - cs.x, my - cs.y) / startDist;
        if (precise) f = 1 + (f - 1) * 0.1;
        if (snapOn) f = Math.round(f * 10) / 10;
      }
      const fv = axis >= 0 ? [1, 1, 1].map((v, i) => i === axis ? f : 1) : [f, f, f].map((v, i) => i === excl ? 1 : v);
      scaleBy(t, fv, center);
      hud = `Scale: ${f.toFixed(3)}` + (axis >= 0 ? ` along ${AX[axis]}` : excl >= 0 ? ` (locked ${AX[excl]})` : '');
    }
    if (typed) hud += `   [typed: ${typed}]`;
    setHud(hud + '   ·   <small>X/Y/Z axis · type a number · click/Enter to confirm · right-click/Esc to cancel</small>');
    vp.axisLine = axis >= 0 ? { center, dir: axisVec(axis), color: AXIS_COL[axis] } : null;
    emit('transforming');
    vp.dirty = true;
  }

  apply(mouse.x, mouse.y);
  startModal({
    name: 'transform',
    move(e) { last = e; apply(e.x, e.y); },
    key(e) {
      const k = e.key;
      if (k === 'x' || k === 'y' || k === 'z' || k === 'X' || k === 'Y' || k === 'Z') {
        const i = 'xyz'.indexOf(k.toLowerCase());
        if (e.shiftKey) { excl = excl === i ? -1 : i; axis = type === 'R' && excl >= 0 ? excl : -1; local = false; precise = false; if (excl >= 0) flag(`plane-${type}-${AX[i]}`); apply(last.x, last.y); return true; }
        excl = -1;
        if (axis === i && !local) local = true; else if (axis === i && local) { axis = -1; local = false; } else { axis = i; local = false; }
        apply(last.x, last.y); return true;
      }
      if (/^[0-9.]$/.test(k)) { typed += k; apply(last.x, last.y); return true; }
      if (k === '-') { typed = typed.startsWith('-') ? typed.slice(1) : '-' + typed; apply(last.x, last.y); return true; }
      if (k === 'Backspace') { typed = typed.slice(0, -1); apply(last.x, last.y); return true; }
      if (k === 'Shift') { if (!precise) { precise = true; fineAnchor = { x: last.x, y: last.y }; } return true; }
      if (k === 'Control') { snapOn = true; apply(last.x, last.y); return true; }
      if (k === 'Enter' || k === ' ') { this.confirm(); return true; }
      if (k === 'Escape') { this.cancel(); return true; }
      if ((k === 'g' || k === 'r' || k === 's') && k.toUpperCase() !== type) { // switch tool mid-way, like Blender
        this.cancel(); startTransform(k.toUpperCase(), last); return true;
      }
      return false;
    },
    keyup(e) { if (e.key === 'Shift') { precise = false; } if (e.key === 'Control') { snapOn = false; apply(last.x, last.y); } },
    confirm() {
      finish();
      if (app.autoKey && (t.kind === 'object' || t.kind === 'pose')) {
        if (t.kind === 'object') for (const it of t.items) keyTransforms(it.o, null, app.frame);
        else keyTransforms(t.arm, t.items.map(it => it.b), app.frame);
        flag('autokeyed');
      }
      commitSnapshot({ G: 'Move', R: 'Rotate', S: 'Resize' }[type], snap);
      flag('transform'); flag(`${t.kind}-${type}`);
      if (axis >= 0) flag(`axis-${type}-${AX[axis]}`);
      if (typed) flag('typed-number');
      if (t.kind === 'edit' && opts.afterExtrude) flag('extruded');
      emit('changed'); blip('tick');
    },
    cancel() {
      restoreSnapshot(snap); finish();
      if (opts.onCancel) opts.onCancel();
      emit('changed');
    },
  });
  function finish() { setHud(''); vp.axisLine = null; vp.dirty = true; }
  return true;
}

function moveBy(t, dWorld) {
  if (t.kind === 'object') {
    for (const it of t.items) { const W = it.W0.clone(); W.elements[12] += dWorld.x; W.elements[13] += dWorld.y; W.elements[14] += dWorld.z; it.o.rot = it.rot0.slice(); setWorldMatrix(it.o, W); it.o.rot = compatibleEuler(it.o.rot, it.rot0); }
  } else if (t.kind === 'pose') {
    const dA = dWorld.clone().applyMatrix3(new THREE.Matrix3().setFromMatrix4(t.AW.clone().invert()));
    for (const it of t.items) {
      if (it.b.connected) continue;
      const F3 = new THREE.Matrix3().setFromMatrix4(it.F).invert();
      const dl = dA.clone().applyMatrix3(F3);
      it.b.basis.loc = [it.basis0.loc[0] + dl.x, it.basis0.loc[1] + dl.y, it.basis0.loc[2] + dl.z];
    }
  } else {
    const dA = dWorld.clone().applyMatrix3(new THREE.Matrix3().setFromMatrix4(t.AW.clone().invert()));
    for (const it of t.items) it.b[it.end] = [it.p0[0] + dA.x, it.p0[1] + dA.y, it.p0[2] + dA.z];
    enforceConnections(t.arm);
  }
}

function rotateBy(t, axisWorld, ang, center) {
  if (t.kind === 'object') {
    const R = new THREE.Matrix4().makeRotationAxis(axisWorld.clone().normalize(), ang);
    const M = new THREE.Matrix4().makeTranslation(center.x, center.y, center.z).multiply(R).multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
    for (const it of t.items) { it.o.rot = it.rot0.slice(); setWorldMatrix(it.o, M.clone().multiply(it.W0)); }
  } else if (t.kind === 'pose') {
    const aA = axisWorld.clone().applyMatrix3(new THREE.Matrix3().setFromMatrix4(t.AW.clone().invert())).normalize();
    const R = new THREE.Matrix4().makeRotationAxis(aA, ang);
    for (const it of t.items) {
      const h = headOf(it.P0);
      const P = new THREE.Matrix4().makeTranslation(h.x, h.y, h.z).multiply(R).multiply(new THREE.Matrix4().makeTranslation(-h.x, -h.y, -h.z)).multiply(it.P0);
      const basis = it.F.clone().invert().multiply(P);
      const d = decomposeLRS(basis, it.basis0.rot);
      it.b.basis.rot = d.rot;
    }
  } else {
    const inv = t.AW.clone().invert();
    const cA = center.clone().applyMatrix4(inv);
    const aA = axisWorld.clone().applyMatrix3(new THREE.Matrix3().setFromMatrix4(inv)).normalize();
    const q = new THREE.Quaternion().setFromAxisAngle(aA, ang);
    for (const it of t.items) { const p = v3(it.p0).sub(cA).applyQuaternion(q).add(cA); it.b[it.end] = p.toArray(); }
    enforceConnections(t.arm);
  }
}

function scaleBy(t, f, center) {
  if (t.kind === 'object') {
    for (const it of t.items) {
      const p = V().setFromMatrixPosition(it.W0).sub(center);
      p.set(p.x * f[0], p.y * f[1], p.z * f[2]).add(center);
      const W = it.W0.clone(); W.setPosition(p);
      it.o.rot = it.rot0.slice(); setWorldMatrix(it.o, W);
      it.o.scl = it.scl0.map((s, i) => s * f[i]); it.o.rot = it.rot0.slice();
      // keep the local position consistent with the new world position
      const W2 = worldMatrix(it.o); W2.setPosition(p); setWorldMatrix(it.o, W2);
    }
  } else if (t.kind === 'pose') {
    for (const it of t.items) it.b.basis.scl = it.basis0.scl.map((s, i) => s * f[i]);
  } else {
    const inv = t.AW.clone().invert();
    const cA = center.clone().applyMatrix4(inv);
    for (const it of t.items) { const p = v3(it.p0).sub(cA); it.b[it.end] = [cA.x + p.x * f[0], cA.y + p.y * f[1], cA.z + p.z * f[2]]; }
    enforceConnections(t.arm);
  }
}

export { pixelSize };
