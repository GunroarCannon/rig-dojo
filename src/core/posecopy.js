// Ctrl+C / Ctrl+V / Shift+Ctrl+V in Pose Mode: copy a pose, paste it, or paste it mirrored left↔right.
import { app, toast, flag, checkpoint, emit } from './app.js';
import { flipName } from './armature.js';
import { keyTransforms } from './anim.js';

let clip = null;
export function copyPose(arm) {
  if (!arm || arm.type !== 'armature') return;
  const sel = arm.bones.filter(b => b.sel);
  if (!sel.length) return toast('Select bones to copy their pose', 'warn');
  clip = sel.map(b => [b.name, JSON.parse(JSON.stringify(b.basis))]);
  toast(`Copied the pose of ${sel.length} bone${sel.length > 1 ? 's' : ''}`);
  flag('pose-copied');
}
export function pastePose(arm, flipped) {
  if (!arm || !clip) return toast('Copy a pose first (<kbd>Ctrl</kbd>+<kbd>C</kbd>)', 'warn');
  const touched = [];
  checkpoint(flipped ? 'Paste pose flipped' : 'Paste pose', () => {
    for (const [name, basis] of clip) {
      const target = flipped ? (flipName(name) || name) : name;
      const b = arm.bones.find(x => x.name === target); if (!b) continue;
      const v = JSON.parse(JSON.stringify(basis));
      if (flipped) { v.loc[0] = -v.loc[0]; v.rot[1] = -v.rot[1]; v.rot[2] = -v.rot[2]; }
      b.basis = v; touched.push(b);
    }
    if (app.autoKey && touched.length) keyTransforms(arm, touched, app.frame);
  });
  toast(flipped ? 'Pasted the mirrored pose (left ↔ right)' : 'Pasted pose');
  flag(flipped ? 'pose-pasted-flipped' : 'pose-pasted');
  emit('changed');
}
