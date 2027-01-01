// Tips & tricks: each one maps to the real Blender key or menu. "Here" notes say when the dojo differs.
import { h } from './ui/widgets.js';
import { showWindow } from './ui/popup.js';

const K = (...k) => k.map(x => `<kbd>${x}</kbd>`).join(' ');
export const TIPS = [
  // Navigation
  ['Navigation', 'Orbit, pan, zoom', K('MMB drag') + ' · ' + K('Shift', 'MMB') + ' · ' + K('Wheel'), 'No middle mouse button? In Blender turn on <b>Edit > Preferences > Input > Emulate 3 Button Mouse</b>, then Alt+left-drag orbits. The dojo does this out of the box.'],
  ['Navigation', 'Laptop without a numpad', K('`'), 'The key left of 1 opens the <b>View pie</b> (front, top, right…). Or turn on <b>Emulate Numpad</b> in Preferences > Input so the top number row works as a numpad.'],
  ['Navigation', 'Front, side and top views', K('Numpad 1') + K('3') + K('7'), 'Add <kbd>Ctrl</kbd> for the opposite side (back, left, bottom). <kbd>Numpad 5</kbd> toggles perspective and orthographic, <kbd>Numpad 9</kbd> flips to the other side.'],
  ['Navigation', 'Find your object again', K('Numpad .') + ' · ' + K('Home'), '<b>View > Frame Selected</b> zooms to what you selected. <b>Home</b> frames everything. Lost? These fix it.'],
  ['Navigation', 'Local view', K('Numpad /'), 'Shows only the selected objects, to work without clutter. Press it again to get everything back.'],
  ['Navigation', 'Shading pie and X-ray', K('Z') + ' · ' + K('Alt', 'Z'), 'Z opens the shading pie: Wireframe, Solid, Material Preview, Rendered. Alt+Z toggles X-Ray so you can see and select through the mesh.'],
  // Transform
  ['Transform', 'Lock to an axis', K('G') + ' then ' + K('X') + '/' + K('Y') + '/' + K('Z'), 'Press the axis again to use the object\'s own (local) axis. <kbd>Shift</kbd>+<kbd>Z</kbd> locks to the plane: moves in X and Y but not Z.'],
  ['Transform', 'Exact numbers', K('R') + K('X') + K('9') + K('0'), 'Type a number while moving, rotating or scaling. G Z 2 moves 2 m up. R X 90 turns 90° around X. Works in the dojo too.'],
  ['Transform', 'Snap and precision', K('Ctrl') + ' · ' + K('Shift'), 'Hold Ctrl while transforming to snap in steps. Hold Shift for slow, precise movement.'],
  ['Transform', 'Trackball rotate', K('R') + K('R'), 'Pressing R twice in Blender switches to trackball rotation: free tumbling in every direction. Handy for posing wrists and heads.'],
  ['Transform', 'Clear transforms', K('Alt', 'G') + K('Alt', 'R') + K('Alt', 'S'), 'Reset location, rotation or scale. In Pose Mode this puts bones back to the rest pose: a quick way to start over.'],
  ['Rigging', 'Apply scale before rigging', K('Ctrl', 'A') + ' > Scale', 'If your mesh or armature is scaled (not 1, 1, 1), apply the scale before parenting. Unapplied scale is behind many weird bends and "Bone Heat Weighting failed" errors.'],
  // Rigging
  ['Rigging', 'Build bones', K('Shift', 'A') + ' > Armature · ' + K('Tab') + ' · ' + K('E'), 'Add an armature, Tab into Edit Mode, select a tip and press E to extrude the next bone. Shift+A in Edit Mode adds a loose bone.'],
  ['Rigging', 'See bones inside the mesh', 'Object Data > Viewport Display > In Front', 'Bones hide inside characters. Tick <b>In Front</b> in the armature\'s Object Data properties. The dojo has a 🦴 In Front button in the header.'],
  ['Rigging', 'Name bones .L and .R', 'F2 to rename', 'Names like <b>Arm.L</b> / <b>Arm.R</b> let Blender mirror bones (Armature > Symmetrize), mirror weights and paste poses flipped. Build one side, symmetrize the other.'],
  ['Rigging', 'X-Axis Mirror', 'Edit Mode > Tool settings > X-Axis Mirror', 'With it on, editing a .L bone edits its .R twin at the same time.'],
  ['Rigging', 'Parent: child first, parent last', K('Ctrl', 'P'), 'Click the child, Shift+click the parent (it becomes active, with a brighter outline), then Ctrl+P. For meshes and armatures pick <b>With Automatic Weights</b>.'],
  ['Rigging', 'Bone parenting in Edit Mode', K('Ctrl', 'P') + ' · ' + K('Alt', 'P'), 'Select the child bone, then the parent, Ctrl+P: <b>Connected</b> (joined at the joint) or <b>Keep Offset</b> (can be apart). Alt+P clears it.'],
  ['Rigging', '"Bone Heat Weighting: failed"', 'Mesh > Clean Up > Merge by Distance', 'Blender shows this when the mesh has overlapping or loose pieces. Merge by Distance in Edit Mode, apply scale, and try again. Or parent with Empty Groups and paint by hand.'],
  ['Rigging', 'Bone roll', K('Ctrl', 'R') + ' · ' + K('Shift', 'N'), 'Roll is how a bone is twisted around its length. Ctrl+R sets it, Shift+N recalculates it for a whole chain, so all the knees or fingers bend the same way.'],
  ['Rigging', 'Control bones shouldn\'t deform', 'Bone > Deform', 'Untick <b>Deform</b> on IK targets, poles and other control bones, so they move the rig without pulling on the skin.'],
  ['Rigging', 'Rest Position', 'Object Data > Pose Position / Rest Position', 'Switch the armature to Rest Position to see it without any pose. Great for checking that the skin is clean before you animate.'],
  // Weight paint
  ['Weight Paint', 'Read the colors', 'Blue 0 → Red 1', 'Blue: this bone has no pull on the vertex. Red: full pull. Green and yellow are in between. Each bone has its own map.'],
  ['Weight Paint', 'Paint the right bone', 'Select armature, then mesh · ' + K('Ctrl', 'Tab') + ' · ' + K('Ctrl', 'LMB'), 'Select the armature first, Shift+select the mesh, switch to Weight Paint. Now Ctrl+click a bone to paint its group, and R rotates it so you can test while you paint.'],
  ['Weight Paint', 'Brush size and strength', K('F') + ' · ' + K('Shift', 'F'), 'F resizes the brush, Shift+F sets strength. Same keys in Sculpt Mode.'],
  ['Weight Paint', 'Erase weights', 'Weight 0, or Blend: Subtract', 'Set the brush Weight to 0 and paint to take influence away. Here you can also hold Ctrl while dragging.'],
  ['Weight Paint', 'Auto Normalize', 'Tool settings > Options > Auto Normalize', 'Keeps a vertex\'s weights for all deform bones adding up to 1, so painting one bone up lowers the others. Great for clean rigs.'],
  ['Weight Paint', 'Blur and Smear', 'Toolbar', 'Blur softens hard edges between weights (smooth bends). Smear drags weights around. Average evens out an area.'],
  ['Weight Paint', 'Mirror your painting', 'Tool > Symmetry: X', 'With X symmetry and .L/.R names, painting the left arm paints the right too.'],
  ['Weight Paint', 'Clean up for games', 'Weights > Limit Total · Normalize All', 'Game engines and glTF use at most 4 bones per vertex. Limit Total (4) and Normalize All make the file export cleanly.'],
  // Animation
  ['Animation', 'Keyframe', K('I') + ' · ' + K('K') + ' · ' + K('Alt', 'I'), 'I inserts a key (Blender 4.1+ keys Location, Rotation and Scale by default). K chooses what to key. Alt+I deletes the key on this frame.'],
  ['Animation', 'Field colors', 'Green · Yellow · Orange', 'A green field is animated, yellow means there\'s a key on this frame, orange means you changed it but didn\'t key it yet (it will snap back when the frame changes).'],
  ['Animation', 'Move through time', K('←') + K('→') + ' · ' + K('↑') + K('↓') + ' · ' + K('Shift', '←'), 'Left/Right steps one frame, Up/Down jumps to the next or previous key, Shift+Left/Right to the start or end. Space plays.'],
  ['Animation', 'Auto Keying', 'The ● record button', 'Every move gets keyed on the current frame. Fast for posing, but watch out: it also keys mistakes.'],
  ['Animation', 'Retime in the Dope Sheet', K('G') + ' · ' + K('S') + ' · ' + K('Shift', 'D'), 'Select keys and G moves them in time, S stretches or squeezes the timing, Shift+D duplicates. Spacing keys out = slower motion.'],
  ['Animation', 'Interpolation and easing', K('T') + ' · ' + K('Ctrl', 'E'), 'T picks Constant (stepped), Linear or Bezier, plus easing types like Bounce and Elastic. Ctrl+E picks ease in, out or both.'],
  ['Animation', 'Sharp bounces', 'Graph Editor > ' + K('V') + ' > Vector', 'At the moment a ball hits the floor the curve should be a sharp V. Select the key and set its handles to Vector.'],
  ['Animation', 'Loop it', 'Graph Editor > Channel > Extrapolation Mode > Make Cyclic', 'Repeats the animation forever (a Cycles modifier). Make the first and last keys match for a seamless loop.'],
  ['Animation', 'Pose tools', K('Ctrl', 'C') + ' · ' + K('Ctrl', 'V') + ' · ' + K('Shift', 'Ctrl', 'V'), 'Copy a pose and paste it, or paste it flipped left↔right. Great for walk cycles.'],
  ['Animation', 'Breakdowns', K('Shift', 'E') + ' · ' + K('Alt', 'E') + ' · ' + K('Ctrl', 'E'), 'In Pose Mode: Breakdowner blends between the poses before and after, Relax eases toward them, Push exaggerates.'],
  ['Animation', 'Motion paths', 'Pose > Motion Paths', 'Draws the line a bone travels. Smooth arcs look natural; wobbly paths show where to fix the timing.'],
  ['Animation', 'Actions and the NLA', 'Dope Sheet > Action Editor', 'Each animation is an Action. Stack and blend them (walk + wave) in the Nonlinear Animation editor.'],
  ['Animation', 'Maximize an editor', K('Ctrl', 'Space'), 'Fills the window with the editor under the mouse. Press again to go back.'],
  // IK
  ['IK', 'Add IK', K('Shift', 'I'), 'In Pose Mode on the shin: To New Empty Object makes a target at the ankle, To Active Bone uses a bone you selected first.'],
  ['IK', 'Chain length', 'Bone Constraints > Chain Length', 'How many bones up the IK bends: 2 for a leg (shin and thigh). 0 goes all the way to the root, which usually bends the spine too.'],
  ['IK', 'Point the knee', 'Pole Target · Pole Angle', 'A Pole Target tells the knee or elbow where to point. If the leg twists, try a Pole Angle of -90° or 90°.'],
  ['IK', 'Pre-bend knees', 'Edit Mode', 'Give knees and elbows a tiny bend in Edit Mode so the IK knows which way to fold.'],
  ['IK', 'Quick IK without constraints', 'Pose Mode > Tool settings > Auto IK', 'Drag a hand with G and the arm follows, no setup. Good for quick posing, not for final rigs.'],
  // Sculpt
  ['Sculpting', 'Brush keys', K('X') + K('C') + K('S') + K('G') + K('I'), 'In Blender 2.8 to 4.2: Draw, Clay Strips, Smooth, Grab, Inflate. Shift+C Crease, P Pinch, Shift+T Flatten, K Snake Hook. Blender 4.3+ moved brushes into an asset shelf.'],
  ['Sculpting', 'Invert and smooth', K('Ctrl') + ' · ' + K('Shift'), 'Hold Ctrl to carve in instead of adding. Hold Shift to smooth with any brush.'],
  ['Sculpting', 'Symmetry', 'Header > X', 'Mirror strokes across X, so faces stay even. Check it before you start.'],
  ['Sculpting', 'More detail', 'Dyntopo · Remesh · Multires', 'Dyntopo (Ctrl+D) adds triangles where you sculpt. Voxel Remesh (Ctrl+R) rebuilds an even mesh. Multiresolution adds levels of detail you can go back to.'],
  ['Sculpting', 'Masks', K('M') + ' · ' + K('Alt', 'M') + ' · ' + K('Ctrl', 'I'), 'Paint a mask to protect areas, Alt+M clears it, Ctrl+I inverts it.'],
  ['Sculpting', 'See the shape better', 'Shading > Lighting: MatCap', 'A clay MatCap shows every bump, like the dojo\'s Sculpt Mode. Also try the Cavity option.'],
  // Workflow
  ['Workflow', 'Search any command', K('F3'), 'Forgot where something is? F3 and type its name.'],
  ['Workflow', 'Undo history', 'Edit > Undo History', 'Jump back several steps at once. Ctrl+Z and Shift+Ctrl+Z step one at a time.'],
  ['Workflow', 'Bring in characters', 'File > Import > glTF 2.0 / FBX', 'Export from the dojo with File > Export glTF, then import in Blender. Mixamo can auto-rig a character from an FBX you upload.'],
  ['Workflow', 'Save and recover', K('Ctrl', 'S') + ' · File > Recover', 'Save often. Blender also keeps Auto Save files you can get back with File > Recover > Auto Save.'],
];

export function openTips() {
  const body = h('div');
  const input = h('input', { class: 'tips-search', placeholder: 'Search tips: "weights", "IK", "Ctrl P"…' });
  input.addEventListener('keydown', (e) => e.stopPropagation());
  const cats = [...new Set(TIPS.map(t => t[0]))];
  let cat = null;
  const catBar = h('div', { class: 'tip-cats' });
  const grid = h('div', { class: 'tip-grid' });
  const render = () => {
    catBar.innerHTML = '';
    for (const c of [null, ...cats]) catBar.appendChild(h('button', { class: 'mini' + (cat === c ? ' on' : ''), onclick: () => { cat = c; render(); } }, c || 'All'));
    grid.innerHTML = '';
    const q = input.value.toLowerCase();
    for (const [c, title, keys, text] of TIPS) {
      if (cat && c !== cat) continue;
      if (q && !(title + keys + text + c).toLowerCase().replace(/<[^>]+>/g, '').includes(q)) continue;
      grid.appendChild(h('div', { class: 'tip' }, h('h4', {}, title, h('span', { class: 'cat' }, c)), h('div', { class: 'keys', html: keys }), h('p', { html: text })));
    }
    if (!grid.children.length) grid.appendChild(h('p', { class: 'dim' }, 'No tips match that.'));
  };
  input.addEventListener('input', render);
  body.append(input, catBar, grid);
  render();
  showWindow('💡 Tips &amp; tricks', body, { wide: true });
  setTimeout(() => input.focus(), 30);
}

export function openShortcuts() {
  const rows = [
    ['Everywhere', [['Undo / Redo', 'Ctrl Z / Shift Ctrl Z'], ['Play / stop', 'Space'], ['Frame ← →, keys ↑ ↓', 'Arrows'], ['Views', 'Numpad 1 3 7, ` pie'], ['Frame all / selected', 'Home / Numpad .'], ['Shading pie / X-ray', 'Z / Alt Z'], ['Sidebar / toolbar', 'N / T'], ['Rename', 'F2']]],
    ['Object Mode', [['Add', 'Shift A'], ['Move, rotate, scale', 'G R S'], ['Duplicate', 'Shift D'], ['Delete', 'X'], ['Parent / clear', 'Ctrl P / Alt P'], ['Select all / none', 'A / Alt A'], ['Keyframe', 'I'], ['Edit / Pose / Weight Paint', 'Tab / Ctrl Tab']]],
    ['Edit Mode (bones)', [['Extrude', 'E'], ['Add bone', 'Shift A'], ['Make parent', 'Ctrl P'], ['Delete', 'X']]],
    ['Pose Mode', [['Rotate / clear', 'R / Alt R'], ['Key / delete key', 'I / Alt I'], ['Keying menu', 'K'], ['Add IK / clear', 'Shift I / Ctrl Alt I'], ['Copy / paste / flipped', 'Ctrl C / Ctrl V / Shift Ctrl V']]],
    ['Weight Paint & Sculpt', [['Brush radius / strength', 'F / Shift F'], ['Pick bone (weight)', 'Ctrl click'], ['Invert / smooth (sculpt)', 'Ctrl / Shift'], ['Brushes (sculpt)', 'X C S G I, Shift C, P, Shift T']]],
    ['Dope Sheet & Graph (hover)', [['Move / delete / duplicate keys', 'G / X / Shift D'], ['Interpolation / easing', 'T / Ctrl E'], ['View all', 'Home']]],
  ];
  const body = h('div', { class: 'tip-grid' });
  for (const [t, list] of rows) body.appendChild(h('div', { class: 'tip' }, h('h4', {}, t), ...list.map(([a, b]) => h('div', { style: 'display:flex;justify-content:space-between;gap:10px;font-size:12.5px;padding:2px 0' }, h('span', { class: 'dim' }, a), h('span', {}, b)))));
  showWindow('⌨ Keyboard shortcuts', body, { wide: true });
}
