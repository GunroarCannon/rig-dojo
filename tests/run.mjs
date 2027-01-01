// Runs every lesson test in a headless browser. Start the dev server first: npm run dev -- --port 5312
import { execFileSync } from 'node:child_process';
const files = ['basics', 'bones', 'rigging', 'anim', 'squash', 'new-lessons', 'ik-sculpt', 'rigall', 'screens'];
let failed = 0;
for (const f of files) {
  try {
    const out = execFileSync('node', [new URL(`./${f}.cjs`, import.meta.url).pathname], { encoding: 'utf8', timeout: 300000 });
    const lines = out.trim().split('\n');
    const bad = lines.some(l => /errors: (?!none)/.test(l)) || lines.filter(l => l.includes('"done":true')).length === 0 && f !== 'screens';
    console.log(`${bad ? 'FAIL' : 'ok  '} ${f}`); if (bad) { failed++; console.log(out); }
  } catch (e) { failed++; console.log(`FAIL ${f}\n${e.stdout || ''}${e.stderr || e.message}`); }
}
process.exit(failed ? 1 : 0);
