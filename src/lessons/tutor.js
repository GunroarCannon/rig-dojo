// Runs a lesson: sets up the scene, shows the steps on the left, watches the scene and moves on when each step is done.
import { app, on, emit, blip, toast, clearUndo } from '../core/app.js';
import { LESSONS, SANDBOXES } from './lessons.js';
import { h } from '../ui/widgets.js';
import { showWindow, closeWindow } from '../ui/popup.js';
import { resetScene } from '../scene.js';
import { setWorkspace } from '../ui/shell.js';

const KEY = 'rigdojo.progress';
export const progress = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || { done: [], xp: 0 }; } catch { return { done: [], xp: 0 }; } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch {} };

let panel, run = null, timer = 0;
export const lessonState = () => run ? { id: run.L.id, step: run.step, of: run.L.steps.length, done: run.done } : null;

export function initTutor(el) {
  panel = el;
  const check = () => { if (!timer) timer = setTimeout(() => { timer = 0; tick(); }, 60); };
  on('changed', check); on('flag', check); on('frame', check); on('mode', check); on('brush', check);
  setInterval(tick, 400);
  renderIdle();
}

export async function startLesson(id) {
  const L = LESSONS.find(l => l.id === id) || SANDBOXES.find(s => s.id === id);
  if (!L) return;
  closeWindow();
  run = null;
  resetScene();
  app.flags = {}; app.counters = {};
  panel.classList.remove('closed');
  panel.innerHTML = '<div class="tu-body"><p class="dim">Setting up the scene…</p></div>';
  try { await L.setup(); } catch (e) { console.error(e); toast('Could not set up this lesson: ' + e.message, 'warn'); }
  clearUndo();
  app.flags = {}; app.counters = {};
  emit('changed'); emit('mode', app.mode); emit('editor');
  if (!L.steps) { run = null; renderSandbox(L); return; }
  run = { L, step: 0, done: false, startedAt: performance.now() };
  render();
  blip('step');
}

function tick() {
  if (!run || run.done) return;
  const s = run.L.steps[run.step];
  let ok = false; try { ok = !!s.check(); } catch { ok = false; }
  if (ok) {
    run.step++;
    if (run.step >= run.L.steps.length) finish();
    else { blip('step'); render(); }
  }
}

function finish() {
  run.done = true;
  const first = !progress.done.includes(run.L.id);
  if (first) { progress.done.push(run.L.id); progress.xp += 100; save(); }
  blip('done'); confetti();
  render();
}

function confetti() {
  const cols = ['#ffaf45', '#5ca8ff', '#6bbf59', '#ff5a6e', '#ffd447', '#fff'];
  for (let i = 0; i < 70; i++) {
    const c = document.createElement('div'); c.className = 'confetti';
    c.style.left = Math.random() * 100 + 'vw'; c.style.background = cols[i % cols.length];
    c.style.animationDelay = Math.random() * 0.5 + 's'; c.style.animationDuration = 1.3 + Math.random() * 1.2 + 's';
    document.body.appendChild(c); setTimeout(() => c.remove(), 3200);
  }
}

function header(title, onClose) {
  return h('div', { class: 'tu-head' },
    h('span', { class: 't', title }, title),
    h('button', { class: 'btn', title: 'All lessons', onclick: () => openHome() }, '☰'),
    h('button', { class: 'btn', title: 'Hide this panel', onclick: onClose || (() => panel.classList.add('closed')) }, '×'));
}

function render() {
  if (!run) return renderIdle();
  const { L, step, done } = run;
  panel.innerHTML = '';
  panel.appendChild(header(`${L.emoji} ${L.title}`));
  const prog = h('div', { class: 'tu-progress' }, h('div', { style: `width:${(done ? 1 : step / L.steps.length) * 100}%` }));
  panel.appendChild(prog);
  const body = h('div', { class: 'tu-body' });
  body.appendChild(h('div', { class: 'mascot' }, h('div', { class: 'face' }), h('div', { class: 'say', html: L.intro })));
  L.steps.forEach((s, i) => {
    const state = i < step || done ? 'done' : i === step ? 'cur' : 'todo';
    const el = h('div', { class: 'step ' + state, 'data-step': i },
      h('div', { class: 'sh' }, h('span', { class: 'sn' }, i < step || done ? '✓' : String(i + 1)), h('div', { html: s.text })));
    if (state === 'cur') {
      if (s.why) el.appendChild(h('div', { class: 'why', html: '💡 ' + s.why }));
      const acts = h('div', { class: 'acts' });
      if (s.focus) acts.appendChild(h('button', { class: 'btn', onclick: () => flash(s.focus) }, 'Show me where'));
      acts.appendChild(h('button', { class: 'btn', title: 'Does this step for you, so you can see what it should look like', onclick: () => { try { s.doIt?.(); emit('changed'); } catch (e) { console.error(e); } setTimeout(tick, 50); } }, 'Do it for me'));
      el.appendChild(acts);
    }
    body.appendChild(el);
    if (state === 'cur') setTimeout(() => el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30);
  });
  if (done) {
    const idx = LESSONS.indexOf(L), next = LESSONS[idx + 1];
    body.appendChild(h('div', { class: 'celebrate' },
      h('div', { class: 'big' }, '🎉'),
      h('h3', {}, 'Lesson complete! +100 XP'),
      h('p', { class: 'dim' }, L.outro || 'Keep playing with the scene as long as you like. It\'s your sandbox now.'),
      h('div', { style: 'display:flex;gap:6px;justify-content:center;flex-wrap:wrap' },
        next ? h('button', { class: 'btn blue', onclick: () => startLesson(next.id) }, `Next: ${next.emoji} ${next.title}`) : null,
        h('button', { class: 'btn', onclick: () => startLesson(L.id) }, 'Do it again'),
        h('button', { class: 'btn', onclick: () => openHome() }, 'All lessons'))));
  }
  if (run.L.steps[step]?.focus && !done) setTimeout(() => flash(run.L.steps[step].focus, 1600), 200);
  panel.appendChild(body);
}

function renderSandbox(S) {
  panel.innerHTML = '';
  panel.appendChild(header(`${S.emoji} ${S.title}`));
  const body = h('div', { class: 'tu-body' });
  body.appendChild(h('div', { class: 'mascot' }, h('div', { class: 'face' }), h('div', { class: 'say', html: `Free play! ${S.blurb} Open <b>Tips &amp; tricks</b> at the top right for ideas, or <kbd>Shift</kbd>+<kbd>A</kbd> to add things.` })));
  body.appendChild(cheatSheet());
  panel.appendChild(body);
}

function renderIdle() {
  if (!panel) return;
  panel.innerHTML = '';
  panel.appendChild(header('Rig Dojo'));
  const body = h('div', { class: 'tu-body' });
  body.appendChild(h('div', { class: 'mascot' }, h('div', { class: 'face' }), h('div', { class: 'say', html: 'Hi! Pick a <b>lesson</b> to learn step by step, or just play in the scene.' })));
  body.appendChild(h('button', { class: 'btn blue wide', onclick: () => openHome() }, 'Open lessons'));
  body.appendChild(cheatSheet());
  panel.appendChild(body);
}

function cheatSheet() {
  const rows = [['Orbit', 'Middle mouse, or Alt+drag'], ['Pan / zoom', 'Shift+middle / wheel'], ['Add', 'Shift A'], ['Move, rotate, scale', 'G, R, S (+X/Y/Z)'], ['Edit / Pose mode', 'Tab / Ctrl Tab'], ['Extrude bone', 'E'], ['Parent', 'Ctrl P'], ['Keyframe', 'I'], ['Play', 'Space'], ['Undo', 'Ctrl Z']];
  return h('div', { style: 'margin-top:12px' }, h('div', { class: 'group-title', style: 'margin-top:4px' }, 'Cheat sheet'),
    ...rows.map(([a, b]) => h('div', { style: 'display:flex;justify-content:space-between;gap:8px;padding:2px 0;font-size:12px' }, h('span', { class: 'dim' }, a), h('span', {}, b))));
}

export function flash(selector, ms = 2600) {
  const el = document.querySelector(selector); if (!el) return;
  el.classList.add('flash-hl'); setTimeout(() => el.classList.remove('flash-hl'), ms);
}

// ---------------------------------------------------------------- home window
export function openHome() {
  const body = h('div');
  body.appendChild(h('div', { class: 'hero' },
    h('div', {}, h('h1', { html: 'Welcome to <b>Rig</b> Dojo' }),
      h('p', { html: 'Learn to <b>rig</b>, <b>weight paint</b>, <b>animate</b> and <b>sculpt</b> in a studio that looks and works like Blender. Same keys, same ideas, in bite-size lessons. Then take it all to real Blender.' })),
    h('div', { class: 'xp' }, h('div', { class: 'n' }, String(progress.xp)), h('div', { class: 'dim' }, 'XP'), h('div', { class: 'dim', style: 'margin-top:4px' }, `${progress.done.length}/${LESSONS.length} lessons`))));
  const groups = [...new Set(LESSONS.map(l => l.group))];
  for (const g of groups) {
    body.appendChild(h('div', { class: 'group-title' }, g));
    const grid = h('div', { class: 'lesson-grid' });
    for (const L of LESSONS.filter(l => l.group === g)) {
      grid.appendChild(h('div', { class: 'lesson-card' + (progress.done.includes(L.id) ? ' done' : ''), 'data-lesson': L.id, onclick: () => startLesson(L.id) },
        h('div', { class: 'top' }, h('span', { class: 'em' }, L.emoji), h('h3', {}, L.title)),
        h('p', {}, L.blurb), h('span', { class: 'tag' }, `${L.steps.length} steps · ${L.time}`)));
    }
    body.appendChild(grid);
  }
  body.appendChild(h('div', { class: 'group-title' }, 'Free play'));
  const sg = h('div', { class: 'lesson-grid' });
  for (const S of SANDBOXES) sg.appendChild(h('div', { class: 'lesson-card sandbox-card', 'data-lesson': S.id, onclick: () => startLesson(S.id) }, h('div', { class: 'top' }, h('span', { class: 'em' }, S.emoji), h('h3', {}, S.title)), h('p', {}, S.blurb)));
  body.appendChild(sg);
  body.appendChild(h('p', { class: 'dim', style: 'margin-top:18px;font-size:12px', html: 'Rig Dojo is a fan-made practice tool. It is not made by or connected to the Blender Foundation. Characters: Lofi Samurai fighters (rigged with Mixamo). Made for learning: your progress is saved in this browser.' }));
  showWindow('🥋 Lessons', body, { wide: true });
}

export { setWorkspace };
