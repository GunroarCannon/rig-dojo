import * as THREE from 'three';
import { app, getObj, uniqueName } from './app.js';
import { restMatrix, composeLRS, V, v3 } from './mathx.js';
import { makeBone, worldMatrix } from './objects.js';

export const boneMap = (arm) => new Map(arm.bones.map(b => [b.name, b]));
export const boneLen = (b) => Math.hypot(b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]);

/** Bones ordered so every parent comes before its children. */
export function topo(arm) {
  const map = boneMap(arm), out = [], seen = new Set();
  const visit = (b, d = 0) => {
    if (seen.has(b.name) || d > 200) return;
    if (b.parent && map.has(b.parent)) visit(map.get(b.parent), d + 1);
    seen.add(b.name); out.push(b);
  };
  for (const b of arm.bones) visit(b);
  return out;
}
export const children = (arm, name) => arm.bones.filter(b => b.parent === name);
export function descendants(arm, name) {
  const out = [], stack = [name];
  while (stack.length) { const n = stack.pop(); for (const c of children(arm, n)) { out.push(c); stack.push(c.name); } }
  return out;
}

export function restMats(arm) {
  const m = new Map();
  for (const b of arm.bones) m.set(b.name, restMatrix(b));
  return m;
}

const _basis = new THREE.Matrix4();
/** Rest of bone relative to its parent's rest: parentRest⁻¹ · rest. */
function restRel(rest, b) {
  const r = rest.get(b.name);
  if (!b.parent || !rest.has(b.parent)) return r.clone();
  return rest.get(b.parent).clone().invert().multiply(r);
}

/**
 * Pose matrices in armature space, like Blender's pose_mat:
 * pose = parentPose · (parentRest⁻¹ · rest) · basis(loc, rot, scale), then constraints (IK) on top.
 */
export function evalPose(arm, { constraints = true, rest = restMats(arm) } = {}) {
  const out = new Map();
  if (arm.restPosition) { for (const b of arm.bones) out.set(b.name, rest.get(b.name).clone()); return out; }
  const order = topo(arm);
  for (const b of order) {
    const loc = b.connected ? [0, 0, 0] : b.basis.loc;
    composeLRS(loc, b.basis.rot, b.basis.scl, _basis);
    const rel = restRel(rest, b);
    const P = (b.parent && out.has(b.parent)) ? out.get(b.parent).clone().multiply(rel) : rel;
    out.set(b.name, P.multiply(_basis));
  }
  if (constraints) solveConstraints(arm, out, rest, order);
  return out;
}

export const headOf = (m) => V().setFromMatrixPosition(m);
export const tailOf = (m, b) => V(0, boneLen(b), 0).applyMatrix4(m);

/** Chain of bones for an IK constraint on `b`: b itself, then parents, `count` long (0 = to the root). */
export function ikChain(arm, b, count) {
  const map = boneMap(arm), chain = [];
  let cur = b;
  while (cur && (count === 0 || chain.length < count) && chain.length < 64) { chain.push(cur); cur = cur.parent ? map.get(cur.parent) : null; }
  return chain;
}

function solveConstraints(arm, out, rest, order) {
  const armInv = worldMatrix(arm).invert();
  let changed = new Set();
  for (const b of order) {
    for (const c of b.constraints) {
      if (c.type !== 'IK' || c.enabled === false) continue;
      const tObj = c.target && getObj(c.target); if (!tObj) continue;
      const target = V().setFromMatrixPosition(worldMatrix(tObj)).applyMatrix4(armInv);
      const chain = ikChain(arm, b, c.chain ?? 2);
      const before = chain.map(cb => out.get(cb.name).clone());
      // CCD: turn each bone, tip first, so the tip's tail swings toward the target
      const tipLen = boneLen(b);
      const T = new THREE.Matrix4(), R = new THREE.Matrix4(), Ti = new THREE.Matrix4(), q = new THREE.Quaternion();
      for (let it = 0; it < 24; it++) {
        for (let j = 0; j < chain.length; j++) {
          const head = headOf(out.get(chain[j].name));
          const eff = V(0, tipLen, 0).applyMatrix4(out.get(b.name));
          const v1 = eff.sub(head), v2 = target.clone().sub(head);
          if (v1.lengthSq() < 1e-12 || v2.lengthSq() < 1e-12) continue;
          q.setFromUnitVectors(v1.normalize(), v2.normalize());
          T.makeTranslation(head.x, head.y, head.z); Ti.makeTranslation(-head.x, -head.y, -head.z); R.makeRotationFromQuaternion(q);
          const M = T.clone().multiply(R).multiply(Ti);
          for (let k = 0; k <= j; k++) out.set(chain[k].name, M.clone().multiply(out.get(chain[k].name)));
        }
        if (V(0, tipLen, 0).applyMatrix4(out.get(b.name)).distanceTo(target) < 1e-4) break;
      }
      // pole target: swing the whole chain around the root→target line so the middle joint points at the pole
      const pObj = c.pole && getObj(c.pole);
      if (pObj && chain.length >= 2) {
        const root = headOf(out.get(chain.at(-1).name));
        const pole = V().setFromMatrixPosition(worldMatrix(pObj)).applyMatrix4(armInv);
        const eff = V(0, tipLen, 0).applyMatrix4(out.get(b.name));
        const axis = eff.clone().sub(root); if (axis.lengthSq() > 1e-10) {
          axis.normalize();
          const joint = headOf(out.get(chain[0].name)).sub(root);
          const pv = pole.clone().sub(root);
          const a = joint.sub(axis.clone().multiplyScalar(joint.dot(axis)));
          const p = pv.sub(axis.clone().multiplyScalar(pv.dot(axis)));
          if (a.lengthSq() > 1e-10 && p.lengthSq() > 1e-10) {
            let ang = Math.atan2(a.clone().cross(p).dot(axis), a.dot(p)) + (c.poleAngle || 0);
            const M = new THREE.Matrix4().makeTranslation(root.x, root.y, root.z)
              .multiply(new THREE.Matrix4().makeRotationAxis(axis, ang))
              .multiply(new THREE.Matrix4().makeTranslation(-root.x, -root.y, -root.z));
            for (const cb of chain) out.set(cb.name, M.clone().multiply(out.get(cb.name)));
          }
        }
      }
      // influence: blend between the FK pose and the IK result
      const inf = c.influence ?? 1;
      if (inf < 1) chain.forEach((cb, i) => out.set(cb.name, blendMat(before[i], out.get(cb.name), inf)));
      for (const cb of chain) changed.add(cb.name);
      // children outside the chain follow their (moved) parents
      for (const d of order) {
        if (chain.includes(d)) continue;
        if (d.parent && changed.has(d.parent)) {
          const loc = d.connected ? [0, 0, 0] : d.basis.loc;
          composeLRS(loc, d.basis.rot, d.basis.scl, _basis);
          out.set(d.name, out.get(d.parent).clone().multiply(restRel(rest, d)).multiply(_basis));
          changed.add(d.name);
        }
      }
    }
  }
}
function blendMat(a, b, t) {
  const pa = V(), qa = new THREE.Quaternion(), sa = V(), pb = V(), qb = new THREE.Quaternion(), sb = V();
  a.decompose(pa, qa, sa); b.decompose(pb, qb, sb);
  return new THREE.Matrix4().compose(pa.lerp(pb, t), qa.slerp(qb, t), sa.lerp(sb, t));
}

/** Pose-space matrix of a bone's parent frame (what its basis is relative to), before its own basis. */
export function basisFrame(arm, b, pose, rest = restMats(arm)) {
  const rel = restRel(rest, b);
  return (b.parent && pose.has(b.parent)) ? pose.get(b.parent).clone().multiply(rel) : rel;
}

// ---------------------------------------------------------------- edit-mode operations
export function uniqueBoneName(arm, base) { return uniqueName(base, arm.bones.map(b => b.name)); }

export function selectedBones(arm) { return arm.bones.filter(b => b.sel || b.selHead || b.selTail); }
export function activeBone(arm) { return arm.bones.find(b => b.name === arm.activeBone) || null; }

export function deselectBones(arm) { for (const b of arm.bones) { b.sel = b.selHead = b.selTail = false; } }

/** Select a whole bone in edit mode (both joints; connected joints are shared). */
export function selectBoneFull(arm, b, on = true) {
  b.sel = on; b.selHead = on; b.selTail = on; syncJoints(arm);
}
/** A connected child's head is the same joint as its parent's tail: keep their selection in step. */
export function syncJoints(arm) {
  const map = boneMap(arm);
  for (const b of arm.bones) {
    if (b.connected && b.parent && map.has(b.parent)) {
      const p = map.get(b.parent);
      if (b.selHead || p.selTail) { b.selHead = true; p.selTail = true; }
    }
  }
}

export function extrude(arm) {
  const sel = arm.bones.filter(b => b.selTail);
  const made = [];
  for (const b of sel) {
    const nb = makeBone(uniqueBoneName(arm, b.name.replace(/\.\d{3}$/, '')), b.tail, b.tail, b.name, true);
    nb.selTail = true; nb.sel = true;
    made.push(nb);
  }
  deselectBones(arm);
  for (const nb of made) { nb.selTail = true; nb.sel = false; arm.bones.push(nb); }
  if (made.length) arm.activeBone = made.at(-1).name;
  return made;
}

export function addBone(arm, name = 'Bone') {
  const inv = worldMatrix(arm).invert();
  const head = V(0, 0, 0).applyMatrix4(inv);
  const tail = V(0, 0, 1).applyMatrix4(worldMatrix(arm).invert());
  const b = makeBone(uniqueBoneName(arm, name), head.toArray(), tail.toArray());
  deselectBones(arm); selectBoneFull(arm, b); arm.bones.push(b); arm.activeBone = b.name;
  return b;
}

export function deleteBones(arm, names) {
  const set = new Set(names);
  for (const b of arm.bones) {
    if (!set.has(b.name) && b.parent && set.has(b.parent)) {
      let p = arm.bones.find(x => x.name === b.parent);
      while (p && set.has(p.name)) p = arm.bones.find(x => x.name === p.parent);
      b.parent = p ? p.name : null; b.connected = false;
    }
  }
  arm.bones = arm.bones.filter(b => !set.has(b.name));
  if (set.has(arm.activeBone)) arm.activeBone = arm.bones[0]?.name ?? null;
}

export function renameBone(arm, oldName, newName) {
  newName = newName.trim(); if (!newName || newName === oldName) return oldName;
  newName = uniqueBoneName(arm, newName);
  const b = arm.bones.find(x => x.name === oldName); if (!b) return oldName;
  b.name = newName;
  for (const c of arm.bones) if (c.parent === oldName) c.parent = newName;
  if (arm.activeBone === oldName) arm.activeBone = newName;
  if (arm.paths[oldName]) { arm.paths[newName] = arm.paths[oldName]; delete arm.paths[oldName]; }
  if (arm.action) for (const fc of arm.action.fcurves) if (fc.bone === oldName) fc.bone = newName;
  // vertex groups follow the bone name, as in Blender
  for (const o of app.objects) {
    if (o.type !== 'mesh' || o.armMod !== arm.id) continue;
    const m = app.meshes.get(o.mesh);
    if (m.groups.has(oldName)) {
      m.groups.set(newName, m.groups.get(oldName)); m.groups.delete(oldName);
      m.groupOrder = m.groupOrder.map(n => n === oldName ? newName : n);
      if (o.activeGroup === oldName) o.activeGroup = newName;
      m.dirtySkin = true; m.dirtyColors = true;
    }
  }
  return newName;
}

/** Ctrl+P in Edit Mode: parent the selected bones to the active one. */
export function parentBones(arm, connected) {
  const act = activeBone(arm); if (!act) return 0;
  const bad = new Set([act.name, ...descendants(arm, act.name).map(b => b.name)]);
  let n = 0;
  for (const b of selectedBones(arm)) {
    if (b === act) continue;
    if (bad.has(b.name)) continue; // would make a loop
    b.parent = act.name; b.connected = !!connected;
    if (connected) b.head = act.tail.slice();
    n++;
  }
  return n;
}

/** After moving joints in Edit Mode, connected heads follow their parent's tail. */
export function enforceConnections(arm) {
  const map = boneMap(arm);
  for (const b of topo(arm)) {
    if (b.connected && b.parent && map.has(b.parent)) {
      const p = map.get(b.parent);
      if (b.selHead && !p.selTail) p.tail = b.head.slice(); else b.head = p.tail.slice();
    }
  }
}

export function clearPose(arm, bones, what = 'all') {
  for (const b of bones) {
    if (what === 'all' || what === 'loc') b.basis.loc = [0, 0, 0];
    if (what === 'all' || what === 'rot') b.basis.rot = [0, 0, 0];
    if (what === 'all' || what === 'scl') b.basis.scl = [1, 1, 1];
  }
}

/** Mirror helper for names: Arm.L <-> Arm.R, Left <-> Right. */
export function flipName(n) {
  const rules = [[/\.L$/, '.R'], [/\.R$/, '.L'], [/_L$/, '_R'], [/_R$/, '_L'], [/\.l$/, '.r'], [/\.r$/, '.l'], [/^Left/, 'Right'], [/^Right/, 'Left'], [/left/, 'right'], [/right/, 'left']];
  for (const [re, rep] of rules) if (re.test(n)) return n.replace(re, rep);
  return null;
}

/** Armature > Symmetrize: copy bones ending in .L to .R (mirror across X), or the other way. */
export function symmetrize(arm) {
  const sel = selectedBones(arm).filter(b => flipName(b.name)); const made = [], pairs = [];
  for (const b of sel) {
    const fn = flipName(b.name);
    let m = arm.bones.find(x => x.name === fn);
    if (!m) { m = makeBone(fn, [0, 0, 0], [0, 0, 1]); arm.bones.push(m); made.push(m); }
    m.head = [-b.head[0], b.head[1], b.head[2]]; m.tail = [-b.tail[0], b.tail[1], b.tail[2]]; m.roll = -b.roll;
    m.connected = b.connected; m.deform = b.deform; m.envelope = b.envelope;
    pairs.push([b, m]);
  }
  // parents last, once every mirrored bone exists
  for (const [b, m] of pairs) {
    const pf = b.parent && flipName(b.parent);
    m.parent = pf && arm.bones.some(x => x.name === pf) ? pf : b.parent;
  }
  return made;
}

export function boneWorldPoints(arm, pose) {
  const W = worldMatrix(arm);
  const res = new Map();
  for (const b of arm.bones) {
    const m = pose ? pose.get(b.name) : restMatrix(b);
    const h = headOf(m).applyMatrix4(W), t = tailOf(m, b).applyMatrix4(W);
    res.set(b.name, { h, t });
  }
  return res;
}

export { v3 };
