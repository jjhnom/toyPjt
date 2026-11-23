import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {browserSession} from './helpers/browser-session.mjs';

// Controlled stationary-target DPS, not a human clear-time or survivability claim.
const out='artifacts/endless-growth-20261123',browser=await browserSession();
const report={cases:[]};
try{
 await mkdir(out,{recursive:true});
 await browser.evaluate(`(async()=>{(await import('/src/systems/SoundManager.ts')).soundManager.setEnabled(false);})()`);
 await browser.click('MenuScene','new-run');await browser.waitFor("smash.scene.isActive('GameScene')");
 await browser.evaluate("window.gs=smash.scene.getScene('GameScene');gs.scene.pause();undefined;");
 for(const stage of [6,18,23])for(const profile of ['fresh','built','awakened','researched']){
  const row=await browser.evaluate(`(async()=>{
   const {getStageDefinition,getStageScaling}=await import('/src/config/stageData.ts');
   const {UNIT_TYPES}=await import('/src/config/unitData.ts');
   const {UPGRADE_IDS}=await import('/src/config/upgradeData.ts');
   const {endlessCombatScaling}=await import('/src/config/endlessCombatData.ts');
   gs.clearEncounter();for(const unit of gs.squad.drones)unit.destroy();gs.squad.drones=[];
   const members=['BLACKHOLE_MISSILE','PHOENIX_LORD','STORM_GENERAL','EARTH_DEITY','PHOENIX_LORD','STORM_GENERAL'];
   const profile='${profile}',stage=getStageDefinition(${stage-1}),scaling=getStageScaling(stage.index);
   gs.squad.roster.units=members.map((archetype,i)=>({id:'measure_'+i,archetype,tier:UNIT_TYPES[archetype].tier,deployed:true,star:profile==='fresh'?1:3,awakening:profile==='awakened'?10:0}));
   for(const id of UPGRADE_IDS)gs.squad.roster.upgrades[id]=profile==='fresh'?0:10;
   gs.squad.roster.research=profile==='researched'?{power:${stage-6},vitality:${Math.floor((stage-6)/2)}}:{power:0,vitality:0};gs.squad.hero.level=20;gs.squad.syncRoster();
   gs.squad.setPositionImmediate(360,680);gs.squad.leader.body.moves=false;
   gs.squad.health.maxHp=gs.squad.health.currentHp=1e9;gs.squad.health.invulnerableUntil=Infinity;
   for(const unit of gs.squad.drones){unit.health.maxHp=unit.health.currentHp=1e9;unit.health.invulnerableUntil=Infinity;}
   const boss=gs.enemies.spawnEnemy('BOSS_CORE',360,430,scaling.bossHpMult);boss.applyBossProfile(stage.bossId);
   const bossHp=boss.health.maxHp;boss.health.maxHp=boss.health.currentHp=1e9;boss.body.moves=false;boss.onSpecial=undefined;
   gs.roomState='LOCKED_WAVES';gs.progression.state='PLAYING';gs.startCombatMeasurement();
   gs.physics.world.resume();
   for(let step=0;step<900;step++){
    const delta=1000/60,time=100000+step*delta;gs.time.now=time;gs.combatMeasurements.advance(delta);gs.particles.beginFrame();
    gs.squad.update(time,delta,0,0,gs.enemies,1,1,0,true);
    boss.update(time,delta);
    for(const bullet of gs.bullets.getChildren())if(bullet.active)bullet.update(time,delta);
    gs.physics.world.update(time,delta);gs.physics.world.postUpdate();
   }
   gs.physics.world.pause();const combat=gs.getCombatReport();
   const newBossHp=bossHp*endlessCombatScaling(stage.index,scaling).bossHpMult/scaling.bossHpMult;
   return{stage:${stage},profile,bossId:stage.bossId,bossHp,newBossHp,dps:combat.enemyEffectiveDps,projectedSeconds:bossHp/combat.enemyEffectiveDps,newProjectedSeconds:newBossHp/combat.enemyEffectiveDps,combat,actualUnits:gs.squad.drones.map(unit=>unit.archetype)};
  })()`);
  assert.ok(row.dps>0&&Number.isFinite(row.projectedSeconds));assert.equal(row.actualUnits.length,6);
  report.cases.push(row);console.log(JSON.stringify({stage,profile,dps:row.dps,seconds:row.projectedSeconds}));
 }
 assert.deepEqual(browser.errors,[]);report.status='passed';
 await writeFile(out+'/stationary-dps.json',JSON.stringify(report,null,2)+'\n');
}finally{browser.close();}
