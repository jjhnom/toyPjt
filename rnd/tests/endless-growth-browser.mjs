import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {browserSession,sleep} from './helpers/browser-session.mjs';
import {load} from '../scripts/lib/load-typescript.mjs';
const {getStageDefinition}=load('src/config/stageData.ts');
const {RoomGridManager}=load('src/systems/RoomGridManager.ts');
const {SquadRoster}=load('src/systems/SquadRoster.ts');
const {isRunCheckpoint}=load('src/systems/RunSaveManager.ts');

const out='artifacts/endless-growth-20261123',browser=await browserSession(),{evaluate,send,waitFor,click}=browser;
const report={};
try{
 await mkdir(out,{recursive:true});
 const stage=getStageDefinition(17),manager=new RoomGridManager(stage),rooms=manager.grid.flat().filter(Boolean),roster=new SquadRoster(50000),start=manager.getCurrentRoom();
 roster.stageIndex=17;roster.beginStageEconomy(stage,rooms,'NONE');start.cleared=true;roster.rewardForRoom(start.id,0);
 const checkpoint={version:2,runId:'growth_browser',phase:'room-cleared',currentRoomId:start.id,savedAt:1000,mode:'endless',endlessChoice:'none',
  stats:{stageIndex:17,bossesDefeated:17,roomsCleared:18,enemiesDefeated:0,mineralsCollected:50000,bossDefeated:true,damageMultiplier:1,attackSpeedMultiplier:1,moveSpeedBonus:0},
  roster:roster.snapshot(),grid:manager.grid,leaderHealth:{currentHp:23,maxHp:100},unitHealth:roster.units.map(unit=>({id:unit.id,currentHp:10,reviveRemainingMs:0,healRemainingMs:0,skillRemainingMs:0}))};
 assert.equal(isRunCheckpoint(checkpoint),true);
 const reload=async()=>{await send('Page.reload',{ignoreCache:true});await browser.attach();await click('MenuScene','continue-run');await waitFor("smash.scene.isActive('SquadScene')");await evaluate("window.gs=smash.scene.getScene('GameScene');window.ss=smash.scene.getScene('SquadScene');undefined;");};
 const open=async()=>{await click('SquadScene','upgrade-open');await click('SquadScene','research-tab');};
 const state=()=>evaluate(`({research:{...gs.squad.roster.research},coins:gs.squad.roster.minerals,hp:gs.squad.health.currentHp,maxHp:gs.squad.health.maxHp,units:gs.squad.drones.map(d=>({hp:d.health.currentHp,maxHp:d.health.maxHp})),saved:JSON.parse(localStorage.getItem('smash.run-checkpoint.v1'))})`);
 await evaluate(`localStorage.setItem('smash.run-checkpoint.v1',${JSON.stringify(JSON.stringify(checkpoint))});undefined;`);await reload();await open();
 const before=await state();await click('SquadScene','research-buy-power-1');await click('SquadScene','research-buy-vitality-5');
 const bought=await state();assert.deepEqual(bought.research,{power:1,vitality:5});assert.equal(bought.hp,23);assert.ok(bought.maxHp>100);assert.ok(bought.units.every(unit=>unit.hp===10&&unit.maxHp>70));
 report.heroLabel=await evaluate('gs.updateHudVitals();gs.topHud.hp.text');assert.equal(report.heroLabel,`HP 23 / ${Math.ceil(bought.maxHp)}`);
 assert.deepEqual(bought.saved.roster.research,bought.research);assert.equal(bought.saved.roster.minerals,bought.coins);
 // Replaying an old quoted object cannot charge the new state again.
 assert.equal(await evaluate('gs.squad.roster.buyResearch({id:"power",level:0,totalLevel:0,count:1,cost:350})'),false);
 await evaluate('window.realChanged=ss.dataSource.onChanged;ss.dataSource.onChanged=()=>false;undefined;');
 const failedBefore=await state();await click('SquadScene','research-buy-power-5');assert.deepEqual(await state(),failedBefore);
 await evaluate('ss.dataSource.onChanged=realChanged;undefined;');
 await evaluate('window.realWrite=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw Error("injected storage failure")};undefined;');
 const storageBefore=await state();await click('SquadScene','research-buy-vitality-1');assert.deepEqual(await state(),storageBefore);
 await evaluate('Storage.prototype.setItem=realWrite;undefined;');
 await evaluate('ss.message="생존 연구 Lv.5 · 현재 HP는 유지됩니다.";ss.render();undefined;');
 for(const width of [720,360]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:width*1280/720,deviceScaleFactor:1,mobile:true});await sleep(150);
  const targets=await evaluate(`['power','vitality'].flatMap(id=>[1,5].map(count=>{const b=ss.children.getByName('research-buy-'+id+'-'+count),target=b.list.find(child=>child.input?.enabled);const r=b.getBounds();return{x:r.x,right:r.right,y:r.y,bottom:r.bottom,hitHeight:target.input.hitArea.height};}))`);
  assert.ok(targets.every(r=>r.x>=24&&r.right<=696&&r.y>=428&&r.bottom<930&&r.hitHeight>=96));
  const png=await send('Page.captureScreenshot',{format:'png'});await writeFile(out+'/research-'+width+'.png',Buffer.from(png.data,'base64'));
 }
 await reload();await open();assert.deepEqual((await state()).research,bought.research);assert.equal((await state()).coins,bought.coins);
 report.purchase={before:before.coins,after:bought.coins,research:bought.research,heroHp:bought.hp,heroMax:bought.maxHp};
 // A checkpoint carrying a claimed room cannot pay the same room/kill again.
 report.receipts=await evaluate(`({kill:gs.squad.roster.rewardForKill(gs.gridManager.getCurrentRoom().id,999,true),clear:gs.squad.roster.rewardForRoom(gs.gridManager.getCurrentRoom().id,999)})`);
 assert.deepEqual(report.receipts,{kill:0,clear:0});
 // Exercise the real pending-spawn path and pool reuse metadata (extra summons have no budget eligibility).
 report.spawns=await evaluate(`(()=>{gs.clearEncounter();gs.currentWave=0;gs.totalWavesInRoom=1;gs.spawnNextWave(gs.gridManager.getCurrentRoom());gs.processSpawns(1000);const first=gs.enemies.getChildren().find(e=>e.active);const required=first.rewardEligible;gs.clearEncounter();gs.queueEnemy('SWARMER',300,400);gs.processSpawns(1000);const extra=gs.enemies.getChildren().find(e=>e.active);return{required,extra:extra.rewardEligible};})()`);
 assert.deepEqual(report.spawns,{required:true,extra:false});
 await evaluate('gs.clearEncounter();undefined;');
 await click('SquadScene','facility-open');await click('SquadScene','facility-combatSupply');
 await click('SquadScene','combat-supply-buy-WARD');
 assert.equal((await state()).saved.roster.combatSupply,'WARD');
 const supplyCoins=(await state()).coins;await click('SquadScene','combat-supply-buy-POWER');assert.equal((await state()).coins,supplyCoins);
 await reload();assert.equal(await evaluate('gs.squad.roster.combatSupply'),'WARD');
 await click('SquadScene','facility-open');await click('SquadScene','facility-combatSupply');
 report.supplyTargets=await evaluate(`['awakening','service','supply','synergy','combatSupply'].map(name=>{const b=ss.children.getByName('facility-'+name),r=b.getBounds(),target=b.list.find(c=>c.input?.enabled);return{x:r.x,right:r.right,y:r.y,bottom:r.bottom,hitHeight:target.input.hitArea.height};})`);
 assert.ok(report.supplyTargets.every(r=>r.x>=24&&r.right<=696&&r.y>=284&&r.bottom<=380&&r.hitHeight>=96));
 const supplyPng=await send('Page.captureScreenshot',{format:'png'});await writeFile(out+'/combat-supply-360.png',Buffer.from(supplyPng.data,'base64'));
 report.supplies=await evaluate(`(()=>{
  const recovery=gs.gridManager.grid.flat().find(r=>r?.type==='RECOVERY');gs.startRoomLogic({...recovery});
  const afterSpring=gs.squad.roster.combatSupply,hp=gs.squad.health.currentHp;
  const room=gs.gridManager.getCurrentRoom();room.cleared=false;gs.startRoomLogic(room);
  const during={ready:gs.squad.roster.combatSupply??null,active:gs.squad.roster.activeCombatSupply?.id,hp:gs.squad.health.currentHp,shield:gs.squad.health.shieldHp,expected:Math.round(gs.squad.health.maxHp*.15),duration:gs.squad.health.shieldUntil-gs.time.now};
  gs.finishRoom(room);
  return{afterSpring,hp,during,after:{active:gs.squad.roster.activeCombatSupply??null,ready:gs.squad.roster.combatSupply??null,shield:gs.squad.health.shieldHp},coins:gs.squad.roster.minerals};
 })()`);
 assert.equal(report.supplies.afterSpring,'WARD');assert.equal(report.supplies.during.ready,null);assert.equal(report.supplies.during.active,'WARD');
 assert.equal(report.supplies.during.hp,report.supplies.hp);assert.equal(report.supplies.during.shield,report.supplies.during.expected);
 assert.equal(report.supplies.during.duration,8000);
 assert.deepEqual(report.supplies.after,{active:null,ready:null,shield:0});assert.equal(report.supplies.coins,supplyCoins);
 // An old S18 save keeps its current rewards and wealth; the real next-stage path opts into v1.
 const old=structuredClone(checkpoint);delete old.roster.research;delete old.roster.endlessEconomy;
 await evaluate(`localStorage.setItem('smash.run-checkpoint.v1',${JSON.stringify(JSON.stringify(old))});undefined;`);await reload();
 report.migration=await evaluate(`(()=>{
  const legacy={policy:gs.squad.roster.endlessEconomy??null,research:{...gs.squad.roster.research},coins:gs.squad.roster.minerals,kill:gs.squad.roster.rewardForKill(gs.gridManager.getCurrentRoom().id,123,false)};
  gs.progression.state='STAGE_CLEARED';gs.progression.endlessChoice='continue';gs.progression.bossesDefeated=18;gs.stats.bossesDefeated=18;
  gs.advanceStage();
  return{legacy,nextStage:gs.stats.stageIndex,policy:gs.squad.roster.endlessEconomy?.version,coins:gs.squad.roster.minerals,saved:JSON.parse(localStorage.getItem('smash.run-checkpoint.v1')).roster.endlessEconomy?.version};
 })()`);
 assert.deepEqual(report.migration.legacy,{policy:null,research:{power:0,vitality:0},coins:50000,kill:123});
 assert.equal(report.migration.nextStage,18);assert.equal(report.migration.policy,1);assert.equal(report.migration.saved,1);assert.equal(report.migration.coins,50000);
 assert.deepEqual(browser.errors,[]);
 report.status='passed';await writeFile(out+'/browser.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report));
}finally{browser.close();}
