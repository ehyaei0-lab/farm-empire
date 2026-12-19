import {
  BUILDING_DEFS,
  POND_TILES,
  ROAD_TILES,
  getBuildingDef,
} from '../config/buildings';
import {
  CHICKEN_CONFIG,
  COOP_LEVEL_COUNT,
  createCoopState,
  getCoopLevelDef,
} from '../config/chickens';
import { CROP_DEFS } from '../config/crops';
import { GAME_CONFIG } from '../config/gameConfig';
import { STARTER_GOALS } from '../config/goals';
import { ITEM_DEFS, ITEM_IDS } from '../config/items';
import { getLevelForXp } from '../config/progression';
import {
  FACTORY_CONFIG,
  getRecipeDef,
} from '../config/recipes';
import { GRID_H, GRID_W, footprintTiles } from '../core/iso';
import type {
  BuildingTypeId,
  ChickenCoopState,
  FactoryState,
  GameState,
  ItemId,
  LedgerEntry,
  LedgerKind,
  PlacedBuilding,
  PlantedCrop,
  PlayerSettings,
  PlayerStats,
  ProductionJob,
  RecipeId,
  Rect,
} from '../core/types';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isBuildingType(value: unknown): value is BuildingTypeId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BUILDING_DEFS, value);
}

function rectContains(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
}

const BLOCKED_TERRAIN = new Set<string>([
  ...ROAD_TILES.map((tile) => `${tile.x},${tile.y}`),
  ...POND_TILES.map((tile) => `${tile.x},${tile.y}`),
]);

const VALID_LEDGER_KINDS: ReadonlySet<LedgerKind> = new Set<LedgerKind>([
  'seed_purchase',
  'animal_purchase',
  'supply_purchase',
  'production_cost',
  'upgrade',
  'sale',
  'construction',
  'demolition_refund',
  'goal_reward',
  'level_reward',
]);

const VALID_GOAL_IDS = new Set(STARTER_GOALS.map((goal) => goal.id));
const VALID_ITEMS = new Set<string>(ITEM_IDS);

function readStat(value: unknown): number {
  return isNonNegativeInt(value) ? value : 0;
}

function readPlantedCrop(raw: unknown, now: number): PlantedCrop | null {
  if (!isRecord(raw)) return null;
  const cropId = raw.cropId;
  if (typeof cropId !== 'string' || !Object.prototype.hasOwnProperty.call(CROP_DEFS, cropId)) {
    return null;
  }
  if (typeof raw.plantedAt !== 'number' || !Number.isFinite(raw.plantedAt)) return null;
  // Clamp future timestamps to avoid negative elapsed time; growth itself also clamps.
  const plantedAt = Math.max(0, Math.min(Math.floor(now), Math.floor(raw.plantedAt)));
  return { cropId: cropId as PlantedCrop['cropId'], plantedAt };
}

function readSettings(raw: unknown): PlayerSettings {
  if (!isRecord(raw)) return { showGrid: false, ambience: true };
  return {
    showGrid: typeof raw.showGrid === 'boolean' ? raw.showGrid : false,
    ambience: typeof raw.ambience === 'boolean' ? raw.ambience : true,
  };
}

function readChickenCoop(raw: unknown, now: number): ChickenCoopState | null {
  if (!isRecord(raw)) return null;
  const { level, chickens, feedStock, pendingEggs, health, happiness, lastSettledAt } = raw;
  if (!isNonNegativeInt(level) || level < 1 || level > COOP_LEVEL_COUNT) return null;
  const levelDef = getCoopLevelDef(level);
  if (!isNonNegativeInt(chickens) || chickens > levelDef.capacity) return null;
  if (!isNonNegativeInt(feedStock) || feedStock > levelDef.feedCapacity) return null;
  if (!isNonNegativeInt(pendingEggs)) return null;
  if (!isNonNegativeInt(health) || health > CHICKEN_CONFIG.maxCare) return null;
  if (!isNonNegativeInt(happiness) || happiness > CHICKEN_CONFIG.maxCare) return null;
  if (!isNonNegativeNumber(lastSettledAt)) return null;
  // Future timestamps are clamped so elapsed time can never be negative.
  const safeLastSettledAt = Math.min(Math.floor(now), Math.floor(lastSettledAt));
  return {
    level,
    chickens,
    feedStock,
    pendingEggs,
    health,
    happiness,
    lastSettledAt: safeLastSettledAt,
  };
}

function readNullableTime(value: unknown, now: number): number | null | undefined {
  if (value === null) return null;
  if (!isNonNegativeNumber(value)) return undefined;
  return Math.min(Math.floor(now), Math.floor(value));
}

function readFactoryState(
  raw: unknown,
  buildingType: BuildingTypeId,
  now: number,
): FactoryState | null {
  if (!isRecord(raw)) return null;
  if (!Array.isArray(raw.queue)) return null;
  if (raw.queue.length > FACTORY_CONFIG.queueCapacity) return null;

  const autoProduce = typeof raw.autoProduce === 'boolean' ? raw.autoProduce : false;
  const paused = typeof raw.paused === 'boolean' ? raw.paused : false;
  let pausedAt: number | null = null;
  if (paused) {
    if (
      raw.pausedAt !== null &&
      raw.pausedAt !== undefined &&
      !isNonNegativeNumber(raw.pausedAt)
    ) {
      return null;
    }
    pausedAt = isNonNegativeNumber(raw.pausedAt)
      ? Math.min(Math.floor(now), Math.floor(raw.pausedAt))
      : Math.floor(now);
  }

  let selectedRecipeId: RecipeId | null = null;
  if (raw.selectedRecipeId !== null && raw.selectedRecipeId !== undefined) {
    if (typeof raw.selectedRecipeId !== 'string') return null;
    const recipe = getRecipeDef(raw.selectedRecipeId);
    if (!recipe || recipe.buildingType !== buildingType) return null;
    selectedRecipeId = recipe.id;
  }

  const queue: ProductionJob[] = [];
  const jobIds = new Set<string>();
  for (let index = 0; index < raw.queue.length; index += 1) {
    const candidate = raw.queue[index];
    if (!isRecord(candidate)) return null;
    const { id, recipeId } = candidate;
    if (typeof id !== 'string' || id.length === 0 || id.length > 160 || jobIds.has(id)) {
      return null;
    }
    if (typeof recipeId !== 'string') return null;
    const recipe = getRecipeDef(recipeId);
    if (!recipe || recipe.buildingType !== buildingType) return null;

    const startedAt = readNullableTime(candidate.startedAt, now);
    const completedAt = readNullableTime(candidate.completedAt, now);
    if (startedAt === undefined || completedAt === undefined) return null;
    // Only the queue head may be running or completed; later jobs wait.
    if (index > 0 && (startedAt !== null || completedAt !== null)) return null;
    if (completedAt !== null && (startedAt === null || completedAt < startedAt)) {
      return null;
    }

    jobIds.add(id);
    queue.push({ id, recipeId: recipe.id, startedAt, completedAt });
  }

  return { queue, autoProduce, paused, pausedAt, selectedRecipeId };
}

function readLedger(raw: unknown): LedgerEntry[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const entries: LedgerEntry[] = [];
  const seen = new Set<string>();
  for (const candidate of raw) {
    if (!isRecord(candidate)) continue;
    const { id, at, kind, amountCents, label, refId } = candidate;
    if (typeof id !== 'string' || id.length === 0 || seen.has(id)) continue;
    if (!isNonNegativeNumber(at)) continue;
    if (typeof kind !== 'string' || !VALID_LEDGER_KINDS.has(kind as LedgerKind)) continue;
    if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents === 0) {
      continue;
    }
    if (typeof label !== 'string' || label.length === 0) continue;
    if (refId !== undefined && typeof refId !== 'string') continue;
    seen.add(id);
    entries.push({
      id,
      at: Math.floor(at),
      kind: kind as LedgerKind,
      amountCents,
      label,
      ...(typeof refId === 'string' ? { refId } : {}),
    });
  }
  return entries.slice(-GAME_CONFIG.persistence.maxLedgerEntries);
}

/**
 * Strict structural validation with normalization for harmless metadata.
 * Returns a clean, self-consistent state or null if the save is unusable.
 * Invalid saves fall back to the backup slot or a fresh farm; the game never
 * crashes because of a malformed save.
 */
export function validateGameState(raw: unknown, now: number = Date.now()): GameState | null {
  if (!isRecord(raw)) return null;
  if (raw.version !== 3) return null;
  const safeNow = Number.isFinite(now) ? now : Date.now();

  const worldSeed = raw.worldSeed;
  if (!isNonNegativeInt(worldSeed)) return null;

  const createdAt = isNonNegativeNumber(raw.createdAt) ? Math.floor(raw.createdAt) : Math.floor(safeNow);

  // --- Owned land -----------------------------------------------------------
  if (!Array.isArray(raw.ownedRects) || raw.ownedRects.length === 0) return null;
  const ownedRects: Rect[] = [];
  for (const candidate of raw.ownedRects) {
    if (!isRecord(candidate)) return null;
    const { x, y, w, h } = candidate;
    if (!isNonNegativeInt(x) || !isNonNegativeInt(y)) return null;
    if (!isNonNegativeInt(w) || !isNonNegativeInt(h) || w < 1 || h < 1) return null;
    if (x + w > GRID_W || y + h > GRID_H) return null;
    ownedRects.push({ x, y, w, h });
  }
  const isOwned = (x: number, y: number) => ownedRects.some((rect) => rectContains(rect, x, y));

  // --- Player ---------------------------------------------------------------
  if (!isRecord(raw.player)) return null;
  const moneyCents = raw.player.moneyCents;
  const xp = raw.player.xp;
  if (!isNonNegativeInt(moneyCents) || !isNonNegativeInt(xp)) return null;
  const level = getLevelForXp(xp);

  // --- Buildings ------------------------------------------------------------
  if (!Array.isArray(raw.buildings)) return null;
  const buildings: PlacedBuilding[] = [];
  const buildingIds = new Set<string>();
  const occupied = new Set<string>();

  for (const candidate of raw.buildings) {
    if (!isRecord(candidate)) return null;
    const { id, type, x, y, crop } = candidate;
    if (typeof id !== 'string' || id.length === 0 || id.length > 160 || buildingIds.has(id)) {
      return null;
    }
    if (!isBuildingType(type)) return null;
    const def = getBuildingDef(type);
    if (!def) return null;
    if (!isNonNegativeInt(x) || !isNonNegativeInt(y)) return null;
    if (x + def.footprint.w > GRID_W || y + def.footprint.h > GRID_H) return null;

    for (const tile of footprintTiles(x, y, def.footprint.w, def.footprint.h)) {
      const key = `${tile.x},${tile.y}`;
      if (!isOwned(tile.x, tile.y)) return null;
      if (BLOCKED_TERRAIN.has(key)) return null;
      if (occupied.has(key)) return null;
      occupied.add(key);
    }

    const createdAtValue = isNonNegativeNumber(candidate.createdAt)
      ? Math.floor(candidate.createdAt)
      : Math.floor(safeNow);
    const plantedCrop = type === 'field' ? readPlantedCrop(crop, safeNow) : null;
    let chickenCoop: ChickenCoopState | null = null;
    if (type === 'coop') {
      if (candidate.chickenCoop === undefined) {
        chickenCoop = createCoopState(safeNow);
      } else {
        chickenCoop = readChickenCoop(candidate.chickenCoop, safeNow);
        if (!chickenCoop) return null;
      }
    }
    let factory: FactoryState | null = null;
    if (type === 'feed_mill') {
      if (candidate.factory === undefined) return null;
      factory = readFactoryState(candidate.factory, type, safeNow);
      if (!factory) return null;
    }

    buildingIds.add(id);
    buildings.push({
      id,
      type,
      x,
      y,
      createdAt: createdAtValue,
      crop: plantedCrop,
      chickenCoop,
      factory,
    });
  }

  // --- Inventory and capacity ----------------------------------------------
  const inventory: Partial<Record<ItemId, number>> = {};
  let totalStored = 0;
  if (raw.inventory !== undefined) {
    if (!isRecord(raw.inventory)) return null;
    for (const [key, value] of Object.entries(raw.inventory)) {
      if (!VALID_ITEMS.has(key)) continue; // ignore unknown future item keys
      if (!isNonNegativeInt(value)) return null;
      if (value <= 0) continue;
      if (!Object.prototype.hasOwnProperty.call(ITEM_DEFS, key)) continue;
      inventory[key as ItemId] = value;
      totalStored += value;
    }
  }
  const capacity = buildings.reduce(
    (total, building) => total + (BUILDING_DEFS[building.type]?.storageCapacity ?? 0),
    0,
  );
  if (totalStored > capacity) return null;

  // --- Statistics, goals, ledger -------------------------------------------
  const rawStats: UnknownRecord = isRecord(raw.stats) ? raw.stats : {};
  const stats: PlayerStats = {
    cropsPlanted: readStat(rawStats.cropsPlanted),
    cropsHarvested: readStat(rawStats.cropsHarvested),
    itemsSold: readStat(rawStats.itemsSold),
    salesCents: readStat(rawStats.salesCents),
    buildingsBuilt: readStat(rawStats.buildingsBuilt),
    buildingsRemoved: readStat(rawStats.buildingsRemoved),
  };

  const completedGoalIds: string[] = [];
  if (Array.isArray(raw.completedGoalIds)) {
    for (const value of raw.completedGoalIds) {
      if (typeof value !== 'string' || !VALID_GOAL_IDS.has(value)) continue;
      if (!completedGoalIds.includes(value)) completedGoalIds.push(value);
    }
  }

  const ledger = readLedger(raw.ledger);
  if (ledger === null) return null;

  return {
    version: 3,
    createdAt,
    worldSeed,
    player: { moneyCents, xp, level },
    inventory,
    buildings,
    ownedRects,
    settings: readSettings(raw.settings),
    stats,
    completedGoalIds,
    ledger,
  };
}
