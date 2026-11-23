import type { StageScaling, MutationId } from '../types/game';
import { MUTATIONS } from './mutationData';
import { ENEMY_SPECS } from './gameData';
import { ENDLESS_CAPS } from './stageData';
import { researchMultiplier } from './researchData';

/** Fixed reference party, not live player DPS. Calibrated with stationary Phaser contacts. */
export function endlessCombatScaling(index: number, base: StageScaling, mutation: MutationId = 'NONE'): StageScaling {
  if (index < 5) return { ...base };
  const depth = index - 5;
  const finiteGrowth = 1 + .45 * Math.min(depth, 12) + .28 * Math.min(Math.max(depth - 12, 0), 12);
  const referenceDps = 800 * finiteGrowth * researchMultiplier('power', depth);
  // Local room-depth HP (up to 1.4 for bosses) remains a separate, visible challenge.
  const bossFloor = referenceDps * 35 * MUTATIONS[mutation].hp / ENEMY_SPECS.BOSS_CORE.maxHp;
  return { ...base,
    enemyHpMult: Math.min(base.enemyHpMult * 1.2, ENDLESS_CAPS.hp),
    bossHpMult: Math.min(Math.max(base.bossHpMult, bossFloor), ENDLESS_CAPS.hp),
    enemyDamageMult: Math.min(base.enemyDamageMult * 1.1, ENDLESS_CAPS.damage),
    bossDamageMult: Math.min(base.bossDamageMult * 1.15, ENDLESS_CAPS.damage) };
}
