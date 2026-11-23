import {mkdir,writeFile} from 'node:fs/promises';
import {load} from './lib/load-typescript.mjs';
const {getStageDefinition,stageClearReward}=load('src/config/stageData.ts');
const {RoomGridManager}=load('src/systems/RoomGridManager.ts');
const {SquadRoster}=load('src/systems/SquadRoster.ts');
const {killReward,roomClearReward,waveEnemyTypes}=load('src/systems/EncounterRules.ts');
const {seededRandom}=load('src/systems/EconomySimulation.ts');
const {endlessStageBudget}=load('src/config/researchData.ts');
const rows=[];
for(const index of [5,11,17,22,29,49]){
 const samples=[];
 for(let seed=1;seed<=32;seed++){
  const stage=getStageDefinition(index),grid=new RoomGridManager(stage,undefined,seededRandom(seed)),rooms=grid.grid.flat().filter(Boolean),boss=rooms.find(r=>r.type==='BOSS');
  const queue=[grid.getCurrentRoom()],previous=new Map([[queue[0].id,null]]);
  for(const r of queue)for(const [dx,dy]of [[0,-1],[0,1],[-1,0],[1,0]]){const next=grid.grid[r.gridY+dy]?.[r.gridX+dx];if(next&&!previous.has(next.id)){previous.set(next.id,r);queue.push(next);}}
  const path=[];for(let r=boss;r;r=previous.get(r.id))path.unshift(r);
  const income=(route,budgeted)=>{
   const roster=new SquadRoster(0);roster.stageIndex=index;if(budgeted)roster.beginStageEconomy(stage,rooms,'NONE');let income=0,kills=0;
   for(const room of route){
    if(!['COMBAT','ELITE','BOSS'].includes(room.type))continue;
    for(let wave=1;wave<=room.waveCount;wave++)for(const id of waveEnemyTypes(stage,room,wave,room.waveCount)){income+=roster.rewardForKill(room.id,killReward(id,index),true);kills++;}
    income+=roster.rewardForRoom(room.id,room.type==='BOSS'?stageClearReward(stage):roomClearReward(room.type,index));
   }
   return{income,kills};
  };
  samples.push({oldAll:income(rooms,false).income,newAll:income(rooms,true).income,oldPath:income(path,false).income,newPath:income(path,true).income});
 }
 const range=key=>({min:Math.min(...samples.map(s=>s[key])),max:Math.max(...samples.map(s=>s[key]))});
 rows.push({stage:index+1,budget:endlessStageBudget(index),oldAll:range('oldAll'),newAll:range('newAll'),oldPath:range('oldPath'),newPath:range('newPath')});
}
const strategies=[];
for(const strategy of ['power','vitality','balanced']){
 const roster=new SquadRoster(0);let spent=0,income=0,remaining=0;
 for(let index=5;index<50;index++){
  roster.stageIndex=index;const grant=endlessStageBudget(index);roster.minerals+=grant;income+=grant;
  remaining+=Math.floor(grant*.65);
  while(true){const id=strategy==='balanced'?(roster.research.power<=2*roster.research.vitality?'power':'vitality'):strategy,quote=roster.researchQuote(id);
   if(!quote||quote.cost>remaining)break;if(!roster.buyResearch(quote))throw Error('Unexpected model transaction failure');remaining-=quote.cost;spent+=quote.cost;}
 }
 strategies.push({strategy,research:roster.research,income,spent,spendingRatio:spent/income,balance:roster.minerals});
}
const report={scope:'32 seeds; required spawns only; no mutation/circle/supply/sales/vouchers; routes do not model survival; research allowance is 65% cumulative income carried between stages, excluding all other expenses',rows,strategies};
await mkdir('artifacts/endless-growth-20261123',{recursive:true});await writeFile('artifacts/endless-growth-20261123/economy.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
