// The Properties editor (right side), with Blender's tabs: Tool, Object, Modifiers, Data, Bone, Bone Constraints, Scene.
import { app, active, getObj, on, emit, flag, checkpoint, toast, snapshot, commitSnapshot } from '../core/app.js';
import { activeBone, boneLen, restMats, evalPose } from '../core/armature.js';
import { meshData, ensureGroup, autoWeights } from '../core/weights.js';
import { keyState, insertKey, findCurve } from '../core/anim.js';
import { h, numField, row, vec, check, panel, select, draggingField } from './widgets.js';
import * as ops from '../ops.js';
import { CLIPS, bakeClip } from '../assets.js';

let root, tabsEl, body, tab = 'object', userTab = false, lastActive = null;
const TABS = [
  ['tool', '🛠', 'Active Tool and brush settings'], ['object', '▣', 'Object'], ['modifiers', '🔧', 'Modifiers'],
  ['data', '◈', 'Object Data (mesh vertex groups / armature)'], ['bone', '🦴', 'Bone'], ['constraints', '⛓', 'Bone Constraints'], ['scene', '🎬', 'Scene and animation'],
];

export function initProperties(el) {
  root = el;
  tabsEl = h('div', { class: 'p-tabs' }); body = h('div', { class: 'p-body' });
  root.append(tabsEl, body);
  let t = 0;
  const later = () => { if (t) return; t = setTimeout(() => { t = 0; if (!draggingField) render(); }, 60); };
  on('changed', later); on('frame', later); on('mode', () => { autoTab(); later(); }); on('brush', later); on('restored', later);
  render();
}
export function setTab(t) { tab = t; userTab = true; render(); flag('props-tab-' + t); }
function autoTab() {
  if (app.mode === 'weight' || app.mode === 'sculpt') tab = 'tool';
  else if (app.mode === 'pose' || app.mode === 'edit') { if (tab !== 'constraints') tab = 'bone'; }
  else if (tab === 'tool' || tab === 'bone' || tab === 'constraints') tab = 'object';
}
function available() {
  const a = active();
  const list = ['tool', 'scene'];
  if (a) list.push('object', 'data');
  if (a?.type === 'mesh') list.push('modifiers');
  if (a?.type === 'armature') list.push('bone', 'constraints');
  return list;
}

export function render() {
  const av = available();
  if (app.activeId !== lastActive) { lastActive = app.activeId; if (!userTab || !av.includes(tab)) { userTab = false; autoTab(); if (!av.includes(tab) || tab === 'scene') tab = av.includes('bone') && (app.mode === 'pose' || app.mode === 'edit') ? 'bone' : av.includes('object') ? 'object' : 'scene'; } } if (!av.includes(tab)) tab = av.includes('object') ? 'object' : 'scene';
  tabsEl.innerHTML = '';
  for (const [id, icon, title] of TABS) {
    if (!av.includes(id)) continue;
    const b = h('button', { class: 'p-tab' + (tab === id ? ' active' : ''), title, onclick: () => setTab(id), 'data-tab': id }, icon);
    tabsEl.appendChild(b);
  }
  body.innerHTML = '';
  const a = active();
  const fn = { tool: toolTab, object: objectTab, modifiers: modTab, data: dataTab, bone: boneTab, constraints: conTab, scene: sceneTab }[tab];
  try { fn(a); } catch (e) { console.error(e); body.appendChild(h('div', { class: 'p-help' }, 'Oops: ' + e.message)); }
}

const title = (icon, text) => body.appendChild(h('div', { class: 'p-title' }, icon + ' ', text));
const help = (html) => h('div', { class: 'p-help', html });

// ---------------------------------------------------------------- tool
function toolTab(a) {
  if (app.mode === 'weight') {
    title('🖌', 'Weight Paint brush');
    const B = app.brush.weight;
    const tools = [['draw', 'Draw'], ['blur', 'Blur'], ['average', 'Average'], ['sample', 'Sample Weight']];
    body.appendChild(h('div', { class: 'seg', style: 'margin-bottom:8px;flex-wrap:wrap' }, ...tools.map(([id, label]) => h('button', { class: 'mini' + (app.tool.weight === id ? ' on' : ''), onclick: () => { app.tool.weight = id; flag('weight-tool-' + id); emit('changed'); } }, label))));
    body.appendChild(panel('Brush Settings', true,
      row('Weight', numField({ get: () => B.weight, set: (v) => { B.weight = v; emit('brush'); if (v < 0.05) flag('weight-zero'); }, min: 0, max: 1, step: 0.005, slider: true })),
      row('Radius', numField({ get: () => B.radius, set: (v) => { B.radius = v; emit('brush'); }, min: 4, max: 400, step: 1, digits: 0 })),
      row('Strength', numField({ get: () => B.strength, set: (v) => { B.strength = v; emit('brush'); }, min: 0, max: 1, step: 0.005, slider: true })),
      row('Blend', select([['mix', 'Mix'], ['add', 'Add'], ['subtract', 'Subtract']], B.blend, (v) => { B.blend = v; flag('blend-' + v); })),
      row('', check('Auto Normalize', () => B.autoNormalize, (v) => { B.autoNormalize = v; flag('auto-normalize'); })),
      row('', check('Front Faces Only', () => B.frontOnly, (v) => { B.frontOnly = v; })),
      help('<kbd>F</kbd> resize · <kbd>Shift</kbd>+<kbd>F</kbd> strength · <kbd>Ctrl</kbd>+click a bone to paint its group · <kbd>Ctrl</kbd>+drag erases here (in Blender, set Weight to 0 or Blend to Subtract) · <kbd>R</kbd> bends the selected bone to test.'),
    ));
    if (a?.type === 'mesh') body.appendChild(groupsPanel(a, true));
    return;
  }
  if (app.mode === 'sculpt') {
    title('🖌', 'Sculpt brush');
    const B = app.brush.sculpt;
    const tools = [['draw', 'Draw', 'X'], ['clay', 'Clay Strips', 'C'], ['smooth', 'Smooth', 'S'], ['grab', 'Grab', 'G'], ['inflate', 'Inflate', 'I'], ['crease', 'Crease', '⇧C'], ['pinch', 'Pinch', 'P'], ['flatten', 'Flatten', '⇧T']];
    body.appendChild(h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:3px;margin-bottom:8px' }, ...tools.map(([id, label, sc]) => h('button', { class: 'mini' + (app.tool.sculpt === id ? ' on' : ''), onclick: () => { app.tool.sculpt = id; flag('sculpt-tool-' + id); emit('changed'); } }, `${label} `, h('span', { class: 'dim' }, sc)))));
    body.appendChild(panel('Brush Settings', true,
      row('Radius', numField({ get: () => B.radius, set: (v) => { B.radius = v; emit('brush'); }, min: 4, max: 400, step: 1, digits: 0 })),
      row('Strength', numField({ get: () => B.strength, set: (v) => { B.strength = v; emit('brush'); }, min: 0, max: 1, step: 0.005, slider: true })),
      row('', check('Symmetry X', () => B.symX, (v) => { B.symX = v; flag('sym-' + v); })),
      help('<kbd>Ctrl</kbd> while drawing carves in instead of out · hold <kbd>Shift</kbd> to smooth · <kbd>F</kbd> radius, <kbd>Shift</kbd>+<kbd>F</kbd> strength.'),
    ));
    return;
  }
  title('🛠', 'Active tool');
  body.appendChild(help({
    object: 'Click to select, <kbd>Shift</kbd>+click to add to the selection. <kbd>G</kbd> move, <kbd>R</kbd> rotate, <kbd>S</kbd> scale. <kbd>Shift</kbd>+<kbd>A</kbd> adds things.',
    edit: 'Click bones or their round joints. <kbd>E</kbd> extrudes a new bone from a selected tip. <kbd>Shift</kbd>+<kbd>A</kbd> adds a loose bone. <kbd>Ctrl</kbd>+<kbd>P</kbd> makes a parent.',
    pose: 'Click a bone, <kbd>R</kbd> to rotate it, <kbd>I</kbd> to keyframe. <kbd>Alt</kbd>+<kbd>R</kbd> resets rotation. <kbd>Shift</kbd>+<kbd>I</kbd> adds IK.',
  }[app.mode] || ''));
}

// ---------------------------------------------------------------- object
function keyedField(o, bone, prop, i, label, unit) {
  const tgt = () => bone ? o.bones.find(b => b.name === bone).basis : o;
  let snap = null;
  return numField({
    label, unit, get: () => tgt()[prop][i],
    set: (v, final) => {
      if (!snap) snap = JSON.stringify(tgt()[prop]);
      if (final) { const nv = v; const old = JSON.parse(snap); snap = null; tgt()[prop][i] = old[i]; checkpoint('Change ' + prop, () => { tgt()[prop][i] = nv; if (app.autoKey) insertKey(o, bone, prop, i, app.frame, nv); }); }
      else { tgt()[prop][i] = v; emit('changed'); }
    },
    default: prop === 'scl' ? 1 : 0,
    keyState: () => keyState(o, bone, prop, i),
    onKey: () => { checkpoint('Insert keyframe', () => insertKey(o, bone, prop, i, app.frame, tgt()[prop][i])); flag('keyed'); flag('keyed-field'); toast('Keyed ' + label.trim()); },
    onClearKey: () => { const fc = findCurve(o, bone, prop, i); if (fc) checkpoint('Delete key', () => { fc.keys = fc.keys.filter(k => Math.abs(k.f - app.frame) > 1e-3); }); },
  });
}
function transformPanel(o, bone = null) {
  const L = ['X', 'Y', 'Z'];
  const con = bone && o.bones.find(b => b.name === bone)?.connected;
  return panel('Transform', true,
    row('Location', vec(L.map((x, i) => keyedField(o, bone, 'loc', i, x, 'm')))),
    con ? help('Connected bones can\'t move, only rotate.') : null,
    row('Rotation', vec(L.map((x, i) => keyedField(o, bone, 'rot', i, x, 'deg')))),
    row('Mode', h('span', { class: 'dim' }, 'XYZ Euler')),
    row('Scale', vec(L.map((x, i) => keyedField(o, bone, 'scl', i, x, '')))),
    help('Green = animated, yellow = there is a key on this frame, like in Blender. Right-click a field, or hover it and press <kbd>I</kbd>, to key just that value.'),
  );
}
function objectTab(a) {
  if (!a) return;
  title({ mesh: '▲', armature: '🦴', empty: '✛' }[a.type], a.name);
  const nameIn = h('input', { class: 'txt', value: a.name });
  nameIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') nameIn.blur(); });
  nameIn.addEventListener('change', () => { checkpoint('Rename', () => { a.name = nameIn.value.trim() || a.name; }); flag('renamed'); });
  body.appendChild(row('Name', nameIn));
  body.appendChild(transformPanel(a));
  const p = a.parent && getObj(a.parent);
  body.appendChild(panel('Relations', true,
    row('Parent', h('span', {}, p ? p.name : '—')),
    p ? h('button', { class: 'btn', onclick: () => ops.clearParentSel() }, 'Clear Parent (Alt P)') : help('To parent: click the child, <kbd>Shift</kbd>+click the parent, press <kbd>Ctrl</kbd>+<kbd>P</kbd>.'),
  ));
  if (a.type === 'empty') body.appendChild(panel('Empty', true,
    row('Display', select([['plain', 'Plain Axes'], ['sphere', 'Sphere'], ['cube', 'Cube']], a.display, (v) => checkpoint('Display', () => { a.display = v; }))),
    row('Size', numField({ get: () => a.size, set: (v, f) => { a.size = Math.max(0.01, v); emit('changed'); }, step: 0.005, unit: 'm' })),
  ));
  body.appendChild(panel('Visibility', false, row('', check('Show in viewport', () => a.visible !== false, (v) => { a.visible = v; emit('changed'); }))));
}

// ---------------------------------------------------------------- modifiers
function modTab(a) {
  title('🔧', 'Modifiers');
  if (a.type !== 'mesh') return body.appendChild(help('Modifiers are for meshes.'));
  const arms = app.objects.filter(o => o.type === 'armature');
  if (a.armMod) {
    const arm = getObj(a.armMod);
    body.appendChild(panel('🦴 Armature', true,
      row('Object', select([['', '—'], ...arms.map(o => [o.id, o.name])], a.armMod, (v) => { checkpoint('Armature', () => { a.armMod = v || null; }); })),
      row('Bind To', h('span', { class: 'dim' }, 'Vertex Groups')),
      help(`This modifier lets <b>${arm?.name || '?'}</b> bend the mesh. Each vertex follows the bones named by its vertex groups, as much as their weights say.`),
      h('button', { class: 'btn', onclick: () => checkpoint('Remove modifier', () => { a.armMod = null; }) }, 'Remove'),
    ));
  } else {
    body.appendChild(help('No modifiers. Parenting to an armature with <kbd>Ctrl</kbd>+<kbd>P</kbd> adds an Armature modifier for you, or add one here.'));
    if (arms.length) body.appendChild(h('button', { class: 'btn', onclick: () => checkpoint('Add modifier', () => { a.armMod = arms[0].id; }) }, '+ Add Armature modifier'));
  }
}

// ---------------------------------------------------------------- data
function groupsPanel(a, open) {
  const m = meshData(a);
  const list = h('div', { class: 'list' });
  if (!m.groupOrder.length) list.appendChild(h('div', { class: 'li dim' }, 'No vertex groups yet'));
  for (const name of m.groupOrder) {
    const W = m.groups.get(name); let c = 0; for (let i = 0; i < W.length; i++) if (W[i] > 0.001) c++;
    list.appendChild(h('div', { class: 'li' + (a.activeGroup === name ? ' on' : ''), onclick: () => {
      a.activeGroup = name; m.dirtyColors = true; flag('group-picked');
      const arm = a.armMod && getObj(a.armMod); if (arm?.bones.some(b => b.name === name)) { for (const b of arm.bones) b.sel = b.name === name; arm.activeBone = name; }
      emit('changed');
    } }, h('span', {}, name), h('span', { class: 'dim' }, c + ' verts')));
  }
  return panel('Vertex Groups', open, list,
    help('A vertex group is a list of vertices with a weight from 0 (blue) to 1 (red). The Armature modifier uses the group with the same name as a bone.'),
    a.armMod ? h('button', { class: 'btn', style: 'margin-top:4px', onclick: () => { const arm = getObj(a.armMod); checkpoint('Automatic weights', () => autoWeights(a, arm), { meshes: [a.id] }); toast('Recomputed automatic weights'); } }, 'Redo Automatic Weights') : null,
  );
}
function dataTab(a) {
  if (a.type === 'mesh') {
    const m = meshData(a);
    title('▲', 'Mesh data');
    body.appendChild(help(`${m.geom.attributes.position.count.toLocaleString()} vertices · ${(m.geom.index ? m.geom.index.count / 3 : m.geom.attributes.position.count / 3).toLocaleString()} triangles`));
    body.appendChild(groupsPanel(a, true));
    body.appendChild(panel('Viewport display', false, row('', check('Smooth shading', () => a.smooth, (v) => { a.smooth = v; emit('changed'); }))));
    return;
  }
  if (a.type === 'armature') {
    title('🦴', 'Armature data');
    body.appendChild(panel('Skeleton', true,
      row('Position', h('div', { class: 'seg' },
        h('button', { class: 'mini' + (!a.restPosition ? ' on' : ''), onclick: () => { a.restPosition = false; flag('pose-position'); emit('changed'); } }, 'Pose Position'),
        h('button', { class: 'mini' + (a.restPosition ? ' on' : ''), onclick: () => { a.restPosition = true; flag('rest-position'); emit('changed'); } }, 'Rest Position'))),
      help('Rest Position shows the bones (and mesh) without any pose, the way they were built in Edit Mode.'),
      help(`${a.bones.length} bones`),
    ));
    body.appendChild(panel('Viewport Display', true,
      row('Display As', select([['octahedral', 'Octahedral'], ['stick', 'Stick']], a.display, (v) => { a.display = v; flag('bone-display-' + v); emit('changed'); })),
      row('', check('Names', () => a.showNames, (v) => { a.showNames = v; flag('show-names'); emit('changed'); })),
      row('', check('In Front', () => a.inFront, (v) => { a.inFront = v; flag('in-front-' + (v ? 'on' : 'off')); emit('changed'); })),
      help('<b>In Front</b> draws the bones over the mesh so you can see and click them inside a character.'),
    ));
    if (a.clipSource) {
      const s = select(CLIPS.map(([id, label]) => [id, label]), a.clipChoice || CLIPS[0][0], (v) => { a.clipChoice = v; }); s.id = 'clip-select';
      body.appendChild(panel('Mixamo actions (from Lofi Samurai)', true,
        help('These characters came with motion-capture style animations. Load one to see what they look like as keyframes: one key on every frame.'),
        row('Action', s),
        h('button', { class: 'btn blue wide', id: 'btn-load-action', onclick: async () => {
          const snap = snapshot({ force: true });
          a.clipChoice = s.value; const n = await bakeClip(a, s.value, app.frameStart);
          app.frameEnd = app.frameStart + n; commitSnapshot('Load action', snap);
          ops.setFrame(app.frameStart, { force: true }); flag('clip-loaded'); emit('changed');
          toast(`Loaded ${n} frames of keys. Press <kbd>Space</kbd> to play.`, 'good');
        } }, 'Load action as keyframes'),
      ));
    }
  } else { title('✛', 'Empty'); body.appendChild(help('Empties are handles: IK targets, pivots, things to parent to.')); }
}

// ---------------------------------------------------------------- bone
function boneTab(a) {
  const b = activeBone(a);
  if (!b) { title('🦴', 'Bone'); return body.appendChild(help('Click a bone in Pose or Edit Mode.')); }
  title('🦴', b.name);
  const nameIn = h('input', { class: 'txt', value: b.name });
  nameIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') nameIn.blur(); });
  nameIn.addEventListener('change', () => { ops.renameActive(nameIn.value); });
  body.appendChild(row('Name', nameIn));
  if (app.mode === 'edit') {
    const L = ['X', 'Y', 'Z'];
    const pf = (end, i) => numField({ label: L[i], unit: 'm', get: () => b[end][i], set: (v, final) => { b[end][i] = v; emit('changed'); if (final) checkpoint('Edit bone', () => {}); } });
    body.appendChild(panel('Transform (Edit)', true,
      row('Head', vec([0, 1, 2].map(i => pf('head', i)))), row('Tail', vec([0, 1, 2].map(i => pf('tail', i)))),
      row('Roll', numField({ unit: 'deg', get: () => b.roll, set: (v) => { b.roll = v; emit('changed'); } })),
      row('Length', h('span', {}, boneLen(b).toFixed(3) + ' m')),
    ));
  } else {
    body.appendChild(transformPanel(a, b.name));
  }
  const parents = [['', '—'], ...a.bones.filter(x => x !== b).map(x => [x.name, x.name])];
  body.appendChild(panel('Relations', true,
    row('Parent', select(parents, b.parent || '', (v) => checkpoint('Bone parent', () => { b.parent = v || null; if (!v) b.connected = false; }))),
    row('', check('Connected', () => b.connected, (v) => checkpoint('Connected', () => { b.connected = v; const p = a.bones.find(x => x.name === b.parent); if (v && p) b.head = p.tail.slice(); }))),
  ));
  body.appendChild(panel('Deform', true,
    row('', check('Deform', () => b.deform, (v) => { checkpoint('Deform', () => { b.deform = v; }); for (const o of app.objects) if (o.armMod === a.id) meshData(o).dirtySkin = true; flag('deform-' + v); })),
    help('Turn Deform off for control bones (like IK targets) that should never bend the mesh.'),
    row('Envelope', numField({ get: () => b.envelope, set: (v) => { b.envelope = Math.max(0.01, v); emit('changed'); }, step: 0.005 })),
  ));
}

// ---------------------------------------------------------------- constraints
function conTab(a) {
  const b = activeBone(a);
  title('⛓', 'Bone Constraints');
  if (!b) return body.appendChild(help('Select a bone in Pose Mode.'));
  body.appendChild(help(`On <b>${b.name}</b>`));
  const targets = [['', '—'], ...app.objects.filter(o => o.type === 'empty' || o.type === 'mesh').map(o => [o.id, o.name])];
  for (const c of b.constraints) {
    if (c.type !== 'IK') continue;
    body.appendChild(panel('Inverse Kinematics', true,
      row('', check('Enabled', () => c.enabled !== false, (v) => checkpoint('IK', () => { c.enabled = v; }))),
      row('Target', select(targets, c.target || '', (v) => checkpoint('IK target', () => { c.target = v || null; }))),
      row('Pole Target', select(targets, c.pole || '', (v) => checkpoint('IK pole', () => { c.pole = v || null; flag('pole-set'); }))),
      c.pole ? row('Pole Angle', numField({ unit: 'deg', get: () => c.poleAngle || 0, set: (v, f) => { c.poleAngle = v; emit('changed'); if (f) flag('pole-angle'); } })) : null,
      row('Chain Length', numField({ get: () => c.chain, set: (v, f) => { c.chain = Math.max(0, Math.round(v)); emit('changed'); if (f) flag('chain-' + c.chain); }, step: 0.05, digits: 0, min: 0, max: 20 })),
      row('Influence', numField({ get: () => c.influence ?? 1, set: (v) => { c.influence = v; emit('changed'); }, min: 0, max: 1, step: 0.005, slider: true })),
      help('<b>Chain Length</b> is how many bones up the IK may bend (2 = shin and thigh). 0 means all the way to the root.'),
      h('button', { class: 'btn', onclick: () => checkpoint('Remove IK', () => { b.constraints = b.constraints.filter(x => x !== c); }) }, 'Remove'),
    ));
  }
  if (!b.constraints.length) {
    body.appendChild(help('No constraints. <kbd>Shift</kbd>+<kbd>I</kbd> in Pose Mode adds an IK constraint with a new target.'));
    body.appendChild(h('button', { class: 'btn blue', onclick: () => { if (app.mode !== 'pose') ops.setMode('pose'); ops.addIK(); } }, '+ Add Inverse Kinematics'));
  }
}

// ---------------------------------------------------------------- scene
function sceneTab() {
  title('🎬', 'Scene');
  body.appendChild(panel('Frame range', true,
    row('Start', numField({ get: () => app.frameStart, set: (v) => { app.frameStart = Math.round(v); emit('changed'); }, step: 0.2, digits: 0 })),
    row('End', numField({ get: () => app.frameEnd, set: (v) => { app.frameEnd = Math.max(app.frameStart + 1, Math.round(v)); emit('changed'); }, step: 0.2, digits: 0 })),
    row('Frame rate', select([[24, '24 fps'], [25, '25 fps'], [30, '30 fps'], [60, '60 fps']].map(([v, l]) => [String(v), l]), String(app.fps), (v) => { app.fps = +v; emit('changed'); })),
    row('', check('Auto Keying', () => app.autoKey, (v) => { app.autoKey = v; flag('autokey-' + v); emit('changed'); })),
    help('Blender plays 24 frames every second by default. With Auto Keying on, every move you make is keyed on the current frame.'),
  ));
}

export { evalPose, restMats, ensureGroup };
