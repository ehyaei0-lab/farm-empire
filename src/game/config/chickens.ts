import type { ChickenCoopState } from '../core/types';
import { ITEM_DEFS } from './items';

export interface CoopLevelDef {
  level: number;
  /** Maximum number of hens that can live in this coop. */
  capacity: number;
  /** Maximum chicken feed that fits in the coop trough. */
  feedCapacity: number;
  /** Cost to upgrade from this level to the next, or null at max level. */
  upgradeCostCents: number | null;
}

/**
 * Coop upgrade ladder. Adding another entry is all that is needed to support
 * another upgrade; UI and systems read capacity, trough size and cost here.
 */
export const COOP_LEVELS: readonly CoopLevelDef[] = [
  { level: 1, capacity: 4, feedCapacity: 8, upgradeCostCents: 12_000 },
  { level: 2, capacity: 8, feedCapacity: 16, upgradeCostCents: 22_000 },
  { level: 3, capacity: 12, feedCapacity: 24, upgradeCostCents: null },
];

export const CHICKEN_CONFIG = {
  name: 'Hen',
  /** Cost of one hen, in integer cents. */
  purchaseCostCents: 3_000,
  /** Seconds between egg-laying cycles. */
  cycleSeconds: 45,
  feedItemId: 'chicken_feed' as const,
  eggItemId: 'egg' as const,
  /** Feed consumed per hen per completed cycle. */
  feedPerChickenPerCycle: 1,
  /** Eggs laid per hen per fed cycle. */
  eggsPerChickenPerCycle: 1,
  /** Feed bundle bought at market. */
  feedBundleQuantity: 10,
  /** Health/happiness at coop creation and when a flock is first established. */
  startingHealth: 75,
  startingHappiness: 70,
  /** Care recovery on each fed cycle. */
  fedHealthGain: 2,
  fedHappinessGain: 4,
  /** Care decay on each unfed cycle. */
  unfedHealthLoss: 4,
  unfedHappinessLoss: 8,
  maxCare: 100,
  minCare: 0,
} as const;

export type ChickenConfig = typeof CHICKEN_CONFIG;

export const COOP_LEVEL_COUNT = COOP_LEVELS.length;

export function clampCoopLevel(level: number): number {
  if (!Number.isFinite(level)) return 1;
  return Math.max(1, Math.min(COOP_LEVEL_COUNT, Math.floor(level)));
}

export function getCoopLevelDef(level: number): CoopLevelDef {
  const clamped = clampCoopLevel(level);
  return COOP_LEVELS[clamped - 1];
}

/** The next upgrade level, or null when the coop is fully upgraded. */
export function getNextCoopLevelDef(level: number): CoopLevelDef | null {
  const current = getCoopLevelDef(level);
  if (current.upgradeCostCents === null) return null;
  return COOP_LEVELS[current.level] ?? null;
}

/** Cost to reach the next level, or null at max level. */
export function getCoopUpgradeCostCents(level: number): number | null {
  return getCoopLevelDef(level).upgradeCostCents;
}

export function getCoopCycleDurationMs(): number {
  return CHICKEN_CONFIG.cycleSeconds * 1_000;
}

export function getFeedBundleCostCents(): number {
  const buyPrice = ITEM_DEFS[CHICKEN_CONFIG.feedItemId].baseBuyPriceCents ?? 0;
  return buyPrice * CHICKEN_CONFIG.feedBundleQuantity;
}

/** Initial state for a newly built or freshly migrated coop. */
export function createCoopState(now: number): ChickenCoopState {
  const safeNow = Number.isFinite(now) ? Math.max(0, Math.floor(now)) : Date.now();
  return {
    level: 1,
    chickens: 0,
    feedStock: 0,
    pendingEggs: 0,
    health: CHICKEN_CONFIG.startingHealth,
    happiness: CHICKEN_CONFIG.startingHappiness,
    lastSettledAt: safeNow,
  };
}
