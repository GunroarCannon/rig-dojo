import './style.css';
import { app, on, emit, toast } from './core/app.js';
import './core/objects.js';
import { initViewport, renderNow, vp } from './render/viewport.js';
import { initInput, updateBrushCursor } from './tools/input.js';
import { initProperties } from './ui/properties.js';
import { initOutliner } from './ui/outliner.js';
import { initTimeline, keyPagePos } from './ui/timeline.js';
import { initTopbar, initViewportHeader, initToolbar, initOverlayText, initNavGizmo, initNPanel, initStatusbar, initKeypad, initSplitters } from './ui/shell.js';
import { initTutor, openHome, startLesson, progress, lessonState } from './lessons/tutor.js';
import { toScreen, pickSurface, pickMeshAt } from './render/viewport.js';
import { worldMatrix } from './core/objects.js';
import { evalPose, headOf, tailOf } from './core/armature.js';
import { deformedPositions, meshData } from './core/weights.js';
import * as THREE from 'three';
import { openTips, openShortcuts } from './tips.js';
import { saveProject, openProject, exportGLB } from './io.js';
import { showWindow } from './ui/popup.js';
import { h } from './ui/widgets.js';
import { applyAnimation } from './core/anim.js';
import { resetScene } from './scene.js';
import * as assets from './assets.js';
import * as ops from './ops.js';

app.sound = (() => { try { return localStorage.getItem('rigdojo.sound') !== '0'; } catch { return true; } })();

function about() {
  showWindow('About Rig Dojo', h('div', { html: `
    <p>Rig Dojo is a free practice studio for learning <b>rigging, weight painting, animation and sculpting</b> the way <a href="https://www.blender.org" target="_blank" rel="noopener" style="color:#8ab4ff">Blender</a> does them. Same shortcuts, same ideas, so what you learn here works there.</p>
    <p>It's a fan-made learning tool, not made by or connected to the Blender Foundation.</p>
    <p><b>Characters:</b> the Lofi Samurai fighters (Lofi the Yeti, Blub, Bear), rigged and animated with Adobe Mixamo. Props made with Meshy. Everything else is built in code.</p>
    <p><b>Made with</b> three.js. Source code and credits are in the project's repository.</p>` }));
}

function init() {
  initViewport(document.getElementById('vp-canvas'));
  initInput(document.getElementById('vp-canvas'));
  initTopbar({
    onLessons: openHome, onTips: openTips, onShortcuts: openShortcuts, onAbout: about,
    onNew: () => { resetScene(); const c = assets.addPrimitive('cube'); app.selected = new Set([c.id]); app.activeId = c.id; emit('changed'); },
    onSave: saveProject, onOpen: openProject, onExport: exportGLB,
  });
  on('do-export', exportGLB);
  initViewportHeader(); initToolbar(); initOverlayText(); initNavGizmo(); initNPanel(); initStatusbar(); initKeypad(); initSplitters();
  initOutliner(document.getElementById('outliner'));
  initProperties(document.getElementById('props'));
  initTimeline(document.getElementById('ed-header'), document.getElementById('ed-canvas'));
  initTutor(document.getElementById('tutor'));
  on('brush', updateBrushCursor);

  // default scene: Blender's famous cube
  resetScene();
  const c = assets.addPrimitive('cube'); app.selected = new Set([c.id]); app.activeId = c.id;
  emit('changed');

  // render loop with playback
  let last = performance.now();
  const loop = (t) => {
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    if (app.playing) {
      app._acc = (app._acc || 0) + dt * app.fps;
      const steps = Math.floor(app._acc);
      if (steps > 0) {
        app._acc -= steps;
        let f = app.frame + (app.playing === 'rev' ? -steps : steps);
        const len = app.frameEnd - app.frameStart + 1;
        if (f > app.frameEnd) f = app.frameStart + ((f - app.frameStart) % len);
        if (f < app.frameStart) f = app.frameEnd - ((app.frameStart - f - 1) % len);
        app.frame = f; applyAnimation(f); emit('frame'); vp.dirty = true;
      }
    }
    if (vp.dirty || app.playing) renderNow();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  // first visit: open the lessons; ?lesson=id opens one directly
  const q = new URLSearchParams(location.search);
  if (q.get('lesson')) startLesson(q.get('lesson'));
  else if (!q.has('nohome')) openHome();
  // hooks for the automated tests (tests/*.cjs)
  const screenOf = (name, bone, where = 0.5) => {
    const o = app.objects.find(x => x.name === name); if (!o) return null;
    const r = document.getElementById('vp-canvas').getBoundingClientRect();
    let p;
    if (bone) { const pose = vp.poses.get(o.id) || evalPose(o); const b = o.bones.find(x => x.name === bone); const M = pose.get(bone); p = headOf(M).lerp(tailOf(M, b), where).applyMatrix4(worldMatrix(o)); }
    else if (o.type === 'mesh') { const n = vp.nodes.get(o.id); p = new THREE.Box3().setFromObject(n.mesh).getCenter(new THREE.Vector3()); }
    else p = new THREE.Vector3().setFromMatrixPosition(worldMatrix(o));
    const s = toScreen(p); return { x: r.left + s.x, y: r.top + s.y };
  };
  const worldToPage = (x, y, z) => { const r = document.getElementById('vp-canvas').getBoundingClientRect(); const s = toScreen(new THREE.Vector3(x, y, z)); return { x: r.left + s.x, y: r.top + s.y }; };
  const vertsScreen = (name, idx) => { const o = app.objects.find(x => x.name === name); const P = deformedPositions(o); return idx.map(i => worldToPage(P[i * 3], P[i * 3 + 1], P[i * 3 + 2])); };
  const groupAvg = (name, group, idx) => { const o = app.objects.find(x => x.name === name); const g = meshData(o).groups.get(group); let s = 0; for (const i of idx) s += g[i]; return s / idx.length; };
  window.__rigdojo = { app, ops, vp, startLesson, assets, progress, lessonState, screenOf, worldToPage, vertsScreen, groupAvg, pickSurface, pickMeshAt, edKeyPos: keyPagePos };
  void toast;
}
function startupFailed(err) {
  console.error(err);
  const webgl = /webgl|context/i.test(String(err && err.message));
  const box = document.createElement('div');
  box.id = 'startup-error';
  box.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;background:#1d1d1d;color:#ddd;font:15px/1.5 system-ui,sans-serif;z-index:9999;padding:24px';
  const card = document.createElement('div');
  card.style.cssText = 'max-width:460px;background:#2b2b2b;border:1px solid #444;border-radius:8px;padding:20px 24px';
  const h = document.createElement('h2'); h.textContent = 'Rig Dojo could not start'; h.style.cssText = 'margin:0 0 8px;color:#e8863a;font-size:20px';
  const p = document.createElement('p'); p.style.margin = '0 0 10px';
  p.textContent = webgl
    ? 'This browser has 3D graphics (WebGL) turned off or unavailable. Try Chrome, Edge or Firefox with hardware acceleration on, or another device.'
    : 'Something went wrong while loading. Reloading the page usually fixes it.';
  const d = document.createElement('p'); d.style.cssText = 'margin:0;color:#999;font-size:13px'; d.textContent = 'Details: ' + (err && err.message || err);
  card.append(h, p, d); box.append(card); document.body.append(box);
}
try { init(); } catch (err) { startupFailed(err); }
