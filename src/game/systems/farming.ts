import { CROP_IDS, getCropDef, getCropDurationMs } from '../config/crops';
import { GAME_CONFIG } from '../config/gameConfig';
import { getCropDef as getDef } from '../config/crops';
import { formatMoney } from './economy';
import { debit } from './economy';
import { addItems, canStore } from './inventory';
import type { CropId, GameState, ItemId, PlantedCrop } from '../core/types';
import type { CropDef } from '../config/crops';

export type CropVisualStage = 1 | 2 | 3 | 4;

export interface CropProgress {
  cropId: CropId;
  progress: number;
  /** 1 = sprout, 2 = growing, 3 = ripening, 4 = ready to harvest. */
  stage: CropVisualStage;
  ready: boolean;
  elapsedMs: number;
  remainingMs: number;
  durationMs: number;
  readyAt: number;
}

/**
 * Pure, timestamp-based growth calculation. The same function drives live
 * rendering and offline progression after the browser was closed.
 *
 * Growth never uses background timers for authoritative state; elapsed time is
 * always clamped to a valid, non-negative range to prevent negative progress.
 */
export function getCropProgress(
  crop: PlantedCrop | null | undefined,
  now: number,
  speed: number = GAME_CONFIG.time.gameSpeed,
): CropProgress | null {
  if (!crop) return null;
  const def = getDef(crop.cropId);
  if (!def) return null;

  const safeNow = Number.isFinite(now) ? now : Date.now();
  const safePlanted = Number.isFinite(crop.plantedAt) ? crop.plantedAt : safeNow;
  // Guard against negative elapsed time (clock changes or corrupt timestamps).
  const elapsedMs = Math.max(0, safeNow - safePlanted);
  const durationMs = getCropDurationMs(def, speed);
  const progress = Math.min(1, Math.max(0, elapsedMs / durationMs));
  const thresholds = def.stageThresholds;

  let stage: CropVisualStage = 1;
  if (progress >= thresholds[3]) stage = 4;
  else if (progress >= thresholds[2]) stage = 3;
  else if (progress >= thresholds[1]) stage = 2;

  return {
    cropId: def.id,
    progress,
    stage,
    ready: progress >= 1,
    elapsedMs,
    remainingMs: Math.max(0, durationMs - elapsedMs),
    durationMs,
    readyAt: safePlanted + durationMs,
  };
}

export function formatRemaining(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

export interface PlantOutcome {
  state: GameState | null;
  error?: string;
  buildingId: string;
  crop?: CropDef;
  costCents?: number;
}

/** Plant a crop in an empty field, charging the seed cost atomically. */
export function plantCrop(
  state: GameState,
  buildingId: string,
  cropId: CropId,
  now: number = Date.now(),
): PlantOutcome {
  const safeNow = Number.isFinite(now) ? now : Date.now();
  if (!CROP_IDS.includes(cropId)) {
    return { state: null, error: 'That crop is not available.', buildingId };
  }
  const def = getCropDef(cropId);
  if (!def) {
    return { state: null, error: 'That crop is not available.', buildingId };
  }
  const building = state.buildings.find((item) => item.id === buildingId);
  if (!building) {
    return { state: null, error: 'That field could not be found.', buildingId };
  }
  if (building.type !== 'field') {
    return { state: null, error: 'You can only plant crops in a field.', buildingId };
  }
  if (building.crop) {
    return { state: null, error: 'This field already has a crop growing.', buildingId };
  }
  if (state.player.level < def.requiredLevel) {
    return {
      state: null,
      error: `Reach level ${def.requiredLevel} to plant ${def.name}.`,
      buildingId,
    };
  }
  const charged = debit(
    state,
    def.seedCostCents,
    'seed_purchase',
    `Bought ${def.name} seeds`,
    safeNow,
    building.id,
  );
  if (!charged) {
    return {
      state: null,
      error: `Not enough money for ${def.name} seeds (${formatMoney(def.seedCostCents)}).`,
      buildingId,
    };
  }

  const nextBuildings = charged.buildings.map((item) =>
    item.id === buildingId
      ? { ...item, crop: { cropId, plantedAt: safeNow } }
      : item,
  );

  return {
    state: {
      ...charged,
      buildings: nextBuildings,
      stats: { ...charged.stats, cropsPlanted: charged.stats.cropsPlanted + 1 },
    },
    buildingId,
    crop: def,
    costCents: def.seedCostCents,
  };
}

export interface HarvestOutcome {
  state: GameState | null;
  error?: string;
  buildingId: string;
  cropId?: CropId;
  itemId?: ItemId;
  cropName?: string;
  quantity?: number;
  /** Remaining growth time when harvest was attempted too early. */
  remainingMs?: number;
}

/** Harvest a ready field. Inventory capacity is checked before any mutation. */
export function harvestCrop(
  state: GameState,
  buildingId: string,
  now: number = Date.now(),
): HarvestOutcome {
  const building = state.buildings.find((item) => item.id === buildingId);
  if (!building) {
    return { state: null, error: 'That field could not be found.', buildingId };
  }
  if (building.type !== 'field' || !building.crop) {
    return { state: null, error: 'Nothing is growing in this field.', buildingId };
  }
  const progress = getCropProgress(building.crop, now);
  if (!progress) {
    return { state: null, error: 'This crop could not be identified.', buildingId };
  }
  const def = getCropDef(building.crop.cropId);
  if (!def) {
    return { state: null, error: 'This crop could not be identified.', buildingId };
  }
  if (!progress.ready) {
    return {
      state: null,
      error: `${def.name} is still growing — ${formatRemaining(progress.remainingMs)} left.`,
      buildingId,
      cropId: def.id,
      remainingMs: progress.remainingMs,
    };
  }
  if (!canStore(state, def.yieldQuantity)) {
    return {
      state: null,
      error: 'Warehouse is full. Sell some crops or build another warehouse.',
      buildingId,
      cropId: def.id,
    };
  }

  const withItems = addItems(state, def.yieldItemId, def.yieldQuantity);
  const nextBuildings = withItems.buildings.map((item) =>
    item.id === buildingId ? { ...item, crop: null } : item,
  );

  return {
    state: {
      ...withItems,
      buildings: nextBuildings,
      stats: {
        ...withItems.stats,
        cropsHarvested: withItems.stats.cropsHarvested + 1,
      },
    },
    buildingId,
    cropId: def.id,
    itemId: def.yieldItemId,
    cropName: def.name,
    quantity: def.yieldQuantity,
  };
}
