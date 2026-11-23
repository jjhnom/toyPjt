import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {browserSession,sleep} from './helpers/browser-session.mjs';
import {load} from '../scripts/lib/load-typescript.mjs';

// Real-time automated play. Setup seeds a late-game checkpoint; after restore all
// combat, navigation, purchases and healing use the normal loop and input paths.
// This is not a human playtest or a stationary/accelerated combat simulation.
const {getStageDefinition}=load('src/config/stageData.ts');
const {RoomGridManager}=load('src/systems/RoomGridManager.ts');
const {SquadRoster}=load('src/systems/SquadRoster.ts');
const {HeroProgression}=load('src/systems/HeroProgression.ts');
const {UPGRADE_IDS}=load('src/config/upgradeData.ts');
const {UNIT_TYPES}=load('src/config/unitData.ts');
const {upgradedUnitMaxHp}=load('src/systems/UpgradeEffects.ts');
const {isRunCheckpoint}=load('src/systems/RunSaveManager.ts');
const stageNumber=Number(process.env.SMASH_PLAY_STAGE??18);
const policies=(process.env.SMASH_PLAY_POLICIES??'hoard,reinvest').split(',');
assert.ok(policies.every(p=>['hoard','reinvest'].includes(p)));
const out=`artifacts/endless-live-play-20261123/s${stageNumber}`;
await mkdir(out,{recursive:true});
const url='http://127.0.0.1:5184/';
process.env.SMASH_TEST_URL=url;
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5184','--strictPort'],{windowsHide:true,stdio:'ignore'});
const report={kind:'real-time-automated-play',stage:stageNumber,startedAt:new Date().toISOString(),initialCoins:50000,
 setup:'Seeded cleared start room; six T4 star3 awakening10 units, six basic upgrades10, hero20, research0. Starting-room income excluded. No relic/talent choices; no optional challenge rewards.',
 controls:'CDP keyboard movement and touch UI; circular combat movement, greedy all-room exploration, boss last; active heal below65%. No combat state mutations, time scaling, invulnerability or forced kills.',cases:[]};
let browser;
const save=()=>writeFile(out+'/report.json',JSON.stringify(report,null,2)+'\n');
try{
 for(let i=0;i<100;i++){
  if(server.exitCode!==null)throw Error('Vite startup failed');
  try{if((await fetch(url)).ok)break;}catch{}
  if(i===99)throw Error('Vite unavailable');await sleep(100);
 }
 browser=await browserSession();
 const {evaluate,send,click,waitFor}=browser;
 const pressed=new Set();
 const keys=async desired=>{
  for(const key of [...pressed])if(!desired.includes(key)){
   await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:'Key'+key,windowsVirtualKeyCode:key.charCodeAt(0)});pressed.delete(key);
  }
  for(const key of desired)if(!pressed.has(key)){
   await send('Input.dispatchKeyEvent',{type:'keyDown',key,code:'Key'+key,windowsVirtualKeyCode:key.charCodeAt(0)});pressed.add(key);
  }
 };
 const capture=async name=>{const png=await send('Page.captureScreenshot',{format:'png'});await writeFile(`${out}/${name}.png`,Buffer.from(png.data,'base64'));};
 const state=()=>evaluate(`(()=>{
  if(smash.scene.isActive('GameOverScene'))return {...window.liveLast,dead:true,hp:0,squad:false,circle:false,won:false};
  const r=gs.gridManager.getCurrentRoom(),h=gs.squad.health;
  return window.liveLast={room:r.id,type:r.type,cleared:r.cleared,roomState:gs.roomState,hp:h.currentHp,maxHp:h.maxHp,
   x:gs.squad.leader.x,y:gs.squad.leader.y,coins:gs.squad.roster.minerals,research:{...gs.squad.roster.research},
   alive:gs.squad.drones.filter(d=>!d.health.isDead).length,enemies:gs.enemies.countActive(true),wave:gs.currentWave,
   squad:smash.scene.isActive('SquadScene'),circle:smash.scene.isActive('SummoningCircleScene'),
   won:smash.scene.isActive('EndlessChoiceScene'),dead:gs.runEnded||h.isDead,
   activeReady:gs.squad.activeRemaining()<=0,
   units:gs.squad.drones.map(d=>({type:d.archetype,hp:d.health.currentHp,max:d.health.maxHp})),
   ledger:gs.getEconomyReport().stages};})()`);
 for(const policy of policies){
  await keys([]);
  let seed=20261123;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const stage=getStageDefinition(stageNumber-1),manager=new RoomGridManager(stage,undefined,random),start=manager.getCurrentRoom(),roster=new SquadRoster(50000);
  const members=['BLACKHOLE_MISSILE','PHOENIX_LORD','STORM_GENERAL','EARTH_DEITY','PHOENIX_LORD','STORM_GENERAL'];
  roster.units=members.map((archetype,i)=>({id:'unit_'+(i+1),archetype,tier:UNIT_TYPES[archetype].tier,deployed:true,star:3,awakening:10}));roster.nextId=6;
  for(const id of UPGRADE_IDS)roster.upgrades[id]=10;
  roster.stageIndex=stage.index;roster.beginStageEconomy(stage,manager.grid.flat().filter(Boolean),'NONE');
  start.cleared=true;roster.rewardForRoom(start.id,0);
  const hero=new HeroProgression();hero.level=20;
  const checkpoint={version:2,runId:'live_'+policy,phase:'room-cleared',currentRoomId:start.id,savedAt:Date.now(),mode:'endless',endlessChoice:'none',
   stats:{stageIndex:stage.index,bossesDefeated:stage.index,roomsCleared:stage.index+1,enemiesDefeated:0,mineralsCollected:50000,bossDefeated:true,damageMultiplier:1,attackSpeedMultiplier:1,moveSpeedBonus:0},
   roster:roster.snapshot(),hero:hero.snapshot(),grid:manager.grid,leaderHealth:{currentHp:295,maxHp:295},
   unitHealth:roster.units.map(u=>({id:u.id,currentHp:upgradedUnitMaxHp(u.archetype,u.star,2,u.awakening),reviveRemainingMs:0,healRemainingMs:0,skillRemainingMs:0}))};
  assert.ok(isRunCheckpoint(checkpoint),'valid live-play seed');
  await evaluate(`localStorage.setItem('smash.run-checkpoint.v1',${JSON.stringify(JSON.stringify(checkpoint))});undefined;`);
  await send('Page.reload',{ignoreCache:true});await browser.attach();await click('MenuScene','continue-run');
  await waitFor("smash.scene.isActive('SquadScene')");await evaluate("window.gs=smash.scene.getScene('GameScene');gs.startCombatMeasurement();undefined;");
  const row={policy,startedAt:new Date().toISOString(),rooms:[],purchases:[],samples:[],initial:await state()};report.cases.push(row);await save();
  let managementKey,seenRoom,roomRow,combatStart=null,target=null,lastSkill=0,lastProgress=0;
  const started=Date.now();
  while(Date.now()-started<600000){
   const s=await state(),elapsed=(Date.now()-started)/1000;
   if(s.room!==seenRoom){
    if(roomRow)roomRow.exit={elapsed,coins:s.coins,hp:s.hp};
    seenRoom=s.room;roomRow={id:s.room,type:s.type,entered:elapsed,startCoins:s.coins,startHp:s.hp,minHp:s.hp,minAlive:s.alive};
    row.rooms.push(roomRow);combatStart=null;target=null;managementKey=undefined;
    console.log(JSON.stringify({policy,elapsed:Math.round(elapsed),room:s.room,type:s.type,coins:s.coins,hp:s.hp}));
    if(s.type==='BOSS')await capture(policy+'-boss-start');
   }
   roomRow.minHp=Math.min(roomRow.minHp,s.hp);roomRow.minAlive=Math.min(roomRow.minAlive,s.alive);
   if(s.roomState==='LOCKED_WAVES'&&combatStart===null){combatStart=Date.now();roomRow.combatStarted=elapsed;}
   if(s.cleared&&roomRow.combatSeconds===undefined&&combatStart!==null)roomRow.combatSeconds=(Date.now()-combatStart)/1000;
   if(elapsed-lastProgress>=10){row.samples.push({elapsed,...s,units:undefined});lastProgress=elapsed;await save();}
   if(s.won||s.dead){row.outcome=s.won?'stage-cleared':'defeat';break;}
   if(s.squad){
    await keys([]);
    if(managementKey!==s.room){
     managementKey=s.room;
     if(policy==='reinvest'){
      await click('SquadScene','upgrade-open');await click('SquadScene','research-tab');
      for(let i=0;i<100;i++){
       const q=await evaluate(`(()=>{const r=gs.squad.roster,l=gs.getEconomyReport().stages[0],id=r.research.power<2*r.research.vitality+1?'power':'vitality',q=r.researchQuote(id,1);return {id,q,spent:-(l?.byReason.research??0),allowance:Math.floor(.65*(50000+(l?.income??0))),coins:r.minerals};})()`);
       if(!q.q||q.spent+q.q.cost>q.allowance||q.coins<q.q.cost)break;
       const before=(await state()).coins;await click('SquadScene',`research-buy-${q.id}-1`);
       const after=(await state()).coins;assert.equal(before-after,q.q.cost);row.purchases.push({elapsed,kind:'research',id:q.id,cost:before-after});
      }
      await click('SquadScene','facility-open');await click('SquadScene','facility-service');
      const damaged=await evaluate('gs.squad.health.currentHp<gs.squad.health.maxHp*.75||gs.squad.drones.some(d=>!d.health.isDead&&d.health.currentHp<d.health.maxHp*.5)');
      if(damaged){const before=(await state()).coins;await click('SquadScene','service-HEAL');const cost=before-(await state()).coins;if(cost>0)row.purchases.push({elapsed,kind:'heal',cost});}
      await click('SquadScene','facility-combatSupply');
      if(!await evaluate('!!gs.squad.roster.combatSupply')){const before=(await state()).coins;await click('SquadScene','combat-supply-buy-POWER');const cost=before-(await state()).coins;if(cost>0)row.purchases.push({elapsed,kind:'power',cost});}
     }
    }
    await click('SquadScene','squad-close');continue;
   }
   if(s.circle){await keys([]);await click('SummoningCircleScene','circle-choice-SAFE');continue;}
   if(s.roomState==='CLEARED'){
    const navigation=await evaluate(`(()=>{
     const m=gs.gridManager,r=m.getCurrentRoom(),dirs={top:[0,-1],bottom:[0,1],left:[-1,0],right:[1,0]},queue=[{r,path:[]}],seen=new Set([r.id]);
     const candidates=[];
     for(let i=0;i<queue.length;i++){const n=queue[i];if(!n.r.cleared&&n.path.length)candidates.push(n);
      if(n.r.type==='BOSS'&&n.path.length)continue;
      for(const[d,[dx,dy]]of Object.entries(dirs)){const next=m.grid[n.r.gridY+dy]?.[n.r.gridX+dx];if(n.r.doors[d]&&next&&!seen.has(next.id)){seen.add(next.id);queue.push({r:next,path:[...n.path,d]});}}}
     candidates.sort((a,b)=>(a.r.type==='BOSS')-(b.r.type==='BOSS')||a.path.length-b.path.length);
     const d=candidates[0]?.path[0],z=d&&gs.doors[d].triggerZone;return z?{x:z.centerX,y:z.centerY,dir:d}:null;
    })()`);
    if(!navigation){row.outcome='navigation-blocked';break;}target=navigation;
   }else if(s.roomState==='LOCKED_WAVES'){
    const angle=elapsed*.38;target={x:360+150*Math.cos(angle),y:610+210*Math.sin(angle)};
    if(s.hp<s.maxHp*.65&&s.activeReady&&elapsed-lastSkill>2){await keys([]);await click('GameScene','active-skill');lastSkill=elapsed;}
   }else target={x:360,y:620};
   const wanted=[];if(target.x-s.x>16)wanted.push('D');if(target.x-s.x< -16)wanted.push('A');if(target.y-s.y>16)wanted.push('S');if(target.y-s.y< -16)wanted.push('W');
   await keys(wanted);await sleep(200);
  }
  await keys([]);row.outcome??='time-limit';row.elapsedSeconds=(Date.now()-started)/1000;
  row.final=await state();row.economy=await evaluate('gs.getEconomyReport()');row.combat=await evaluate('gs.getCombatReport()');
  await capture(policy+'-end');await save();console.log(JSON.stringify({policy,outcome:row.outcome,seconds:row.elapsedSeconds,coins:row.final.coins,research:row.final.research}));
 }
 assert.deepEqual(browser.errors,[]);report.status='completed';
}catch(error){report.status='failed';report.error=error.stack;process.exitCode=1;console.error(error);}
finally{report.finishedAt=new Date().toISOString();await save();browser?.close();server.kill();}
