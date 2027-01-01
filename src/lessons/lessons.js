// The lessons. Each step says what to do (with Blender's real keys), checks the scene to see when it's done,
// and can do itself if you're stuck.
import * as THREE from 'three';
import { app, getObj, objByName, active, emit } from '../core/app.js';
import { addArmature, makeBone, worldMatrix } from '../core/objects.js';
import { meshData, autoWeights } from '../core/weights.js';
import { findCurve, keyTransforms, insertKey } from '../core/anim.js';
import * as assets from '../assets.js';
import * as ops from '../ops.js';
import { vp, setView } from '../render/viewport.js';
import { setEditor, setInterp } from '../ui/timeline.js';
import { DEG, V } from '../core/mathx.js';

const K = (...k) => k.map(x => `<kbd>${x}</kbd>`).join('+');
const obj = (n) => objByName(n);
const bone = (arm, n) => arm?.bones.find(b => b.name === n);
const rotAmount = (b) => b ? Math.abs(b.basis.rot[0]) + Math.abs(b.basis.rot[1]) + Math.abs(b.basis.rot[2]) : 0;
const hasKeyAt = (o, f, boneName) => !!o?.action?.fcurves.some(fc => (boneName === undefined || fc.bone === boneName) && fc.keys.some(k => Math.abs(k.f - f) < 0.5));
const keyVal = (o, prop, i, f, boneName = null) => findCurve(o, boneName, prop, i)?.keys.find(k => Math.abs(k.f - f) < 0.5)?.v;

function camera(target, dist, yaw, pitch) { vp.target.set(...target); vp.dist = dist; vp.yaw = yaw; vp.pitch = pitch; vp.isOrtho = false; vp.dirty = true; }
function selectOnly(o) { app.selected = new Set(o ? [o.id] : []); app.activeId = o?.id ?? null; }

// ---------------------------------------------------------------- scenes
function sceneCube() {
  const c = assets.addPrimitive('cube'); c.name = 'Cube';
  selectOnly(c); camera([0, 0, 0.8], 11, 0.8, 1.1);
  return c;
}
function noodleRig(arm = null) {
  return arm || assets.addNoodleRig('Armature');
}
function sceneNoodleRigged({ parented = true } = {}) {
  const n = assets.addNoodle('Noodle');
  const a = noodleRig(); a.inFront = true;
  if (parented) { n.parent = a.id; n.armMod = a.id; autoWeights(n, a); }
  camera([0, 0, 1.15], 6.2, 0.55, 1.28);
  return { n, a };
}
async function sceneLofi() {
  const res = await assets.importCharacter('lofi');
  app.shading = 'material';
  camera([0, 0, 0.95], 4.6, 0.35, 1.38);
  return res;
}

// ---------------------------------------------------------------- lessons
export const LESSONS = [
  {
    id: 'basics', group: 'Start here', emoji: '🧭', title: 'Find your way around', time: '4 min',
    blurb: 'Orbit, zoom, pan, select and move things with G, R and S, exactly like in Blender.',
    intro: 'Welcome to the dojo! Everything here works the way Blender does, so what your hands learn now works there too. First, learn to look around.',
    setup() { app.shading = 'solid'; sceneCube(); },
    steps: [
      { text: `<b>Orbit the view.</b> Hold the <b>middle mouse button</b> and drag. No middle button? Hold ${K('Alt')} and drag with the left button, or drag the colored axis ball at the top right.`, why: 'Orbiting turns the camera around the thing you look at. You will do this all the time.', check: () => (app.flags.orbited || 0) > 160, doIt: () => { vp.yaw += 0.6; app.flags.orbited = 999; emit('flag'); } },
      { text: '<b>Zoom</b> with the mouse wheel (or pinch on a trackpad). In and out a few times.', check: () => (app.counters.zoomed || 0) >= 3, doIt: () => { vp.dist *= 0.8; app.counters.zoomed = 3; } },
      { text: `<b>Pan</b> (slide the view): hold ${K('Shift')} and drag with the middle mouse button, or drag the ✋ button under the axis ball.`, check: () => (app.flags.panned || 0) > 60, doIt: () => { app.flags.panned = 99; } },
      { text: `<b>Look from the front.</b> Press ${K('Numpad 1')}. On a laptop: press ${K('`')} (the key left of 1) for the View pie menu, or click the green <b>-Y</b> ball on the gizmo.`, why: 'Numpad 1 front, 3 right, 7 top. Add Ctrl for the opposite side. Side views switch to orthographic (no perspective), which is great for lining things up.', check: () => !!app.flags.view_front, doIt: () => setView('front') },
      { text: '<b>Select the cube</b>: click it with the left mouse button. Its outline turns orange.', check: () => app.activeId === obj('Cube')?.id && app.selected.has(app.activeId), doIt: () => ops.selectObject(obj('Cube').id) },
      { text: `<b>Move it</b>: press ${K('G')} (grab), move the mouse, then click to drop it. Right-click or ${K('Esc')} cancels.`, why: 'In Blender you press the key first, then move the mouse. No need to hold anything.', check: () => (app.counters['object-G'] || 0) >= 1, doIt: () => { const c = obj('Cube'); c.loc[0] += 1.5; app.counters['object-G'] = 1; emit('changed'); } },
      { text: `<b>Lock to an axis</b>: press ${K('G')}, then ${K('Z')}, and move the mouse: it only goes up and down. Try typing <b>2</b> before clicking to move exactly 2 m.`, why: 'After G, R or S, press X, Y or Z to lock to that axis. Press it twice for the object\'s own (local) axis.', check: () => !!app.flags['axis-G-Z'], doIt: () => { const c = obj('Cube'); c.loc[2] += 1; app.flags['axis-G-Z'] = true; emit('changed'); } },
      { text: `<b>Rotate</b> with ${K('R')} and <b>scale</b> with ${K('S')}. Move the mouse around the cube, click to confirm. Try ${K('R')} ${K('Z')} ${K('4')}${K('5')} for exactly 45°.`, check: () => (app.counters['object-R'] || 0) >= 1 && (app.counters['object-S'] || 0) >= 1, doIt: () => { const c = obj('Cube'); c.rot[2] += 45 * DEG; c.scl = [1.3, 1.3, 1.3]; app.counters['object-R'] = 1; app.counters['object-S'] = 1; emit('changed'); } },
      { text: `Oops? ${K('Ctrl', 'Z')} undoes, ${K('Shift', 'Ctrl', 'Z')} redoes. Undo once now.`, check: () => !!app.flags.undo, doIt: () => { app.flags.undo = true; emit('flag'); } },
      { text: `<b>Add something</b>: hover the 3D view and press ${K('Shift', 'A')}. Pick <b>Noodle</b>. It appears at the center (the 3D cursor in Blender).`, why: 'Shift+A is the Add menu in every Blender editor.', check: () => app.objects.some(o => o.kind === 'noodle'), doIt: () => ops.addObject('noodle') },
      { text: `<b>Reset a transform</b>: select the cube and press ${K('Alt', 'G')} (location), ${K('Alt', 'R')} (rotation) or ${K('Alt', 'S')} (scale).`, check: () => !!(app.flags['clear-loc'] || app.flags['clear-rot'] || app.flags['clear-scl']), doIt: () => { ops.selectObject(obj('Cube').id); ops.clearTransform('loc'); } },
    ],
  },
  {
    id: 'bones', group: 'Rigging', emoji: '🦴', title: 'Your first bones', time: '5 min',
    blurb: 'Add an armature, go into Edit Mode and extrude a chain of bones with E.',
    intro: 'A <b>rig</b> is a skeleton of <b>bones</b> (an <b>Armature</b> object). You build it in <b>Edit Mode</b>, then bend it in <b>Pose Mode</b>. Let\'s build a spine for Noodle.',
    setup() { app.shading = 'solid'; const n = assets.addNoodle('Noodle'); selectOnly(null); camera([0, 0, 1.1], 6.5, 0.0001, Math.PI / 2); vp.isOrtho = true; void n; },
    steps: [
      { text: `Hover the 3D view, press ${K('Shift', 'A')} and choose <b>Armature</b>. A single bone appears at the center, pointing up.`, check: () => app.objects.some(o => o.type === 'armature'), doIt: () => ops.addObject('armature') },
      { text: 'The bone is hidden inside Noodle. Click <b>🦴 In Front</b> in the header above the 3D view so bones draw on top.', why: 'In Blender: select the armature, Properties > Object Data (the little running man) > Viewport Display > In Front.', focus: '#btn-infront', check: () => app.objects.some(o => o.type === 'armature' && o.inFront), doIt: () => { const a = app.objects.find(o => o.type === 'armature'); a.inFront = true; emit('changed'); } },
      { text: `Press ${K('Tab')} to go into <b>Edit Mode</b> (the mode menu at the top left says so).`, why: 'Edit Mode changes the bones themselves: where they start, end and how they connect.', check: () => app.mode === 'edit' && active()?.type === 'armature', doIt: () => { const a = app.objects.find(o => o.type === 'armature'); selectOnly(a); ops.setMode('edit'); } },
      { text: 'Click the <b>round ball at the top</b> of the bone (its <b>tail</b>, or tip). It turns orange.', why: 'A bone has a head (bottom ball) and a tail (top ball). The body is the diamond shape.', check: () => { const a = active(); return a?.type === 'armature' && a.bones.some(b => b.selTail); }, doIt: () => { const a = active(); a.bones.at(-1).selTail = true; a.bones.at(-1).sel = false; a.bones.at(-1).selHead = false; emit('changed'); } },
      { text: `Press ${K('E')} to <b>extrude</b> a new bone from the tip. Press ${K('Z')} to keep it straight up, move the mouse up, then click.`, why: 'Extruded bones are connected to their parent, like vertebrae.', check: () => { const a = active(); return a?.type === 'armature' && a.bones.length >= 2; }, doIt: () => { const a = active(); const t = a.bones.at(-1); const nb = makeBone(t.name + '.001', t.tail, [t.tail[0], t.tail[1], t.tail[2] + 0.5], t.name, true); a.bones.push(nb); emit('changed'); } },
      { text: `Keep going: ${K('E')} two more times until Noodle has <b>4 bones</b>, all the way up to its head.`, check: () => { const a = active(); return a?.type === 'armature' && a.bones.length >= 4; }, doIt: () => { const a = active(); while (a.bones.length < 4) { const t = a.bones.at(-1); a.bones.push(makeBone(`Bone.00${a.bones.length}`, t.tail, [t.tail[0], t.tail[1], t.tail[2] + 0.45], t.name, true)); } emit('changed'); } },
      { text: `<b>Name a bone.</b> Click the top bone's body, press ${K('F2')} and call it <b>Head</b>.`, why: 'Good names matter: Blender uses names to link bones to vertex groups, and names like Arm.L / Arm.R let it mirror things for you.', check: () => { const a = app.objects.find(o => o.type === 'armature'); return !!a?.bones.some(b => b.name.toLowerCase() === 'head'); }, doIt: () => { const a = app.objects.find(o => o.type === 'armature'); a.activeBone = a.bones.at(-1).name; if (app.mode !== 'edit') { selectOnly(a); ops.setMode('edit'); } ops.renameActive('Head'); } },
      { text: `Press ${K('Tab')} to go back to <b>Object Mode</b>. Your skeleton is done!`, check: () => app.mode === 'object', doIt: () => ops.setMode('object') },
    ],
  },
  {
    id: 'skin', group: 'Rigging', emoji: '🧲', title: 'Skin it: Automatic Weights', time: '4 min',
    blurb: 'Parent a mesh to bones with Ctrl+P > With Automatic Weights, then bend it in Pose Mode.',
    intro: 'Bones do nothing until the mesh is <b>bound</b> to them. Blender\'s magic button is <b>Ctrl+P > With Automatic Weights</b>: every vertex gets told how much to follow each nearby bone.',
    setup() { app.shading = 'material'; sceneNoodleRigged({ parented: false }); selectOnly(null); },
    steps: [
      { text: 'Click <b>Noodle</b> (the orange tube) to select it.', check: () => app.selected.has(obj('Noodle')?.id), doIt: () => ops.selectObject(obj('Noodle').id) },
      { text: `Now hold ${K('Shift')} and click a <b>bone</b>. Both are selected, and the armature is the <b>active</b> one (brighter outline). The order matters: children first, the parent last.`, check: () => app.selected.has(obj('Noodle')?.id) && active()?.type === 'armature', doIt: () => { app.selected.add(obj('Armature').id); app.activeId = obj('Armature').id; emit('changed'); } },
      { text: `Press ${K('Ctrl', 'P')} and choose <b>With Automatic Weights</b>.`, why: 'This parents the mesh to the armature, adds an Armature modifier, and makes one vertex group per bone with weights worked out from distance.', check: () => obj('Noodle')?.armMod === obj('Armature')?.id && meshData(obj('Noodle')).groupOrder.length > 0, doIt: () => { app.selected = new Set([obj('Noodle').id, obj('Armature').id]); app.activeId = obj('Armature').id; ops.parentTo('auto'); } },
      { text: `Keep the armature active and press ${K('Ctrl', 'Tab')} for <b>Pose Mode</b>.`, why: 'Pose Mode is where you bend the rig and animate. Edit Mode builds it, Pose Mode moves it.', check: () => app.mode === 'pose', doIt: () => { selectOnly(obj('Armature')); ops.setMode('pose'); } },
      { text: `Click the <b>top bone</b> and press ${K('R')}, move the mouse, click. Noodle bends!`, check: () => (app.counters['pose-R'] || 0) >= 1 && obj('Armature')?.bones.some(b => rotAmount(b) > 0.15), doIt: () => { const a = obj('Armature'); a.bones.at(-1).basis.rot = [0.6, 0, 0]; app.counters['pose-R'] = 1; emit('changed'); } },
      { text: `Bend at least <b>3 bones</b> into a wiggly S. Tip: ${K('R')} then ${K('Y')} twists a bone around itself.`, check: () => (obj('Armature')?.bones.filter(b => rotAmount(b) > 0.15).length || 0) >= 3, doIt: () => { const a = obj('Armature'); a.bones.forEach((b, i) => { b.basis.rot = [i % 2 ? -0.5 : 0.5, 0, 0]; }); emit('changed'); } },
      { text: `Reset: select all bones with ${K('A')}, then ${K('Alt', 'R')} clears their rotation.`, check: () => !!app.flags['clear-pose-rot'] && obj('Armature')?.bones.every(b => rotAmount(b) < 1e-4), doIt: () => { const a = obj('Armature'); a.bones.forEach(b => { b.sel = true; }); ops.clearTransform('rot'); } },
    ],
  },
  {
    id: 'weights', group: 'Rigging', emoji: '🎨', title: 'Weight painting: fix the eyes', time: '6 min',
    blurb: 'Noodle\'s eyes slide off when its head bends. See the weights as a heat map and paint them right.',
    intro: 'Automatic weights are a start, not the end. Here, something went wrong: when the <b>Head</b> bends, Noodle\'s eyes stay behind! Weight painting shows each bone\'s influence as colors: <b style="color:#4aa3ff">blue = 0</b> (ignores the bone), <b style="color:#ff5a5f">red = 1</b> (follows it fully).',
    setup() {
      app.shading = 'material';
      const { n, a } = sceneNoodleRigged();
      a.bones.at(-1).name = 'Head';
      const m = meshData(n);
      m.groups.set('Head', m.groups.get('Bone.003')); m.groups.delete('Bone.003'); m.groupOrder = m.groupOrder.map(x => x === 'Bone.003' ? 'Head' : x);
      // break the eyes: they belong to the neck instead of the head
      const P = m.geom.attributes.position, H = m.groups.get('Head'), N = m.groups.get('Bone.002');
      const eyes = []; const c = [[0.095, -0.17, 1.804], [-0.095, -0.17, 1.804], [0.1, -0.235, 1.804], [-0.1, -0.235, 1.804]];
      for (let i = 0; i < P.count; i++) { const p = V().fromBufferAttribute(P, i); if (c.some(q => p.distanceTo(V(...q)) < 0.12)) { eyes.push(i); H[i] = 0; N[i] = 1; for (const [k, g] of m.groups) if (k !== 'Bone.002') g[i] = 0; } }
      app._lessonData = { eyes };
      m.dirtySkin = true;
      a.bones.at(-1).basis.rot = [-0.75, 0, 0.2];
      app.brush.weight.autoNormalize = true; app.brush.weight.weight = 1; app.brush.weight.strength = 0.7; app.brush.weight.radius = 45;
      selectOnly(n); camera([0, -0.3, 1.6], 3.0, 0.35, 1.45);
    },
    steps: [
      { text: `Noodle is selected. Switch to <b>Weight Paint</b> mode: press ${K('Ctrl', 'Tab')}, or pick it in the mode menu at the top left.`, focus: '#mode-select', check: () => app.mode === 'weight', doIt: () => { selectOnly(obj('Noodle')); ops.setMode('weight'); } },
      { text: `${K('Ctrl')}+click the <b>top bone (Head)</b>. Now you see <i>its</i> weights. Notice the eyes are blue: they ignore the head!`, why: 'In Blender you select the armature first, then Shift-select the mesh and enter Weight Paint, so Ctrl+click can pick bones. Here it just works.', check: () => obj('Noodle')?.activeGroup === 'Head', doIt: () => { const a = obj('Armature'); ops.selectBone(a, 'Head'); } },
      { text: 'Paint over both eyes (left-drag) until they turn <b>red</b>. Watch them jump back onto the bent head.', why: 'Weight 1 and Mix blend paint toward full influence. Auto Normalize (on for this lesson) lowers the other bones at the same time, so the total stays 1.', check: () => { const m = meshData(obj('Noodle')); const H = m.groups.get('Head'); const e = app._lessonData?.eyes || []; if (!e.length) return false; let s = 0; for (const i of e) s += H[i]; return s / e.length > 0.8; }, doIt: () => { const m = meshData(obj('Noodle')); const H = m.groups.get('Head'); for (const i of app._lessonData.eyes) { for (const g of m.groups.values()) g[i] = 0; H[i] = 1; } m.dirtySkin = true; m.dirtyColors = true; emit('changed'); } },
      { text: `Resize the brush: press ${K('F')}, move the mouse, click. ${K('Shift', 'F')} does strength.`, check: () => !!app.flags['brush-radius'] || !!app.flags['brush-strength'], doIt: () => { app.brush.weight.radius = 60; app.flags['brush-radius'] = true; emit('brush'); } },
      { text: 'Pick the <b>Blur</b> tool (💧 on the left toolbar) and brush over the edge between red and blue to soften it.', why: 'Soft edges make smooth bends. Hard edges make creases.', focus: '[data-tool="blur"]', check: () => !!app.flags['paint-blur'], doIt: () => { app.tool.weight = 'blur'; app.flags['paint-blur'] = true; emit('changed'); } },
      { text: `Test it: with the Head bone selected press ${K('R')} and wiggle it. You can pose while you paint!`, check: () => (app.counters['pose-R'] || 0) >= 1, doIt: () => { obj('Armature').bones.at(-1).basis.rot = [0.5, 0, -0.3]; app.counters['pose-R'] = 1; emit('changed'); } },
    ],
  },
  {
    id: 'mirror', group: 'Rigging', emoji: '🪞', title: 'Arms and mirroring', time: '7 min',
    blurb: 'Build one arm, name it .L, and let Symmetrize make the other. Then bind and pose Buddy.',
    intro: 'Rigging both sides by hand is slow. Blender\'s trick: build the <b>left</b> side, name bones with <b>.L</b>, and <b>Symmetrize</b> makes the <b>.R</b> copies. Meet <b>Buddy</b>: it has a spine already, but no arms.',
    setup() { app.shading = 'material'; const m = assets.addBuddy('Buddy'); const a = assets.addBuddyRig('BuddyRig'); selectOnly(a); camera([0, 0, 1.15], 5.2, 0.0001, Math.PI / 2); vp.isOrtho = true; void m; },
    steps: [
      { text: `<b>BuddyRig</b> is selected. Press ${K('Tab')} for Edit Mode.`, check: () => app.mode === 'edit' && active()?.name === 'BuddyRig', doIt: () => { selectOnly(obj('BuddyRig')); ops.setMode('edit'); } },
      { text: 'Click the joint at Buddy\'s <b>shoulders</b>: the ball at the top of the <b>Chest</b> bone (where the Head bone starts).', check: () => { const c = bone(obj('BuddyRig'), 'Chest'); return !!c?.selTail; }, doIt: () => { const a = obj('BuddyRig'); a.bones.forEach(b => { b.sel = b.selHead = b.selTail = false; }); bone(a, 'Chest').selTail = true; bone(a, 'Head').selHead = true; emit('changed'); } },
      { text: `Press ${K('E')} then ${K('X')} and pull the new bone out to Buddy's <b>elbow</b> on your right (that's Buddy's left arm). Click.`, why: 'E extrudes, X locks it sideways. Characters face -Y, so their left is +X, on your right in front view.', check: () => obj('BuddyRig')?.bones.some(b => b.tail[0] > 0.35 && Math.abs(b.tail[2] - 1.3) < 0.2), doIt: () => { const a = obj('BuddyRig'); const c = bone(a, 'Chest'); const nb = makeBone('Chest.001', c.tail, [0.7, 0, 1.3], 'Chest', true); a.bones.forEach(b => { b.sel = b.selHead = b.selTail = false; }); nb.selTail = true; a.bones.push(nb); a.activeBone = nb.name; emit('changed'); } },
      { text: `${K('E')} ${K('X')} again for the <b>forearm</b>, out to the hand.`, check: () => (obj('BuddyRig')?.bones.filter(b => b.tail[0] > 0.3).length || 0) >= 2, doIt: () => { const a = obj('BuddyRig'); const last = a.bones.filter(b => b.tail[0] > 0.35).sort((x, y) => y.tail[0] - x.tail[0])[0]; const nb = makeBone(last.name + '.001', last.tail, [1.22, 0, 1.3], last.name, true); a.bones.push(nb); a.activeBone = nb.name; emit('changed'); } },
      { text: `Name them so Blender knows the side. Click the upper arm, ${K('F2')}, type <b>UpperArm.L</b>. Click the forearm, ${K('F2')}, <b>Forearm.L</b>.`, why: 'The .L / .R ending (or _L, Left…) is how Blender pairs bones for mirroring, flipping poses and mirroring weights.', check: () => (obj('BuddyRig')?.bones.filter(b => /\.L$/.test(b.name)).length || 0) >= 2, doIt: () => { const a = obj('BuddyRig'); const arms = a.bones.filter(b => b.tail[0] > 0.35).sort((x, y) => x.tail[0] - y.tail[0]); ops.setMode('edit', true); a.activeBone = arms[0].name; ops.renameActive('UpperArm.L'); a.activeBone = arms[1].name; ops.renameActive('Forearm.L'); } },
      { text: 'Select both arm bones (click one, <kbd>Shift</kbd>+click the other) and use <b>Armature > Symmetrize</b> in the header. The right arm appears!', check: () => (obj('BuddyRig')?.bones.filter(b => /\.R$/.test(b.name)).length || 0) >= 2, doIt: () => { const a = obj('BuddyRig'); a.bones.forEach(b => { const on = /\.L$/.test(b.name); b.sel = b.selHead = b.selTail = on; }); ops.symmetrizeOp(); } },
      { text: `${K('Tab')} out. Click Buddy, ${K('Shift')}+click a bone, ${K('Ctrl', 'P')} > <b>With Automatic Weights</b>.`, check: () => obj('Buddy')?.armMod === obj('BuddyRig')?.id, doIt: () => { ops.setMode('object'); app.selected = new Set([obj('Buddy').id, obj('BuddyRig').id]); app.activeId = obj('BuddyRig').id; ops.parentTo('auto'); } },
      { text: `${K('Ctrl', 'Tab')} into Pose Mode and wave <b>both</b> arms with ${K('R')}. Try ${K('Ctrl', 'C')} on one arm and ${K('Shift', 'Ctrl', 'V')} to mirror the pose.`, check: () => rotAmount(bone(obj('BuddyRig'), 'UpperArm.L')) > 0.2 && rotAmount(bone(obj('BuddyRig'), 'UpperArm.R')) > 0.2, doIt: () => { selectOnly(obj('BuddyRig')); ops.setMode('pose'); bone(obj('BuddyRig'), 'UpperArm.L').basis.rot = [0.7, 0, 0]; bone(obj('BuddyRig'), 'UpperArm.R').basis.rot = [0.7, 0, 0]; emit('changed'); } },
    ],
  },
  {
    id: 'bounce', group: 'Animation', emoji: '⚽', title: 'Bouncing ball', time: '6 min',
    blurb: 'Keyframes with I, the timeline, playing back, and making the motion feel right in the Graph Editor.',
    intro: 'Animation is <b>keyframes</b>: you pose something on one frame, press <b>I</b>, pose it on another frame, press <b>I</b>. Blender fills in the frames between. The classic first exercise: a bouncing ball.',
    setup() { app.shading = 'material'; const b = assets.addBall('Ball'); b.loc = [0, 0, 3]; app.frameStart = 1; app.frameEnd = 24; app.frame = 1; selectOnly(b); camera([0, 0, 1.6], 8, 0, Math.PI / 2); vp.isOrtho = true; setEditor('timeline'); },
    steps: [
      { text: `The ball is selected and we're on <b>frame 1</b> (see the blue marker in the timeline). Press ${K('I')} to insert a keyframe.`, why: 'Blender 4 keys Location, Rotation and Scale with I. A yellow diamond appears in the timeline.', check: () => hasKeyAt(obj('Ball'), 1), doIt: () => { ops.setFrame(1); ops.selectObject(obj('Ball').id); ops.insertKeyframe(); } },
      { text: `Go to <b>frame 12</b>: press ${K('→')} eleven times, or click/drag in the timeline at the bottom.`, check: () => Math.round(app.frame) === 12, doIt: () => ops.setFrame(12) },
      { text: `Move the ball down to the floor (${K('G')} ${K('Z')}, or type <b>-2.5</b>) and press ${K('I')}.`, check: () => { const v = keyVal(obj('Ball'), 'loc', 2, 12); return v !== undefined && v < 1.0; }, doIt: () => { const b = obj('Ball'); b.loc[2] = 0.5; ops.setFrame(12); keyTransforms(b, null, 12); emit('changed'); } },
      { text: `Go to <b>frame 24</b> (${K('Shift', '→')} jumps to the end), move the ball back up and key it with ${K('I')}.`, check: () => { const v = keyVal(obj('Ball'), 'loc', 2, 24); return v !== undefined && v > 2; }, doIt: () => { const b = obj('Ball'); ops.setFrame(24); b.loc[2] = 3; keyTransforms(b, null, 24); emit('changed'); } },
      { text: `Press ${K('Space')} to play. Press it again to stop.`, why: 'It loops between the Start and End frames.', check: () => !!app.flags.played, doIt: () => ops.togglePlay() },
      { text: 'It floats like a balloon. Switch the bottom editor to the <b>Graph Editor</b> (the menu at the left of the timeline header) to see why.', focus: '#editor-type', check: () => app.editor === 'graph', doIt: () => { if (app.playing) ops.togglePlay(); setEditor('graph'); } },
      { text: `The blue <b>Z Location</b> curve is smooth and round at the bottom, so the ball slows down at the floor. Click the point at frame 1, press ${K('T')} and pick <b>Quadratic</b> (speeds up as it falls, like gravity).`, why: 'Hover the Graph Editor for these keys. Bezier (the default) eases in and out of every key.', check: () => findCurve(obj('Ball'), null, 'loc', 2)?.keys[0]?.ip === 'QUAD', doIt: () => { const fc = findCurve(obj('Ball'), null, 'loc', 2); for (const c of obj('Ball').action.fcurves) c.keys.forEach(k => { k.sel = false; }); fc.keys[0].sel = true; setInterp('QUAD'); } },
      { text: `Now the rise: click the point at frame 12, press ${K('T')} > <b>Quadratic</b>, then ${K('Ctrl', 'E')} > <b>Ease Out</b> (fast off the floor, slow at the top).`, check: () => { const k = findCurve(obj('Ball'), null, 'loc', 2)?.keys.find(k => Math.abs(k.f - 12) < 0.5); return k?.ip === 'QUAD' && k?.ease === 'OUT'; }, doIt: () => { const fc = findCurve(obj('Ball'), null, 'loc', 2); fc.keys.forEach(k => { k.sel = false; }); const k = fc.keys.find(k => Math.abs(k.f - 12) < 0.5); k.ip = 'QUAD'; k.ease = 'OUT'; ops.setFrame(app.frame, { force: true }); emit('changed'); } },
      { text: `Play it again with ${K('Space')}. Now it <b>bounces</b>! That sharp V in the curve is the hit.`, check: () => (app.counters.played || 0) >= 2, doIt: () => ops.togglePlay() },
    ],
  },
  {
    id: 'squash', group: 'Animation', emoji: '🏀', title: 'Squash and stretch', time: '5 min',
    blurb: 'The first of the 12 principles of animation: squash on impact, stretch when fast. Keys on a single channel.',
    intro: 'Your bounce from the last lesson is back, with its sharp hit. Real balls <b>squash</b> when they hit and <b>stretch</b> when they move fast. It sells weight and speed, and it is the first thing animators learn after the bounce.',
    setup() {
      app.shading = 'material'; const b = assets.addBall('Ball'); app.frameStart = 1; app.frameEnd = 24; selectOnly(b);
      insertKey(b, null, 'loc', 2, 1, 3, 'QUAD'); const k = insertKey(b, null, 'loc', 2, 12, 0.5, 'QUAD'); k.keys.find(x => x.f === 12).ease = 'OUT'; insertKey(b, null, 'loc', 2, 24, 3);
      ops.setFrame(12, { force: true }); camera([0, 0, 1.6], 8, 0, Math.PI / 2); vp.isOrtho = true; setEditor('timeline');
    },
    steps: [
      { text: `We're on <b>frame 12</b>, the hit. Squash the ball: ${K('S')} ${K('Z')}, type <b>0.6</b> and press ${K('Enter')}.`, why: 'Squashing from the middle lifts the bottom off the floor a little. Blender animators often move the origin to the bottom first (Object > Set Origin) so it squashes onto the floor.', check: () => (obj('Ball')?.scl[2] ?? 1) < 0.8, doIt: () => { ops.setFrame(12); obj('Ball').scl[2] = 0.6; emit('changed'); } },
      { text: `Key <b>only</b> the squash: in Properties (Object tab) hover <b>Scale Z</b> and press ${K('I')}. It turns yellow.`, why: 'Pressing I over one field keys just that channel, the same as right-click > Insert Keyframe in Blender. Keying everything would add location keys that soften the bounce.', focus: '#props', check: () => { const v = keyVal(obj('Ball'), 'scl', 2, 12); return v !== undefined && v < 0.8; }, doIt: () => { const b = obj('Ball'); b.scl[2] = Math.min(b.scl[2], 0.6); insertKey(b, null, 'scl', 2, 12, b.scl[2]); emit('changed'); } },
      { text: `With only one key the ball is squashed all the time. Go to <b>frame 10</b> (${K('←')} twice). Press ${K('Alt', 'S')} to make it round again, then stretch it while it falls fast: ${K('S')} ${K('Z')} <b>1.2</b>. Key Scale Z.`, why: 'Scaling multiplies what is already there, so reset first. Alt+G, Alt+R and Alt+S reset location, rotation and scale, in Object and Pose Mode alike.', check: () => (keyVal(obj('Ball'), 'scl', 2, 10) ?? 0) > 1.05, doIt: () => { const b = obj('Ball'); ops.setFrame(10); b.scl = [1, 1, 1.2]; insertKey(b, null, 'scl', 2, 10, 1.2); emit('changed'); } },
      { text: `Same on the way up: <b>frame 14</b>, ${K('Alt', 'S')}, ${K('S')} ${K('Z')} <b>1.2</b>, key Scale Z.`, check: () => (keyVal(obj('Ball'), 'scl', 2, 14) ?? 0) > 1.05, doIt: () => { const b = obj('Ball'); ops.setFrame(14); b.scl = [1, 1, 1.2]; insertKey(b, null, 'scl', 2, 14, 1.2); emit('changed'); } },
      { text: `At the top the ball should be round. Go to <b>frame 5</b>, press ${K('Alt', 'S')} and key Scale Z. Do the same on <b>frame 20</b>.`, check: () => { const fc = findCurve(obj('Ball'), null, 'scl', 2); return !!fc?.keys.some(k => k.f <= 8 && Math.abs(k.v - 1) < 0.05) && fc.keys.some(k => k.f >= 16 && Math.abs(k.v - 1) < 0.05); }, doIt: () => { const b = obj('Ball'); for (const f of [5, 20]) { ops.setFrame(f); b.scl = [1, 1, 1]; insertKey(b, null, 'scl', 2, f, 1); } emit('changed'); } },
      { text: `Press ${K('Space')}. Round at the top, long when it's fast, flat on the hit. That's squash and stretch!`, check: () => !!app.flags.played, doIt: () => ops.togglePlay() },
    ],
    outro: 'Bonus: real squash keeps the volume, so the ball also gets wider when it flattens. Try S, then Shift+Z (scale X and Y, not Z) on frame 12.',
  },
  {
    id: 'pose', group: 'Animation', emoji: '👋', title: 'Pose and animate Lofi', time: '6 min',
    blurb: 'Lofi the Yeti from Lofi Samurai is rigged already. Pose his arm, key it twice and make him wave.',
    intro: 'This is <b>Lofi the Yeti</b>, rigged with Mixamo. His skeleton has 33 bones with names like <b>LeftArm</b>. Let\'s make him wave.',
    async setup() { const { arm } = await sceneLofi(); app.frameStart = 1; app.frameEnd = 40; app.frame = 1; selectOnly(arm); setEditor('dopesheet'); },
    steps: [
      { text: `<b>LofiRig</b> is selected. Press ${K('Ctrl', 'Tab')} to go into Pose Mode.`, check: () => app.mode === 'pose' && active()?.name === 'LofiRig', doIt: () => { selectOnly(obj('LofiRig')); ops.setMode('pose'); } },
      { text: 'Click his <b>upper arm</b> on your right side of the screen (it\'s his left arm: <b>LeftArm</b>). You can also click it in the Outliner.', why: 'Characters face -Y in Blender, toward you in front view, so their left is on your right.', check: () => bone(obj('LofiRig'), 'LeftArm')?.sel, doIt: () => ops.selectBone(obj('LofiRig'), 'LeftArm') },
      { text: `Press ${K('R')} and raise the arm up high, then click.`, check: () => rotAmount(bone(obj('LofiRig'), 'LeftArm')) > 0.35, doIt: () => { const b = bone(obj('LofiRig'), 'LeftArm'); b.basis.rot = [0, 0, 1.1]; emit('changed'); } },
      { text: `We're on frame 1. Press ${K('I')} to key the pose.`, check: () => hasKeyAt(obj('LofiRig'), 1, 'LeftArm'), doIt: () => { ops.setFrame(1); ops.selectBone(obj('LofiRig'), 'LeftArm'); ops.insertKeyframe(); } },
      { text: `Go to <b>frame 10</b> (${K('→')} or the timeline) and select the <b>LeftForeArm</b> (the lower arm). Rotate it with ${K('R')} so the hand tips over, and key both: ${K('Shift')}+click the upper arm too, then ${K('I')}.`, check: () => hasKeyAt(obj('LofiRig'), 10, 'LeftForeArm') || hasKeyAt(obj('LofiRig'), 10, 'LeftArm'), doIt: () => { const a = obj('LofiRig'); ops.setFrame(10); const f = bone(a, 'LeftForeArm'); f.basis.rot = [0, 0, 0.9]; a.bones.forEach(b => { b.sel = b.name === 'LeftForeArm' || b.name === 'LeftArm'; }); ops.insertKeyframe(); } },
      { text: `Go to <b>frame 20</b>, tip the hand the other way (${K('R')}) and key it again (${K('I')}).`, check: () => hasKeyAt(obj('LofiRig'), 20), doIt: () => { const a = obj('LofiRig'); ops.setFrame(20); bone(a, 'LeftForeArm').basis.rot = [0, 0, -0.5]; a.bones.forEach(b => { b.sel = b.name === 'LeftForeArm' || b.name === 'LeftArm'; }); ops.insertKeyframe(); } },
      { text: `Set the <b>End</b> frame to 20 in the timeline header, then press ${K('Space')}. He waves!`, focus: '#ed-header', check: () => !!app.flags.played && app.frameEnd <= 24, doIt: () => { app.frameEnd = 20; ops.togglePlay(); } },
      { text: `Bonus: mirror it. Stop playback, select his left arm bones, ${K('Ctrl', 'C')} copies the pose, ${K('Shift', 'Ctrl', 'V')} pastes it <b>flipped</b> onto the right arm.`, why: 'Flipping works because the names say Left and Right. In your own rigs use .L and .R.', check: () => !!app.flags['pose-pasted-flipped'], doIt: () => { const a = obj('LofiRig'); a.bones.forEach(b => { b.sel = b.name.startsWith('LeftArm') || b.name === 'LeftForeArm'; }); import('../core/posecopy.js').then(m => { m.copyPose(a); m.pastePose(a, true); }); } },
    ],
  },
  {
    id: 'timing', group: 'Animation', emoji: '⏱', title: 'Mocap and timing', time: '5 min',
    blurb: 'Load one of Lofi\'s Mixamo animations, see how it becomes keyframes, and speed it up in the Dope Sheet.',
    intro: 'Motion capture and Mixamo give you a key on <b>every single frame</b>. You can still edit them: the <b>Dope Sheet</b> is where you change <b>timing</b>, how fast things happen.',
    async setup() { const { arm } = await sceneLofi(); selectOnly(arm); app.frameStart = 1; app.frameEnd = 60; setEditor('dopesheet'); },
    steps: [
      { text: 'With <b>LofiRig</b> selected, open <b>Object Data</b> (◈) in Properties, pick <b>Victory dance</b> and press <b>Load action as keyframes</b>.', focus: '[data-tab="data"]', check: () => !!app.flags['clip-loaded'], doIt: async () => { const a = obj('LofiRig'); const n = await assets.bakeClip(a, 'win~aj-victory-idle', 1); app.frameEnd = 1 + n; app.flags['clip-loaded'] = true; ops.setFrame(1, { force: true }); emit('changed'); } },
      { text: `Press ${K('Space')} to play it. Every column of ◆ in the Dope Sheet is one frame of motion capture.`, check: () => !!app.flags.played, doIt: () => ops.togglePlay() },
      { text: `Stop with ${K('Space')}. Go to frame 1 (${K('Shift', '←')}). Hover the Dope Sheet and press ${K('A')} to select every key.`, check: () => { const a = obj('LofiRig'); return !app.playing && Math.round(app.frame) === app.frameStart && !!a?.action?.fcurves.length && a.action.fcurves.every(fc => fc.keys.every(k => k.sel)); }, doIt: () => { if (app.playing) ops.togglePlay(); ops.setFrame(app.frameStart); obj('LofiRig').action.fcurves.forEach(fc => fc.keys.forEach(k => { k.sel = true; })); emit('changed'); } },
      { text: `Still over the Dope Sheet, press ${K('S')} and move the mouse left to squeeze the keys to about half. Click. Shorter = faster.`, why: 'S scales the keys around the current frame (the blue line). Spread keys out for slow motion.', check: () => !!app.flags['keys-scaled'] && (app.counters.keyScale || 1) < 0.85, doIt: () => { const a = obj('LofiRig'); for (const fc of a.action.fcurves) for (const k of fc.keys) k.f = Math.round(app.frameStart + (k.f - app.frameStart) * 0.5); app.flags['keys-scaled'] = true; app.counters.keyScale = 0.5; ops.setFrame(app.frame, { force: true }); emit('changed'); } },
      { text: 'Set the <b>End</b> frame to where the keys now stop, and play again. Same dance, double speed!', focus: '#ed-header', check: () => (app.counters.played || 0) >= 2 && app.frameEnd < 45, doIt: () => { app.frameEnd = 22; ops.togglePlay(); } },
    ],
  },
  {
    id: 'ik', group: 'Animation', emoji: '🦵', title: 'IK: plant the feet', time: '6 min',
    blurb: 'Add an Inverse Kinematics constraint with Shift+I, drag the target, and aim the knee with a pole.',
    intro: 'Rotating bones one by one is <b>FK</b> (forward kinematics). <b>IK</b> works backwards: you move a <b>target</b> and the bones bend to reach it. Perfect for feet on the ground and hands on a wall.',
    async setup() { const { arm } = await sceneLofi(); selectOnly(arm); ops.setMode('pose'); camera([0.2, 0, 0.85], 4.6, 0.9, 1.35); },
    steps: [
      { text: 'In Pose Mode, click Lofi\'s <b>shin</b> on your right: the bone named <b>LeftLeg</b> (between knee and ankle).', check: () => bone(obj('LofiRig'), 'LeftLeg')?.sel && obj('LofiRig')?.activeBone === 'LeftLeg', doIt: () => ops.selectBone(obj('LofiRig'), 'LeftLeg') },
      { text: `Press ${K('Shift', 'I')}. We add an <b>IK constraint</b> that reaches for a new target at the ankle (Blender asks: <i>To New Empty Object</i>).`, why: 'The bone gets a yellow tint and a dashed line to its target. Chain Length 2 means the shin and the thigh bend; the hip stays.', check: () => !!bone(obj('LofiRig'), 'LeftLeg')?.constraints.some(c => c.type === 'IK' && c.target), doIt: () => { ops.selectBone(obj('LofiRig'), 'LeftLeg'); ops.addIK(); } },
      { text: `Leave Pose Mode (${K('Ctrl', 'Tab')}), click the round target <b>LeftLeg_IK</b> (or pick it in the Outliner), and press ${K('G')} to move it up and forward. The leg follows!`, check: () => { const e = obj('LeftLeg_IK'); if (!e) return false; return (app.counters['object-G'] || 0) >= 1 && app.activeId === e.id; }, doIt: () => { ops.setMode('object'); const e = obj('LeftLeg_IK'); selectOnly(e); e.loc = [e.loc[0], e.loc[1] - 0.25, e.loc[2] + 0.35]; app.counters['object-G'] = 1; emit('changed'); } },
      { text: `The knee may point the wrong way. Add an empty in front of the knee: ${K('Shift', 'A')} > <b>Empty: Plain Axes</b>, then ${K('G')} it in front of the knee (toward -Y, toward you in front view).`, check: () => app.objects.filter(o => o.type === 'empty').length >= 2, doIt: () => { ops.addObject('empty'); const e = active(); e.name = 'KneePole'; e.loc = [0.2, -0.8, 0.45]; emit('changed'); } },
      { text: 'Select <b>LofiRig</b>, enter Pose Mode, click the shin, and open <b>Bone Constraints</b> (⛓ in Properties). Set <b>Pole Target</b> to your new empty. The knee now aims at it.', why: 'In Blender you may also need Pole Angle -90° or 90°, depending on the bone roll.', focus: '[data-tab="constraints"]', check: () => !!bone(obj('LofiRig'), 'LeftLeg')?.constraints.some(c => c.pole), doIt: () => { const b = bone(obj('LofiRig'), 'LeftLeg'); const pole = app.objects.filter(o => o.type === 'empty').find(o => o.name !== 'LeftLeg_IK'); b.constraints[0].pole = pole.id; emit('changed'); } },
      { text: `Animate the target: in Object Mode, select <b>LeftLeg_IK</b>, key it on frame 1 (${K('I')}), go to frame 12, lift it with ${K('G')}, key again.`, check: () => { const e = obj('LeftLeg_IK'); const fr = new Set(); for (const fc of e?.action?.fcurves || []) for (const k of fc.keys) fr.add(Math.round(k.f)); return fr.size >= 2; }, doIt: () => { ops.setMode('object'); const e = obj('LeftLeg_IK'); selectOnly(e); ops.setFrame(1); keyTransforms(e, null, 1); ops.setFrame(12); e.loc[2] += 0.3; keyTransforms(e, null, 12); emit('changed'); } },
      { text: `Play with ${K('Space')}: one bone moves, the whole leg bends. That's IK.`, check: () => !!app.flags.played, doIt: () => ops.togglePlay() },
    ],
  },
  {
    id: 'sculpt', group: 'Sculpting', emoji: '🗿', title: 'Sculpting 101', time: '6 min',
    blurb: 'Push and pull digital clay: Draw, Smooth, Grab, Inflate and Crease, with symmetry on.',
    intro: 'Sculpt Mode treats the mesh like clay. Each <b>brush</b> pushes the surface differently. <b>X symmetry</b> is on, so both sides change together: make a face!',
    setup() { const c = assets.addClay('Clay'); selectOnly(c); app.tool.sculpt = 'draw'; app.brush.sculpt.radius = 60; app.brush.sculpt.strength = 0.5; ops.setMode('sculpt', true); camera([0, 0, 1.15], 4.2, 0, Math.PI / 2); },
    steps: [
      { text: '<b>Draw</b> brush: left-drag across the clay a few times to build up ridges (eyebrows, maybe?).', why: 'In Blender 2.8 to 4.2, X picks Draw. In 4.3+ brushes also live in the asset shelf.', check: () => (app.counters['sculpt-draw'] || 0) >= 2, doIt: () => { app.counters['sculpt-draw'] = 2; } },
      { text: `Hold ${K('Ctrl')} while you draw to <b>carve in</b>: make two eye sockets.`, check: () => !!app.flags['sculpt-invert'], doIt: () => { app.flags['sculpt-invert'] = true; } },
      { text: `Hold ${K('Shift')} and brush to <b>smooth</b> any lumps. This works with every brush.`, check: () => !!app.flags['sculpt-smooth'], doIt: () => { app.flags['sculpt-smooth'] = true; } },
      { text: `Press ${K('G')} for <b>Grab</b> and pull a nose out of the middle. Drag from the surface toward you.`, why: 'Grab moves a whole patch at once; great for big shapes. Orbit to the side to see the nose stick out.', check: () => !!app.flags['sculpt-grab'], doIt: () => { app.tool.sculpt = 'grab'; app.flags['sculpt-grab'] = true; emit('changed'); } },
      { text: `${K('F')} resizes the brush: press it, move the mouse, click. Then press ${K('I')} for <b>Inflate</b> and puff up two cheeks.`, check: () => !!app.flags['sculpt-inflate'], doIt: () => { app.tool.sculpt = 'inflate'; app.flags['sculpt-inflate'] = true; emit('changed'); } },
      { text: `${K('Shift', 'C')} is <b>Crease</b>: drag a sharp line for a mouth.`, check: () => !!app.flags['sculpt-crease'], doIt: () => { app.tool.sculpt = 'crease'; app.flags['sculpt-crease'] = true; emit('changed'); } },
      { text: 'Orbit around your creature (middle mouse) and admire it. Made a mess? <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes one stroke at a time.', check: () => (app.flags.orbited || 0) > 300 || (app.counters['sculpt-stroke'] || 0) > 14, doIt: () => { app.flags.orbited = 999; } },
    ],
  },
  {
    id: 'rigall', group: 'Challenges', emoji: '🐛', title: 'Challenge: rig Noodle from scratch', time: '10 min',
    blurb: 'No hand-holding: bones, parenting, weights and a little dance. The checks tell you when you\'re there.',
    intro: 'Put it all together. Noodle is waiting with no bones. Give it a skeleton, bind it, and make it dance on a loop.',
    setup() { app.shading = 'material'; assets.addNoodle('Noodle'); selectOnly(null); camera([0, 0, 1.1], 6.5, 0.5, 1.3); app.frameStart = 1; app.frameEnd = 48; },
    steps: [
      { text: 'Add an armature and build a chain of at least <b>3 bones</b> inside Noodle.', check: () => app.objects.some(o => o.type === 'armature' && o.bones.length >= 3), doIt: () => { const a = assets.addNoodleRig(); a.inFront = true; emit('changed'); } },
      { text: 'Bind Noodle to the armature with <b>Automatic Weights</b>.', check: () => { const n = obj('Noodle'); return !!n?.armMod; }, doIt: () => { const n = obj('Noodle'), a = app.objects.find(o => o.type === 'armature'); app.selected = new Set([n.id, a.id]); app.activeId = a.id; ops.parentTo('auto'); } },
      { text: 'In Pose Mode, key a pose on <b>3 different frames</b>.', check: () => { const a = app.objects.find(o => o.type === 'armature'); const fr = new Set(); for (const fc of a?.action?.fcurves || []) for (const k of fc.keys) fr.add(Math.round(k.f)); return fr.size >= 3; }, doIt: () => { const a = app.objects.find(o => o.type === 'armature'); selectOnly(a); ops.setMode('pose'); a.bones.forEach(b => { b.sel = true; }); [1, 24, 48].forEach((f, i) => { ops.setFrame(f); a.bones.forEach((b, j) => { b.basis.rot = [i === 1 ? (j % 2 ? 0.5 : -0.5) : 0, 0, 0]; }); ops.insertKeyframe(); }); } },
      { text: 'Make it <b>loop</b>: the last key should match the first. Copy the first pose with <kbd>Ctrl</kbd>+<kbd>C</kbd> on frame 1 and <kbd>Ctrl</kbd>+<kbd>V</kbd> on the last frame, then key it. Press <kbd>Space</kbd>.', check: () => !!app.flags.played, doIt: () => ops.togglePlay() },
    ],
  },
  {
    id: 'export', group: 'Challenges', emoji: '📦', title: 'Take it to real Blender', time: '2 min',
    blurb: 'Export your rig and animation as glTF and open it in Blender with File > Import.',
    intro: 'Everything you make here can go to Blender: the mesh, the bones, the weights and your keyframes travel in a <b>.glb</b> file.',
    outro: 'In Blender: File > Import > glTF 2.0 and pick rig-dojo.glb. Select the armature and press Space in the 3D view: Noodle dances.',
    setup() { const { n, a } = sceneNoodleRigged(); selectOnly(a); app.frameStart = 1; app.frameEnd = 24; a.bones.forEach(b => { b.sel = true; }); ops.setMode('pose', true); [1, 12, 24].forEach((f, i) => { app.frame = f; a.bones.forEach((b, j) => { b.basis.rot = [i === 1 ? 0.45 * (j % 2 ? 1 : -1) : 0, 0, 0]; }); keyTransforms(a, a.bones, f); }); app.frame = 1; void n; },
    steps: [
      { text: 'A little animated Noodle is ready. Use <b>File > Export glTF 2.0 (.glb) for Blender</b> at the top left.', check: () => !!app.flags.exported, doIt: () => emit('do-export') },
    ],
  },
];

export const SANDBOXES = [
  { id: 'sandbox-cube', emoji: '⬜', title: 'Empty sandbox', blurb: 'The default cube. Build anything.', setup() { sceneCube(); } },
  { id: 'sandbox-lofi', emoji: '❄', title: 'Lofi sandbox', blurb: 'Lofi the Yeti with his rig and Mixamo actions to load.', async setup() { const { arm } = await sceneLofi(); selectOnly(arm); } },
  { id: 'sandbox-noodle', emoji: '🐛', title: 'Noodle sandbox', blurb: 'Noodle and a rig, bound with automatic weights.', setup() { const { a } = sceneNoodleRigged(); selectOnly(a); } },
  { id: 'sandbox-clay', emoji: '🟤', title: 'Clay sandbox', blurb: 'A big ball of clay in Sculpt Mode.', setup() { const c = assets.addClay('Clay'); selectOnly(c); ops.setMode('sculpt', true); camera([0, 0, 1.15], 4.2, 0, Math.PI / 2); } },
];

export { worldMatrix, addArmature, getObj, THREE };
