import type { EndlessEconomySnapshot, MutationId, RoomNode, StageDef } from '../types/game';
import { endlessStageBudget } from '../config/researchData';
import { MUTATIONS } from '../config/mutationData';
import { waveEnemyTypes } from './EncounterRules';

export interface RoomBudget { roomId: string; kill: number; clear: number; requiredKills: number }

/** Integer allocation is stable across save/restore; party strength and wallet never affect it. */
export function roomBudgets(stage: StageDef, rooms: readonly RoomNode[], mutation: MutationId): RoomBudget[] {
  const total = Math.round(endlessStageBudget(stage.index) * MUTATIONS[mutation].reward);
  // Route model: 25% undershot the proposal's boss-route income at S18.
  const boss = Math.floor(total * .35), pool = total - boss;
  const combat = rooms.filter(room => room.type === 'COMBAT' || room.type === 'ELITE').sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const weights = combat.reduce((sum, room) => sum + (room.type === 'ELITE' ? 3 : 2), 0);
  let assigned = 0, cumulative = 0;
  const budgets = combat.map(room => {
    cumulative += room.type === 'ELITE' ? 3 : 2;
    const end = Math.floor(pool * cumulative / weights), pot = end - assigned;
    assigned = end;
    const kill = Math.floor(pot * .3);
    let requiredKills = 0;
    for (let wave = 1; wave <= room.waveCount; wave++) requiredKills += waveEnemyTypes(stage, room, wave, room.waveCount).length;
    return { roomId: room.id, kill, clear: pot - kill, requiredKills };
  });
  const bossRoom = rooms.find(room => room.type === 'BOSS');
  if (bossRoom) budgets.push({ roomId: bossRoom.id, kill: 0, clear: boss, requiredKills: 0 });
  return budgets;
}

export function createEndlessEconomy(stage: StageDef, rooms: readonly RoomNode[], mutation: MutationId): EndlessEconomySnapshot {
  return { version: 1, stageIndex: stage.index, mutation,
    rooms: roomBudgets(stage, rooms, mutation).map(({ roomId }) => ({ roomId, kills: 0, claimed: false })) };
}

export function copyEndlessEconomy(value: EndlessEconomySnapshot): EndlessEconomySnapshot {
  return { ...value, rooms: value.rooms.map(receipt => ({ ...receipt })) };
}

export function validEndlessEconomy(value: unknown, stage: StageDef, rooms: readonly RoomNode[], mutation: MutationId): value is EndlessEconomySnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value) || stage.index < 5) return false;
  const saved = value as EndlessEconomySnapshot;
  if (saved.version !== 1 || saved.stageIndex !== stage.index || saved.mutation !== mutation || !Array.isArray(saved.rooms)) return false;
  const budgets = roomBudgets(stage, rooms, mutation);
  if (saved.rooms.length !== budgets.length) return false;
  const ids = new Set<string>();
  return saved.rooms.every(receipt => {
    if (!receipt || typeof receipt !== 'object' || ids.has(receipt.roomId)) return false;
    ids.add(receipt.roomId);
    const budget = budgets.find(item => item.roomId === receipt.roomId), room = rooms.find(item => item.id === receipt.roomId);
    return !!budget && !!room && Number.isSafeInteger(receipt.kills) && receipt.kills >= 0 && receipt.kills <= budget.requiredKills
      && typeof receipt.claimed === 'boolean' && receipt.claimed === room.cleared
      && (receipt.claimed || receipt.kills === 0);
  });
}
