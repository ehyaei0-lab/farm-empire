import {
  CHICKEN_CONFIG,
  createCoopState,
  getCoopCycleDurationMs,
  getCoopLevelDef,
  getCoopUpgradeCostCents,
  getNextCoopLevelDef,
} from '../config/chickens';
import type { ChickenCoopState, GameState } from '../core/types';
import { buyItem, debit, formatMoney } from './economy';
import { addItems, getAvailableCapacity, getItemCount, removeItems } from './inventory';

export interface CoopCycleInfo {
  coop: ChickenCoopState;
  progress: number;
  remainingMs: number;
  cycleDurationMs: number;
}

function safeNow(now: number): number {
  return Number.isFinite(now) ? Math.max(0, Math.floor(now)) : Date.now();
}

function clampCare(value: number): number {
  if (!Number.isFinite(value)) return CHICKEN_CONFIG.minCare;
  return Math.max(
    CHICKEN_CONFIG.minCare,
    Math.min(CHICKEN_CONFIG.maxCare, Math.round(value)),
  );
}

/**
 * Derive the current coop state from timestamps.
 *
 * Each completed cycle consumes feed for every hen. Fed cycles add eggs and
 * recover health/happiness; unfed cycles add no eggs and reduce both. Work is
 * batched across any number of offline cycles, so reopening after days is cheap
 * and deterministic. Calling this repeatedly with the same `now` changes
 * nothing, which is the core duplicate-reward safeguard.
 */
export function settleCoopState(
  coop: ChickenCoopState,
  now: number,
): ChickenCoopState {
  const currentNow = safeNow(now);
  const cycleDurationMs = getCoopCycleDurationMs();
  const lastSettledAt = Number.isFinite(coop.lastSettledAt)
    ? Math.max(0, coop.lastSettledAt)
    : currentNow;
  const elapsedMs = Math.max(0, currentNow - lastSettledAt);
  const cycles = Math.floor(elapsedMs / cycleDurationMs);
  if (cycles <= 0) return coop;

  const chickens = Math.max(0, Math.floor(coop.chickens));
  const feedStock = Math.max(0, Math.floor(coop.feedStock));
  const pendingEggs = Math.max(0, Math.floor(coop.pendingEggs));
  let health = clampCare(coop.health);
  let happiness = clampCare(coop.happiness);
  let nextFeedStock = feedStock;
  let nextPendingEggs = pendingEggs;

  if (chickens > 0) {
    const feedPerCycle = chickens * CHICKEN_CONFIG.feedPerChickenPerCycle;
    const fedCycles =
      feedPerCycle > 0 ? Math.min(cycles, Math.floor(feedStock / feedPerCycle)) : 0;
    const unfedCycles = cycles - fedCycles;

    if (fedCycles > 0) {
      nextFeedStock = feedStock - fedCycles * feedPerCycle;
      nextPendingEggs =
        pendingEggs +
        fedCycles * chickens * CHICKEN_CONFIG.eggsPerChickenPerCycle;
      health = clampCare(health + fedCycles * CHICKEN_CONFIG.fedHealthGain);
      happiness = clampCare(
        happiness + fedCycles * CHICKEN_CONFIG.fedHappinessGain,
      );
    }
    if (unfedCycles > 0) {
      health = clampCare(health - unfedCycles * CHICKEN_CONFIG.unfedHealthLoss);
      happiness = clampCare(
        happiness - unfedCycles * CHICKEN_CONFIG.unfedHappinessLoss,
      );
    }
  }

  return {
    ...coop,
    chickens,
    feedStock: nextFeedStock,
    pendingEggs: nextPendingEggs,
    health,
    happiness,
    lastSettledAt: lastSettledAt + cycles * cycleDurationMs,
  };
}

/** Settle every coop in the state exactly once up to `now`. */
export function settleAllCoops(
  state: GameState,
  now: number,
): GameState {
  const currentNow = safeNow(now);
  let changed = false;
  const buildings = state.buildings.map((building) => {
    if (building.type !== 'coop') return building;
    const base = building.chickenCoop ?? createCoopState(currentNow);
    const settled = settleCoopState(base, currentNow);
    if (settled === building.chickenCoop) return building;
    changed = true;
    return { ...building, chickenCoop: settled };
  });
  return changed ? { ...state, buildings } : state;
}

/** Projected flock state and current cycle progress for UI display. */
export function getCoopCycleInfo(
  coop: ChickenCoopState,
  now: number,
): CoopCycleInfo {
  const currentNow = safeNow(now);
  const settled = settleCoopState(coop, currentNow);
  const cycleDurationMs = getCoopCycleDurationMs();
  const sinceLast = Math.max(0, currentNow - settled.lastSettledAt);
  const clampedSince = Math.min(cycleDurationMs, sinceLast);
  return {
    coop: settled,
    progress: cycleDurationMs > 0 ? clampedSince / cycleDurationMs : 0,
    remainingMs: Math.max(0, cycleDurationMs - clampedSince),
    cycleDurationMs,
  };
}

export interface BuyChickenOutcome {
  state: GameState | null;
  error?: string;
  buildingId: string;
  costCents?: number;
  chickens?: number;
  capacity?: number;
}

/** Buy one hen and house it, checking coop capacity and money atomically. */
export function buyChicken(
  state: GameState,
  buildingId: string,
  now: number = Date.now(),
): BuyChickenOutcome {
  const currentNow = safeNow(now);
  const settledState = settleAllCoops(state, currentNow);
  const building = settledState.buildings.find((item) => item.id === buildingId);
  if (!building) {
    return { state: null, error: 'That chicken coop could not be found.', buildingId };
  }
  if (building.type !== 'coop') {
    return { state: null, error: 'Hens can only live in a chicken coop.', buildingId };
  }
  const current = building.chickenCoop ?? createCoopState(currentNow);
  const levelDef = getCoopLevelDef(current.level);
  if (current.chickens >= levelDef.capacity) {
    return {
      state: null,
      error: `The coop is full (${current.chickens}/${levelDef.capacity}). Upgrade it or build another coop.`,
      buildingId,
      chickens: current.chickens,
      capacity: levelDef.capacity,
    };
  }
  if (settledState.player.moneyCents < CHICKEN_CONFIG.purchaseCostCents) {
    return {
      state: null,
      error: `Not enough money for a hen (${formatMoney(CHICKEN_CONFIG.purchaseCostCents)}).`,
      buildingId,
    };
  }
  const charged = debit(
    settledState,
    CHICKEN_CONFIG.purchaseCostCents,
    'animal_purchase',
    'Bought a hen',
    currentNow,
    building.id,
  );
  if (!charged) {
    return { state: null, error: 'Not enough money for a hen.', buildingId };
  }

  const updated: ChickenCoopState = {
    ...current,
    chickens: current.chickens + 1,
    // A newly housed hen begins a fresh cycle at purchase time so it does not
    // receive eggs for time that passed before it arrived.
    lastSettledAt: currentNow,
  };

  return {
    state: {
      ...charged,
      buildings: charged.buildings.map((item) =>
        item.id === buildingId ? { ...item, chickenCoop: updated } : item,
      ),
    },
    buildingId,
    costCents: CHICKEN_CONFIG.purchaseCostCents,
    chickens: updated.chickens,
    capacity: levelDef.capacity,
  };
}

export interface FillCoopOutcome {
  state: GameState | null;
  error?: string;
  buildingId: string;
  moved?: number;
  feedStock?: number;
  feedCapacity?: number;
}

/**
 * Move chicken feed from warehouse inventory into the coop trough.
 * Feed is a real inventory resource; nothing is created here.
 */
export function fillCoopFeed(
  state: GameState,
  buildingId: string,
  now: number = Date.now(),
): FillCoopOutcome {
  const currentNow = safeNow(now);
  const settledState = settleAllCoops(state, currentNow);
  const building = settledState.buildings.find((item) => item.id === buildingId);
  if (!building) {
    return { state: null, error: 'That chicken coop could not be found.', buildingId };
  }
  if (building.type !== 'coop') {
    return { state: null, error: 'That building is not a chicken coop.', buildingId };
  }
  const current = building.chickenCoop ?? createCoopState(currentNow);
  if (current.chickens <= 0) {
    return {
      state: null,
      error: 'Buy a hen before filling the feed trough.',
      buildingId,
      feedStock: current.feedStock,
      feedCapacity: getCoopLevelDef(current.level).feedCapacity,
    };
  }
  const levelDef = getCoopLevelDef(current.level);
  const space = levelDef.feedCapacity - current.feedStock;
  if (space <= 0) {
    return {
      state: null,
      error: 'The feed trough is already full.',
      buildingId,
      feedStock: current.feedStock,
      feedCapacity: levelDef.feedCapacity,
    };
  }
  const available = getItemCount(settledState, CHICKEN_CONFIG.feedItemId);
  if (available <= 0) {
    return {
      state: null,
      error: 'No chicken feed in the warehouse. Buy some feed first.',
      buildingId,
      feedStock: current.feedStock,
      feedCapacity: levelDef.feedCapacity,
    };
  }

  const moved = Math.min(space, available);
  const afterRemoval = removeItems(
    settledState,
    CHICKEN_CONFIG.feedItemId,
    moved,
  );
  if (!afterRemoval) {
    return { state: null, error: 'Chicken feed inventory changed.', buildingId };
  }
  const updated: ChickenCoopState = {
    ...current,
    feedStock: current.feedStock + moved,
  };
  return {
    state: {
      ...afterRemoval,
      buildings: afterRemoval.buildings.map((item) =>
        item.id === buildingId ? { ...item, chickenCoop: updated } : item,
      ),
    },
    buildingId,
    moved,
    feedStock: updated.feedStock,
    feedCapacity: levelDef.feedCapacity,
  };
}

export interface CollectEggsOutcome {
  state: GameState | null;
  error?: string;
  buildingId: string;
  collected?: number;
  remainingPending?: number;
}

/**
 * Collect laid eggs into warehouse inventory. Capacity is checked first; if
 * only part of the batch fits, the rest remains safely in the coop.
 */
export function collectEggs(
  state: GameState,
  buildingId: string,
  now: number = Date.now(),
): CollectEggsOutcome {
  const currentNow = safeNow(now);
  const settledState = settleAllCoops(state, currentNow);
  const building = settledState.buildings.find((item) => item.id === buildingId);
  if (!building) {
    return { state: null, error: 'That chicken coop could not be found.', buildingId };
  }
  if (building.type !== 'coop') {
    return { state: null, error: 'That building is not a chicken coop.', buildingId };
  }
  const current = building.chickenCoop ?? createCoopState(currentNow);
  const pending = Math.max(0, Math.floor(current.pendingEggs));
  if (pending <= 0) {
    return { state: null, error: 'No eggs ready to collect yet.', buildingId };
  }
  const availableSpace = getAvailableCapacity(settledState);
  if (availableSpace <= 0) {
    return {
      state: null,
      error: 'Warehouse is full. Sell some goods before collecting eggs.',
      buildingId,
    };
  }
  const collected = Math.min(pending, availableSpace);
  const withEggs = addItems(settledState, CHICKEN_CONFIG.eggItemId, collected);
  const updated: ChickenCoopState = {
    ...current,
    pendingEggs: pending - collected,
  };
  return {
    state: {
      ...withEggs,
      buildings: withEggs.buildings.map((item) =>
        item.id === buildingId ? { ...item, chickenCoop: updated } : item,
      ),
    },
    buildingId,
    collected,
    remainingPending: updated.pendingEggs,
  };
}

export interface UpgradeCoopOutcome {
  state: GameState | null;
  error?: string;
  buildingId: string;
  costCents?: number;
  newLevel?: number;
  capacity?: number;
  feedCapacity?: number;
}

/** Upgrade a coop to the next housing/trough level, preserving its flock. */
export function upgradeCoop(
  state: GameState,
  buildingId: string,
  now: number = Date.now(),
): UpgradeCoopOutcome {
  const currentNow = safeNow(now);
  const settledState = settleAllCoops(state, currentNow);
  const building = settledState.buildings.find((item) => item.id === buildingId);
  if (!building) {
    return { state: null, error: 'That chicken coop could not be found.', buildingId };
  }
  if (building.type !== 'coop') {
    return { state: null, error: 'That building is not a chicken coop.', buildingId };
  }
  const current = building.chickenCoop ?? createCoopState(currentNow);
  const nextLevel = getNextCoopLevelDef(current.level);
  const costCents = getCoopUpgradeCostCents(current.level);
  if (!nextLevel || costCents === null) {
    return {
      state: null,
      error: 'This coop is already fully upgraded.',
      buildingId,
      newLevel: current.level,
    };
  }
  if (settledState.player.moneyCents < costCents) {
    return {
      state: null,
      error: `Not enough money for the upgrade (${formatMoney(costCents)}).`,
      buildingId,
      costCents,
      newLevel: nextLevel.level,
    };
  }
  const charged = debit(
    settledState,
    costCents,
    'upgrade',
    `Upgraded Chicken Coop to level ${nextLevel.level}`,
    currentNow,
    building.id,
  );
  if (!charged) {
    return { state: null, error: 'Not enough money for the upgrade.', buildingId };
  }
  const updated: ChickenCoopState = {
    ...current,
    level: nextLevel.level,
  };
  return {
    state: {
      ...charged,
      buildings: charged.buildings.map((item) =>
        item.id === buildingId ? { ...item, chickenCoop: updated } : item,
      ),
    },
    buildingId,
    costCents,
    newLevel: nextLevel.level,
    capacity: nextLevel.capacity,
    feedCapacity: nextLevel.feedCapacity,
  };
}

/** Buy one configured bundle of chicken feed into warehouse storage. */
export function buyChickenFeed(
  state: GameState,
  now: number = Date.now(),
) {
  return buyItem(
    state,
    CHICKEN_CONFIG.feedItemId,
    CHICKEN_CONFIG.feedBundleQuantity,
    safeNow(now),
  );
}
