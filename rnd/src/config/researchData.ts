import type { ResearchId, ResearchLevels } from '../types/game';

export const RESEARCH_IDS: readonly ResearchId[] = ['power', 'vitality'];
export const RESEARCH_NAMES: Record<ResearchId, string> = { power: '화력 연구', vitality: '생존 연구' };
export const emptyResearch = (): ResearchLevels => ({ power: 0, vitality: 0 });

/** No gameplay level cap. Refuse quotes outside the currency's safe integer range. */
export function researchCost(totalLevel: number): number | null {
  if (!Number.isSafeInteger(totalLevel) || totalLevel < 0) return null;
  const cost = Math.ceil(350 * (1 + .08 * totalLevel) ** 1.6);
  return Number.isSafeInteger(cost) && cost > 0 ? cost : null;
}
export function isResearchLevels(value: unknown): value is ResearchLevels {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const ranks = value as Record<string, unknown>;
  return Object.keys(ranks).length === 2 && RESEARCH_IDS.every(id => Number.isSafeInteger(ranks[id]) && (ranks[id] as number) >= 0)
    && researchCost((ranks.power as number) + (ranks.vitality as number)) !== null;
}
export function researchMultiplier(id: ResearchId, level: number): number {
  return id === 'power' ? (1 + .04 * level) ** 1.5 : (1 + .05 * level) ** 1.2;
}
/** UI stage S6 = depth 6, internal stageIndex 5. */
export function endlessStageBudget(stageIndex: number): number {
  if (!Number.isSafeInteger(stageIndex) || stageIndex < 5) throw new RangeError('Endless budget requires a supported endless stage');
  const referenceLevel = Math.floor(1.5 * Math.max(0, stageIndex - 5));
  const cost = researchCost(referenceLevel);
  if (cost === null) throw new RangeError('Endless budget exceeds the safe currency range');
  const budget = Math.round(Math.max(1500, 1.5 * cost / .65));
  if (!Number.isSafeInteger(budget)) throw new RangeError('Endless budget exceeds the safe currency range');
  return budget;
}
