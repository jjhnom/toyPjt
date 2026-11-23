import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,load} from './helpers/skill-fixture.mjs';
const {SquadRoster}=load('src/systems/SquadRoster.ts');
const {getStageDefinition,getStageScaling}=load('src/config/stageData.ts');
const {RoomGridManager}=load('src/systems/RoomGridManager.ts');
const {researchCost,researchMultiplier,isResearchLevels,endlessStageBudget}=load('src/config/researchData.ts');
const {roomBudgets,validEndlessEconomy}=load('src/systems/EndlessEconomy.ts');
const {isRunCheckpoint,RunSaveManager}=load('src/systems/RunSaveManager.ts');
const {upgradedUnitMaxHp}=load('src/systems/UpgradeEffects.ts');
const {endlessCombatScaling}=load('src/config/endlessCombatData.ts');

function stageFixture(index=17){
 const stage=getStageDefinition(index),manager=new RoomGridManager(stage),rooms=manager.grid.flat().filter(Boolean),roster=new SquadRoster(100000);
 roster.stageIndex=index;roster.beginStageEconomy(stage,rooms,'NONE');
 return{stage,manager,rooms,roster};
}
function savedFixture(){
 const {stage,manager,rooms,roster}=stageFixture();
 const checkpoint={version:2,runId:'growth',phase:'stage-start',currentRoomId:manager.getCurrentRoom().id,savedAt:1000,mode:'endless',endlessChoice:'none',
  stats:{stageIndex:stage.index,bossesDefeated:stage.index,roomsCleared:stage.index,enemiesDefeated:0,mineralsCollected:roster.minerals,bossDefeated:true,damageMultiplier:1,attackSpeedMultiplier:1,moveSpeedBonus:0},
  roster:roster.snapshot(),grid:manager.grid,leaderHealth:{currentHp:23,maxHp:100},unitHealth:roster.units.map(unit=>({id:unit.id,currentHp:35,reviveRemainingMs:0,healRemainingMs:0,skillRemainingMs:0}))};
 return{checkpoint,stage,manager,rooms,roster};
}

test('research has safe increasing prices beyond Lv10 and costs depend on both branches',()=>{
 assert.deepEqual([0,10,30,100].map(researchCost),[350,897,2480,11773]);
 for(const bad of [-1,NaN,Infinity,1.5,Number.MAX_SAFE_INTEGER])assert.equal(researchCost(bad),null);
 assert.equal(isResearchLevels({power:1000,vitality:1000}),true);
 for(const ranks of [{power:-1,vitality:0},{power:0,vitality:Infinity},{power:1,vitality:0,extra:1},null])assert.equal(isResearchLevels(ranks),false);
 const roster=new SquadRoster(100000);assert.equal(roster.researchQuote('power'),null);roster.stageIndex=5;
 for(const invalid of [NaN,Infinity,-1,1000]){roster.stageIndex=invalid;assert.equal(roster.researchQuote('power'),null);assert.equal(roster.combatSupplyQuote('WARD'),null);}roster.stageIndex=5;
 const old=roster.researchQuote('power'),bulk=roster.researchQuote('vitality',5);
 assert.equal(roster.buyResearch(bulk),true);assert.equal(roster.buyResearch(old),false,'other branch invalidates old quote');
 assert.equal(roster.research.vitality,5);assert.equal(roster.minerals,100000-bulk.cost);
 const snapshot=roster.snapshot();snapshot.research.vitality=900;assert.equal(roster.research.vitality,5);
 const quote=roster.researchQuote('power');assert.equal(roster.buyResearch({...quote,count:3}),false);
 roster.minerals=quote.cost-1;const before=roster.snapshot();assert.equal(roster.buyResearch(quote),false);assert.deepEqual(roster.snapshot(),before);
});

test('research save failures and stale bulk quotes never partially charge or publish spending',()=>{
 const roster=new SquadRoster(100000);roster.stageIndex=5;
 const before=roster.snapshot(),quote=roster.researchQuote('power',5);
 for(const persist of [()=>false,()=>{throw Error('storage');}]){
  assert.equal(roster.buyResearch(quote,persist),false);assert.deepEqual(roster.snapshot(),before);assert.equal(roster.economy.report().eventsRecorded,0);
 }
 assert.equal(roster.buyResearch(quote,()=>true),true);assert.equal(roster.buyResearch(quote),false);
 assert.equal(roster.economy.report().stages[0].spent,quote.cost);
});

test('S6 to S1000 integer room pots conserve the stage budget and summoned adds pay nothing',()=>{
 for(const index of [5,11,17,22,49,999])for(const mutation of ['NONE','ARMORED']){
  const f=stageFixture(index);f.roster.beginStageEconomy(f.stage,f.rooms,mutation);
  const budget=roomBudgets(f.stage,f.rooms,mutation);let total=0;
  for(const room of budget){
   for(let i=0;i<room.requiredKills+20;i++)assert.equal(f.roster.rewardForKill(room.roomId,100,false),0);
   for(let i=0;i<room.requiredKills;i++)total+=f.roster.rewardForKill(room.roomId,100,true);
   assert.equal(f.roster.rewardForKill(room.roomId,100,true),0,'exhausted kill pool');
   total+=f.roster.rewardForRoom(room.roomId,10000);
   assert.equal(f.roster.rewardForRoom(room.roomId,10000),0,'duplicate clear');
  }
  assert.equal(total,Math.round(endlessStageBudget(index)*(mutation==='NONE'?1:1.1)));
 }
 assert.equal(endlessStageBudget(17),3367);
 assert.equal(stageFixture().roster.rewardForRoom('unknown',10000),0,'unknown budget sources fail closed');
});

test('unpaid kill remainders settle once, receipts survive restoration, legacy stages keep old rewards',()=>{
 const f=stageFixture(),room=f.rooms.find(r=>r.type==='COMBAT'),budget=roomBudgets(f.stage,f.rooms,'NONE').find(r=>r.roomId===room.id);
 const kill=f.roster.rewardForKill(room.id,50,true),clear=f.roster.rewardForRoom(room.id,500);
 assert.equal(kill+clear,budget.kill+budget.clear);room.cleared=true;
 const restored=new SquadRoster();restored.restore(f.roster.snapshot(),17);restored.bindStageEconomy(f.stage,f.rooms,'NONE');
 assert.equal(restored.rewardForKill(room.id,50,true),0);assert.equal(restored.rewardForRoom(room.id,500),0);
 assert.equal(validEndlessEconomy(restored.endlessEconomy,f.stage,f.rooms,'NONE'),true);
 const forged=structuredClone(restored.endlessEconomy);forged.rooms[0].kills=999999;assert.equal(validEndlessEconomy(forged,f.stage,f.rooms,'NONE'),false);
 const legacy=f.roster.snapshot();delete legacy.endlessEconomy;restored.restore(legacy,17);
 assert.equal(restored.rewardForKill(room.id,50,false),50);assert.equal(restored.rewardForRoom(room.id,500),500);
 restored.beginStageEconomy(getStageDefinition(18),new RoomGridManager(getStageDefinition(18)).grid.flat().filter(Boolean),'NONE');
 assert.ok(restored.endlessEconomy);
});

test('research improves actual damage, health and healing once without buying HP, shields or revivals',()=>{
 const f=fixture(['BASIC_LASER','HERBAL_PRIEST','EARTH_DEITY']);const {squad}=f;
 squad.roster.stageIndex=17;
 squad.health.currentHp=23;squad.drones[0].health.currentHp=1;squad.drones[1].health.takeDamage(10000);squad.drones[1].reviveAt=10000;
 const baseHero=squad.health.maxHp,baseDrone=squad.drones[0].health.maxHp;
 squad.roster.research={power:10,vitality:10};squad.syncRoster();
 const hp=researchMultiplier('vitality',10);
 assert.ok(Math.abs(squad.health.maxHp-baseHero*hp)<1e-8);assert.equal(squad.drones[0].health.maxHp,Math.round(baseDrone*hp));
 assert.equal(squad.health.currentHp,23);assert.equal(squad.drones[0].health.currentHp,1);assert.equal(squad.drones[1].health.currentHp,0);assert.equal(squad.drones[1].reviveAt,10000);
 assert.equal(squad.drones[1].active,false);
 for(let i=0;i<10;i++)squad.syncRoster();assert.ok(Math.abs(squad.health.maxHp-baseHero*hp)<1e-8);
 const healed=squad.health.currentHp;assert.equal(squad.castCommandHeal(true),true);assert.equal(squad.health.currentHp-healed,Math.round(10*hp));
 const max=squad.health.maxHp;squad.recordHeroKill('unit',10000);const level=squad.hero.level;squad.syncRoster();
 assert.ok(squad.health.maxHp>max);const leveled=squad.health.maxHp;squad.syncRoster();assert.equal(squad.hero.level,level);assert.equal(squad.health.maxHp,leveled);
});

test('hero shots, unit shots and fixed burn use research once, while speed and defense stay capped',()=>{
 const shotsAt=research=>{
  const f=fixture(['BASIC_LASER']);f.squad.roster.research={power:research,vitality:0};f.squad.syncRoster();
  f.enemies.getChildren=()=>[{active:true,x:400,y:650,lifeId:1}];f.update(1000);
  return{hero:f.heroShots[0].damage,unit:f.shots[0].damage,squad:f.squad};
 };
 const before=shotsAt(0),after=shotsAt(10),power=researchMultiplier('power',10);
 assert.equal(after.hero,Math.round(before.hero*power));assert.equal(after.unit,Math.round(before.unit*power));
 const f=fixture(['LAVA_GOLEM']);f.squad.roster.research={power:10,vitality:10};f.squad.syncRoster();
 const target={active:true,x:400,y:650,burn:{apply:damage=>{target.damage=damage;}}};f.enemies.getChildren=()=>[target];f.update(5000);
 const base=fixture(['LAVA_GOLEM']),other={active:true,x:400,y:650,burn:{apply:damage=>{other.damage=damage;}}};base.enemies.getChildren=()=>[other];base.update(5000);
 assert.equal(target.damage,Math.round(other.damage*power));
 assert.equal(after.squad.health.damageReduction,before.squad.health.damageReduction);
});

test('upgraded saves validate research, budgets and ally HP; old saves default to zero without rewriting',()=>{
 const {checkpoint,stage,rooms}=savedFixture();assert.equal(isRunCheckpoint(checkpoint),true);
 checkpoint.roster.research={power:10,vitality:10};
 checkpoint.unitHealth.forEach(unit=>unit.currentHp=upgradedUnitMaxHp('BASIC_LASER',1,researchMultiplier('vitality',10)));
 assert.equal(isRunCheckpoint(checkpoint),true);
 for(const change of [d=>d.roster.research.power=-1,d=>d.roster.research.vitality=Infinity,d=>d.roster.endlessEconomy.stageIndex=5,d=>d.roster.endlessEconomy.rooms[0].claimed=true,d=>d.roster.endlessEconomy.rooms.pop()]){
  const bad=structuredClone(checkpoint);change(bad);assert.equal(isRunCheckpoint(bad),false,change.toString());
 }
 const data=new Map(),store={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)},manager=new RunSaveManager(store);
 assert.equal(manager.save(checkpoint),true);assert.deepEqual(manager.load().checkpoint,checkpoint);
 const old=structuredClone(checkpoint);delete old.roster.research;delete old.roster.endlessEconomy;old.unitHealth.forEach(unit=>unit.currentHp=35);
 assert.equal(manager.save(old),true);const raw=[...data];const loaded=manager.load().checkpoint;assert.deepEqual([...data],raw);
 const roster=new SquadRoster();roster.restore(loaded.roster,17);assert.deepEqual(roster.research,{power:0,vitality:0});assert.equal(roster.endlessEconomy,undefined);
 assert.equal(validEndlessEconomy(checkpoint.roster.endlessEconomy,stage,rooms,'NONE'),true);
});

test('fixed endless combat floors preserve campaign, mutation risks and mobile caps',()=>{
 for(let index=0;index<5;index++)assert.deepEqual(endlessCombatScaling(index,getStageScaling(index)),getStageScaling(index));
 for(const index of [5,17,49,999]){
  const base=getStageScaling(index),scaled=endlessCombatScaling(index,base);
  assert.ok(scaled.bossHpMult>=base.bossHpMult);assert.ok(scaled.enemyHpMult>=base.enemyHpMult);
  assert.equal(scaled.maxActiveEnemies,base.maxActiveEnemies);assert.equal(scaled.enemySpeedMult,base.enemySpeedMult);assert.ok(scaled.bossHpMult<=1000);assert.ok(scaled.bossDamageMult<=20);
 }
 const base=endlessCombatScaling(17,getStageScaling(17));const armored=endlessCombatScaling(17,getStageScaling(17,'ARMORED'),'ARMORED');assert.ok(armored.bossHpMult>base.bossHpMult);
});

test('one-slot combat supplies are atomic, survive safe saves, and cannot be stacked or reused',()=>{
 const {roster}=stageFixture();const quote=roster.combatSupplyQuote('POWER'),before=roster.snapshot();
 assert.equal(roster.buyCombatSupply(quote,()=>false),false);assert.deepEqual(roster.snapshot(),before);
 assert.equal(roster.buyCombatSupply(quote),true);assert.equal(roster.buyCombatSupply(quote),false);assert.equal(roster.combatSupplyQuote('WARD'),null);
 assert.equal(roster.minerals,before.minerals-270);
 const restored=new SquadRoster();restored.restore(roster.snapshot(),17);assert.equal(restored.combatSupply,'POWER');
 assert.equal(restored.activateCombatSupply('fight'), 'POWER');assert.equal(restored.activateCombatSupply('fight'),undefined);
 assert.equal(restored.combatSupplyQuote('WARD'),null);restored.finishCombatSupply('other');assert.ok(restored.activeCombatSupply);
 restored.finishCombatSupply('fight');assert.equal(restored.activeCombatSupply,undefined);assert.ok(restored.combatSupplyQuote('WARD'));
 const old=new SquadRoster();old.stageIndex=17;assert.equal(old.serviceCost('HEAL'),40);assert.equal(old.serviceCost('REVIVE'),30);
 assert.equal(roster.serviceCost('HEAL'),203);assert.equal(roster.serviceCost('REVIVE'),169);
 assert.equal(roster.payService('HEAL',40),false);
});

test('power supplies multiply shots once and ward supplies protect survivors without healing or reviving',()=>{
 const attack=active=>{
  const f=fixture(['BASIC_LASER']);f.squad.roster.stageIndex=5;f.squad.roster.research={power:10,vitality:0};
  if(active){f.squad.roster.combatSupply='POWER';f.squad.beginCombatSupply('fight');}else f.squad.syncRoster();
  f.enemies.getChildren=()=>[{active:true,x:400,y:650,lifeId:1}];f.update(1000);return f;
 };
 const base=attack(false),boosted=attack(true);assert.equal(boosted.heroShots[0].damage,Math.round(8*researchMultiplier('power',10)*1.1));
 // Rounding at the weapon boundary may differ by one from multiplying an already-rounded shot.
 assert.ok(Math.abs(boosted.shots[0].damage-base.shots[0].damage*1.1)<1.1);
 boosted.squad.roster.finishCombatSupply('fight');boosted.squad.syncRoster();assert.equal(boosted.squad.roster.activeCombatSupply,undefined);
 const f=fixture(['BASIC_LASER','BASIC_LASER']);f.squad.roster.combatSupply='WARD';f.squad.health.currentHp=23;
 f.squad.drones[1].health.currentHp=0;f.squad.drones[1].reviveAt=12345;
 f.squad.beginCombatSupply('fight');assert.equal(f.squad.health.currentHp,23);assert.equal(f.squad.health.shieldHp,15);
 assert.equal(f.squad.drones[0].health.shieldHp,11);assert.equal(f.squad.drones[1].health.shieldHp,0);assert.equal(f.squad.drones[1].reviveAt,12345);
 f.squad.beginCombatSupply('fight');assert.equal(f.squad.health.shieldHp,15);
 f.squad.health.update(8000,0);assert.equal(f.squad.health.shieldHp,0);
 f.squad.health.applyShield(30,12000);f.squad.health.update(12000,0);assert.equal(f.squad.health.shieldHp,0,'later timed shields must not inherit an encounter-long expiry');
 f.squad.roster.finishCombatSupply('fight');f.squad.clearCombatEffects();assert.equal(f.squad.health.shieldHp,0);
 const {checkpoint}=savedFixture();checkpoint.roster.combatSupply='WARD';assert.equal(isRunCheckpoint(checkpoint),true);
 checkpoint.roster.combatSupply='invalid';assert.equal(isRunCheckpoint(checkpoint),false);
});
