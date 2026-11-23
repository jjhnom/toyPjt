import type { CombatSupplyId } from '../types/game';
import { endlessStageBudget } from './researchData';
export const COMBAT_SUPPLY_IDS: readonly CombatSupplyId[] = ['POWER', 'WARD'];
export const COMBAT_SUPPLIES = {
  POWER: { name: '공격 보급', description: '다음 전투 방에서 본체·분대 공격 +10%' },
  WARD: { name: '방호 보급', description: '다음 전투 시작 시 생존 아군에게 최대 HP 15% 보호막 · 8초' }
} as const;
export const combatSupplyCost = (index: number): number => Math.ceil(endlessStageBudget(index) * .08);
export const isCombatSupplyId = (value: unknown): value is CombatSupplyId => value === 'POWER' || value === 'WARD';
