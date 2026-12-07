import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const htmlPath='the-estate-android/app/src/main/assets/index.html';
const patch=fs.readFileSync('THE_ESTATE_UPGRADE_1_5.js','utf8');
const html=fs.readFileSync(htmlPath,'utf8');
const marker='// Set initial orientation and render immediately';
if(!html.includes(marker))throw new Error('THE ESTATE insertion point missing');
if(html.includes('complete gameplay upgrade layer 1–5'))throw new Error('Upgrade already injected');
let completePatch=patch.replace(
  'estateAnimateLimb(stalker,estateUpgrade.elapsed*5.2,.72);',
  'stalker.children[2].rotation.x=Math.sin(estateUpgrade.elapsed*5.2)*.34;stalker.children[3].rotation.x=-Math.sin(estateUpgrade.elapsed*5.2)*.34;stalker.children[4].rotation.x=-Math.sin(estateUpgrade.elapsed*5.2)*.25;stalker.children[5].rotation.x=Math.sin(estateUpgrade.elapsed*5.2)*.25;'
);
const limbFix=[
'estateAnimateLimb=function(person,phase,amount=1){',
'  if(!person||!person.children)return;',
'  const swing=Math.sin(phase)*.55*amount;',
"  const offset=person.children[3]?.geometry?.type==='BoxGeometry'?1:0;",
'  const armL=person.children[3+offset],armR=person.children[4+offset];',
'  const legL=person.children[5+offset],legR=person.children[6+offset];',
'  if(armL)armL.rotation.x=swing;',
'  if(armR)armR.rotation.x=-swing;',
'  if(legL)legL.rotation.x=-swing*.82;',
'  if(legR)legR.rotation.x=swing*.82;',
'  if(person.children[1])person.children[1].rotation.y=Math.sin(phase*.35)*.045;',
'};'
].join('\n');
const updated=html.replace(marker,completePatch+'\n\n'+limbFix+'\n\n'+marker);
fs.writeFileSync(htmlPath,updated,'utf8');
const main=[...updated.matchAll(/<script>([\s\S]*?)<\/script>/gi)].find(m=>m[1].includes('complete gameplay upgrade layer 1–5'))?.[1];
if(!main)throw new Error('Patched game script not found');
fs.writeFileSync('/tmp/the-estate-inline-game.js',main,'utf8');
const check=spawnSync('node',['--check','/tmp/the-estate-inline-game.js'],{encoding:'utf8'});
if(check.status!==0)throw new Error('Game JavaScript syntax error:\n'+(check.stderr||check.stdout));
for(const token of ['estateUpdateZombies(dt)','estateUpdateWeather(dt)','estateUpdateCompanion(dt)','estateUpdateAmbience(dt)','updateRescue=function(dt)','updateEscape=function(dt)','spawnFinalZombies()','estateAnimateLimb='])if(!updated.includes(token))throw new Error('Missing upgrade hook: '+token);
console.log('THE ESTATE upgrades injected; limb mapping corrected; inline JavaScript syntax verified; eight core hooks found.');
