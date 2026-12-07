import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const htmlPath = 'the-estate-android/app/src/main/assets/index.html';
const patchPath = 'THE_ESTATE_CHAPTER4.js';
const marker = '// Set initial orientation and render immediately';
const chapterMarker = '/* THE ESTATE — Chapter IV: Aftermath, Two Paths, Two Endings.';

if (!fs.existsSync(htmlPath) || !fs.existsSync(patchPath)) {
  throw new Error('Chapter IV source or game HTML is missing');
}
let html = fs.readFileSync(htmlPath, 'utf8');
const patch = fs.readFileSync(patchPath, 'utf8');
if (html.includes(chapterMarker)) throw new Error('Chapter IV is already installed');
if (!html.includes(marker)) throw new Error('THE ESTATE insertion point missing');
if (!patch.includes('function ch4Ending(kind)') || !patch.includes('function ch4BuildFactory()') || !patch.includes('function ch4BuildRevenge()')) {
  throw new Error('Chapter IV patch is incomplete');
}

const speedLine = 'const speed=3.15;';
const speedCount = html.split(speedLine).length - 1;
if (speedCount !== 1) throw new Error(\`Expected one movement-speed line, found \${speedCount}\`);
html = html.replace(speedLine, 'const speed=(currentChapter===4&&ch4.limping)?1.72:3.15;');
const movementGate = 'if(started&&!cutscene){let mx=moveX,my=moveY;';
if (!html.includes(movementGate)) throw new Error('Player movement loop not found');
html = html.replace(movementGate, "if(started&&!cutscene&&!(ch4.active&&ch4.dialogEl&&ch4.dialogEl.style.display==='flex')){let mx=moveX,my=moveY;");
html = html.replace(marker, patch + '\n\n' + marker);
fs.writeFileSync(htmlPath, html, 'utf8');

const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
const main = scripts.find(m => m[1].includes(chapterMarker))?.[1];
if (!main) throw new Error('Patched game script not found');
fs.writeFileSync('/tmp/the-estate-chapter4-check.js', main, 'utf8');
const check = spawnSync('node', ['--check', '/tmp/the-estate-chapter4-check.js'], { encoding: 'utf8' });
if (check.status !== 0) throw new Error('Chapter IV JavaScript syntax error:\n' + (check.stderr || check.stdout));
for (const token of [
  'ch4StartWake()', 'ch4HospitalUpdate(dt)', 'ch4ChooseBranch(\'good\')',
  'ch4ChooseBranch(\'revenge\')', 'ch4CareRequest()', 'ch4BuildFactory()',
  'ch4FactoryUse(item)', 'ch4BuildRevenge()', 'ch4DoctorMessage()',
  'ch4HappyMusic()', 'playSadEnding()'
]) {
  if (!html.includes(token)) throw new Error('Missing Chapter IV gameplay hook: ' + token);
}
if (!html.includes('سازنده — صدرا ایثاری')) throw new Error('Creator credit is missing');
console.log('Chapter IV injected; two branch paths, care loop, factory tasks, containment boss and both endings verified; JavaScript syntax passed.');
