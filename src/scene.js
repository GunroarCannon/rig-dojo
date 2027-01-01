import { app, emit, clearUndo } from './core/app.js';
import { vp } from './render/viewport.js';

const DEFAULT_BRUSH = () => ({
  weight: { radius: 60, strength: 0.6, weight: 1, blend: 'mix', autoNormalize: false, frontOnly: false },
  sculpt: { radius: 70, strength: 0.5, symX: true },
});

/** Empty the scene and put every setting back to its default. */
export function resetScene() {
  for (const m of app.meshes.values()) { try { m.geom.dispose(); } catch { /* ok */ } }
  app.objects = []; app.meshes = new Map();
  app.selected = new Set(); app.activeId = null;
  app.mode = 'object'; app.frame = 1; app.frameStart = 1; app.frameEnd = 96; app.playing = false; app.autoKey = false;
  app.shading = 'solid'; app.xray = false; app.editor = 'timeline';
  app.tool = { object: 'select', pose: 'select', edit: 'select', weight: 'draw', sculpt: 'draw' };
  app.brush = DEFAULT_BRUSH();
  app._lessonData = null;
  vp.isOrtho = false; vp.target.set(0, 0, 0.6); vp.dist = 12; vp.yaw = 0.82; vp.pitch = 1.1;
  clearUndo();
  emit('restored'); emit('mode', 'object'); emit('editor'); emit('changed');
}
