import * as THREE from 'three';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
export const DEG = Math.PI / 180;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const round = (v, n = 3) => { const k = 10 ** n; return Math.round(v * k) / k; };

/** Blender's vec_roll_to_mat3: the bone's Y axis points along `dir`, and roll turns it around that axis. */
export function vecRollToMat3(dir, roll) {
  const n = dir.clone().normalize();
  const x = n.x, y = n.y, z = n.z;
  const SAFE = 6.1e-3, CRIT = 2.5e-4;
  let theta = 1 + y, thetaAlt = x * x + z * z;
  const b = new THREE.Matrix3();
  if (theta > SAFE || thetaAlt > CRIT) {
    if (theta <= SAFE) theta = thetaAlt * 0.5 + thetaAlt * thetaAlt * 0.125;
    // columns: X axis, Y axis (= n), Z axis
    b.set(
      1 - x * x / theta, x, -x * z / theta,
      -x, y, -z,
      -x * z / theta, z, 1 - z * z / theta,
    );
  } else {
    b.set(-1, 0, 0, 0, -1, 0, 0, 0, 1);
  }
  if (roll) {
    const r = new THREE.Matrix4().makeRotationAxis(n, roll);
    const r3 = new THREE.Matrix3().setFromMatrix4(r);
    b.premultiply(r3);
  }
  return b;
}

/** Rest matrix (armature space) of a bone from head, tail and roll. */
export function restMatrix(bone) {
  const h = v3(bone.head), t = v3(bone.tail);
  const dir = t.clone().sub(h);
  if (dir.lengthSq() < 1e-12) dir.set(0, 0, 1e-4);
  const m3 = vecRollToMat3(dir, bone.roll || 0);
  const m = new THREE.Matrix4().setFromMatrix3(m3);
  m.setPosition(h);
  return m;
}

/** The roll that makes a bone with head/tail match the X axis of matrix m (used when importing rigs). */
export function rollFromMatrix(dir, m) {
  const b0 = vecRollToMat3(dir, 0);
  const e = b0.elements; // column-major
  const x0 = V(e[0], e[1], e[2]);
  const x1 = V().setFromMatrixColumn(m, 0).normalize();
  const n = dir.clone().normalize();
  const ang = Math.atan2(x0.clone().cross(x1).dot(n), x0.dot(x1));
  return ang;
}

const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
/** Local transform matrix from location, XYZ Euler rotation (radians) and scale, like Blender's loc/rot/scale. */
export function composeLRS(loc, rot, scl, out = new THREE.Matrix4()) {
  _e.set(rot[0], rot[1], rot[2], 'XYZ'); _q.setFromEuler(_e);
  _p.set(loc[0], loc[1], loc[2]); _s.set(scl[0], scl[1], scl[2]);
  return out.compose(_p, _q, _s);
}
/** Split a matrix back into location, XYZ Euler and scale. `prevRot` keeps Euler angles continuous. */
export function decomposeLRS(m, prevRot) {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.decompose(p, q, s);
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  let rot = [e.x, e.y, e.z];
  if (prevRot) rot = compatibleEuler(rot, prevRot);
  return { loc: [p.x, p.y, p.z], rot, scl: [s.x, s.y, s.z] };
}
/** Choose the Euler angles closest to `prev` (so keys don't jump by 360°), like Blender's compatible_eul. */
export function compatibleEuler(rot, prev) {
  const out = rot.slice();
  for (let i = 0; i < 3; i++) {
    let d = out[i] - prev[i];
    while (d > Math.PI) { out[i] -= 2 * Math.PI; d -= 2 * Math.PI; }
    while (d < -Math.PI) { out[i] += 2 * Math.PI; d += 2 * Math.PI; }
  }
  // also try the flipped equivalent (x+pi, pi-y, z+pi)
  const alt = [out[0] + Math.PI, Math.PI - out[1], out[2] + Math.PI];
  for (let i = 0; i < 3; i++) { while (alt[i] - prev[i] > Math.PI) alt[i] -= 2 * Math.PI; while (alt[i] - prev[i] < -Math.PI) alt[i] += 2 * Math.PI; }
  const dist = (a) => Math.abs(a[0] - prev[0]) + Math.abs(a[1] - prev[1]) + Math.abs(a[2] - prev[2]);
  return dist(alt) < dist(out) - 1e-6 ? alt : out;
}

/** Distance from point p to segment ab, and the 0..1 position along it. */
export function segDist(p, a, b) {
  const ab = _tmpA.subVectors(b, a), ap = _tmpB.subVectors(p, a);
  const l2 = ab.lengthSq(); let t = l2 > 0 ? ap.dot(ab) / l2 : 0; t = clamp(t, 0, 1);
  const cx = a.x + ab.x * t - p.x, cy = a.y + ab.y * t - p.y, cz = a.z + ab.z * t - p.z;
  return [Math.sqrt(cx * cx + cy * cy + cz * cz), t];
}
const _tmpA = new THREE.Vector3(), _tmpB = new THREE.Vector3();

/** 2D distance from point to segment (screen picking). */
export function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = clamp(t, 0, 1);
  const x = ax + dx * t - px, y = ay + dy * t - py; return Math.sqrt(x * x + y * y);
}

export const fmt = (v, n = 3) => (Math.abs(v) < 1e-9 ? 0 : v).toFixed(n).replace(/\.?0+$/, m => m.startsWith('.') ? '' : m) || '0';
export const fmtLen = (v) => `${(+v).toFixed(3)} m`;
export const fmtDeg = (r) => `${(r / DEG).toFixed(1)}°`;
