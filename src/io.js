// Save/open projects (.json) and export to glTF (.glb) for real Blender.
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { app, emit, flag, toast, clearUndo, getObj } from './core/app.js';
import { worldMatrix } from './core/objects.js';
import { restMats, evalPose, topo } from './core/armature.js';
import { applyAnimation } from './core/anim.js';
import { deriveSkin, deformOrder } from './core/weights.js';
import { resetScene } from './scene.js';
import * as assets from './assets.js';

const b64 = (arr) => { const u = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s, T) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new T(u.buffer); };

function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export function saveProject() {
  const meshes = {};
  for (const o of app.objects) {
    if (o.type !== 'mesh') continue;
    const m = app.meshes.get(o.mesh), g = m.geom;
    const groups = {}; for (const [k, v] of m.groups) groups[k] = b64(v);
    meshes[o.mesh] = {
      pos: b64(g.attributes.position.array), index: g.index ? b64(Uint32Array.from(g.index.array)) : null,
      uv: g.attributes.uv ? b64(Float32Array.from(g.attributes.uv.array)) : null,
      groups, groupOrder: m.groupOrder, color: m.color, kind: o.kind, character: o.character || null,
    };
  }
  const data = { app: 'rig-dojo', version: 1, objects: app.objects, meshes, frame: app.frame, frameStart: app.frameStart, frameEnd: app.frameEnd, fps: app.fps, activeId: app.activeId, selected: [...app.selected], id: app._id };
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), 'rig-dojo-project.json');
  flag('saved'); toast('Project saved to your downloads');
}

export function openProject() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    try { await loadProject(JSON.parse(await f.text())); toast('Project opened', 'good'); } catch (e) { console.error(e); toast('Could not open that file: ' + e.message, 'warn'); }
  };
  inp.click();
}

export async function loadProject(d) {
  if (d.app !== 'rig-dojo') throw new Error('not a Rig Dojo project');
  resetScene();
  for (const [key, m] of Object.entries(d.meshes)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(unb64(m.pos, Float32Array), 3));
    if (m.index) g.setIndex(new THREE.BufferAttribute(unb64(m.index, Uint32Array), 1));
    if (m.uv) g.setAttribute('uv', new THREE.BufferAttribute(unb64(m.uv, Float32Array), 2));
    g.computeVertexNormals();
    const groups = new Map(); for (const [k, v] of Object.entries(m.groups)) groups.set(k, unb64(v, Float32Array));
    let map = null;
    if (m.kind === 'noodle') map = assets.noodleTexture(); else if (m.kind === 'ball') map = assets.ballTexture(); else if (m.kind === 'buddy') map = assets.buddyTexture();
    else if (m.character) { try { const gl = await assets.loadGLB(assets.CHARACTERS[m.character].file); gl.scene.traverse(x => { if (x.isSkinnedMesh && !map) map = x.material.map; }); } catch { /* no texture */ } }
    app.meshes.set(key, { geom: g, groups, groupOrder: m.groupOrder, map, color: m.color, sculpted: 0, dirtySkin: true });
  }
  app.objects = d.objects; app.frame = d.frame; app.frameStart = d.frameStart; app.frameEnd = d.frameEnd; app.fps = d.fps || 24;
  app.activeId = d.activeId; app.selected = new Set(d.selected); app._id = Math.max(app._id, d.id || 1);
  // characters' clips
  for (const o of app.objects) if (o.type === 'armature' && o.clipSource) { try { await assets.attachClips(o.clipSource); } catch { /* ok */ } }
  clearUndo(); emit('restored'); emit('changed');
}

// ---------------------------------------------------------------- glTF export
export async function exportGLB() {
  const saved = JSON.stringify(app.objects), keepFrame = app.frame;
  try {
    const root = new THREE.Group(); root.name = 'RigDojoExport';
    root.rotation.x = -Math.PI / 2; // Z-up (Blender) to Y-up (glTF); Blender's importer turns it back
    const clips = [];
    const armNodes = new Map();
    // armatures: bone hierarchy in rest pose
    for (const a of app.objects.filter(o => o.type === 'armature')) {
      const grp = new THREE.Group(); grp.name = a.name; setFromMatrix(grp, worldMatrix(a)); root.add(grp);
      const rest = restMats(a), bones = new Map();
      const restBone = new THREE.Bone(); restBone.name = a.name + '_root'; grp.add(restBone);
      for (const b of topo(a)) {
        const tb = new THREE.Bone(); tb.name = b.name;
        const local = b.parent && rest.has(b.parent) ? rest.get(b.parent).clone().invert().multiply(rest.get(b.name)) : rest.get(b.name).clone();
        setFromMatrix(tb, local);
        (b.parent && bones.has(b.parent) ? bones.get(b.parent) : restBone).add(tb);
        bones.set(b.name, tb);
      }
      armNodes.set(a.id, { grp, bones, restBone, order: [restBone, ...a.bones.map(b => bones.get(b.name))] });
    }
    root.updateMatrixWorld(true);
    // meshes
    const meshNodes = new Map();
    for (const o of app.objects.filter(o => o.type === 'mesh' && o.visible !== false)) {
      const m = app.meshes.get(o.mesh);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', m.geom.attributes.position.clone());
      g.setAttribute('normal', m.geom.attributes.normal.clone());
      if (m.geom.attributes.uv) g.setAttribute('uv', m.geom.attributes.uv.clone());
      if (m.geom.index) g.setIndex(m.geom.index.clone());
      const mat = new THREE.MeshStandardMaterial({ color: m.map ? 0xffffff : m.color, map: m.map || null, roughness: 0.8 });
      const arm = o.armMod && getObj(o.armMod), an = arm && armNodes.get(arm.id);
      let node;
      if (an) {
        deriveSkin(o, deformOrder(arm));
        g.setAttribute('skinIndex', m.geom.attributes.skinIndex.clone()); g.setAttribute('skinWeight', m.geom.attributes.skinWeight.clone());
        node = new THREE.SkinnedMesh(g, mat);
        setFromMatrix(node, worldMatrix(arm).invert().multiply(worldMatrix(o)));
        an.grp.add(node); node.updateMatrixWorld(true);
        const skel = new THREE.Skeleton(an.order);
        node.bind(skel, node.matrixWorld);
      } else {
        node = new THREE.Mesh(g, mat); setFromMatrix(node, worldMatrix(o)); root.add(node);
      }
      node.name = o.name; meshNodes.set(o.id, node);
    }
    // empties
    for (const o of app.objects.filter(o => o.type === 'empty')) { const e = new THREE.Object3D(); e.name = o.name; setFromMatrix(e, worldMatrix(o)); root.add(e); meshNodes.set(o.id, e); }
    // animation: sample every frame (includes IK), one clip for the scene
    const tracks = [];
    const times = [], frames = [];
    for (let f = app.frameStart; f <= app.frameEnd; f++) { frames.push(f); times.push((f - app.frameStart) / app.fps); }
    const animated = app.objects.some(o => o.action?.fcurves.length);
    if (animated && frames.length > 1) {
      const samples = new Map(); // node -> {p:[], q:[], s:[]}
      const push = (node, m) => { if (!samples.has(node)) samples.set(node, { p: [], q: [], s: [] }); const S = samples.get(node); const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); m.decompose(p, q, s); S.p.push(...p.toArray()); S.q.push(...q.toArray()); S.s.push(...s.toArray()); };
      for (const f of frames) {
        applyAnimation(f);
        for (const a of app.objects.filter(o => o.type === 'armature')) {
          const an = armNodes.get(a.id); const pose = evalPose(a);
          for (const b of a.bones) { const P = pose.get(b.name); const local = b.parent && pose.has(b.parent) ? pose.get(b.parent).clone().invert().multiply(P) : P.clone(); push(an.bones.get(b.name), local); }
          if (a.action) push(an.grp, worldMatrix(a));
        }
        for (const o of app.objects) { if (o.type === 'armature' || !o.action) continue; const n = meshNodes.get(o.id); if (n && !(n.isSkinnedMesh)) push(n, worldMatrix(o)); }
      }
      for (const [node, S] of samples) {
        tracks.push(new THREE.VectorKeyframeTrack(`${node.uuid}.position`, times, S.p), new THREE.QuaternionKeyframeTrack(`${node.uuid}.quaternion`, times, S.q), new THREE.VectorKeyframeTrack(`${node.uuid}.scale`, times, S.s));
      }
      clips.push(new THREE.AnimationClip('RigDojoAction', -1, tracks));
    }
    const buf = await new GLTFExporter().parseAsync(root, { binary: true, animations: clips, onlyVisible: true });
    download(new Blob([buf], { type: 'model/gltf-binary' }), 'rig-dojo.glb');
    flag('exported'); toast('Exported <b>rig-dojo.glb</b>. In Blender: File > Import > glTF 2.0', 'good');
  } catch (e) { console.error(e); toast('Export failed: ' + e.message, 'warn'); }
  finally { app.objects = JSON.parse(saved); app.frame = keepFrame; applyAnimation(keepFrame); emit('restored'); emit('changed'); }
}
function setFromMatrix(o, m) { m.decompose(o.position, o.quaternion, o.scale); }
