import {
  BUILDING_DEFS,
  BUILD_MENU,
  POND_TILES,
  ROAD_TILES,
  getBuildingDef,
  isBuildableBuilding,
} from '../config/buildings';
import { createCoopState } from '../config/chickens';
import { GRID_H, GRID_W, footprintTiles } from '../core/iso';
import { createEntityId } from '../core/ids';
import type {
  BuildableBuildingType,
  BuildingTypeId,
  GameState,
  GridPoint,
  PlacedBuilding,
} from '../core/types';
import { credit, debit, formatMoney } from './economy';
import { getAvailableCapacity, getStorageCapacity, getTotalStored } from './inventory';
import { createFactoryState } from './production';

const BLOCKED_TERRAIN = new Set<string>([
  ...ROAD_TILES.map((tile) => `${tile.x},${tile.y}`),
  ...POND_TILES.map((tile) => `${tile.x},${tile.y}`),
]);

export function tileKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function isRoadTile(x: number, y: number): boolean {
  return ROAD_TILES.some((tile) => tile.x === x && tile.y === y);
}

export function isPondTile(x: number, y: number): boolean {
  return POND_TILES.some((tile) => tile.x === x && tile.y === y);
}

export function isBlockedTerrain(x: number, y: number): boolean {
  return BLOCKED_TERRAIN.has(tileKey(x, y));
}

export function isInGrid(x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < GRID_W && y < GRID_H;
}

export function isCellOwned(state: GameState, x: number, y: number): boolean {
  return state.ownedRects.some(
    (rect) => x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h,
  );
}

export function getBuildingById(state: GameState, id: string): PlacedBuilding | null {
  return state.buildings.find((building) => building.id === id) ?? null;
}

/** The building occupying a tile, optionally ignoring one building being moved. */
export function getBuildingAt(
  state: GameState,
  x: number,
  y: number,
  ignoreId: string | null = null,
): PlacedBuilding | null {
  for (const building of state.buildings) {
    if (building.id === ignoreId) continue;
    const def = getBuildingDef(building.type);
    if (!def) continue;
    if (
      x >= building.x &&
      x < building.x + def.footprint.w &&
      y >= building.y &&
      y < building.y + def.footprint.h
    ) {
      return building;
    }
  }
  return null;
}

export interface PlacementCheck {
  ok: boolean;
  reason?: string;
}

/** Geometry, ownership, scenery and overlap rules; independent of money. */
export function canPlaceBuilding(
  state: GameState,
  type: BuildableBuildingType,
  x: number,
  y: number,
  ignoreBuildingId: string | null = null,
): PlacementCheck {
  const def = getBuildingDef(type);
  if (!def) return { ok: false, reason: 'Unknown building type.' };
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    return { ok: false, reason: 'That placement is not on the grid.' };
  }
  for (const tile of footprintTiles(x, y, def.footprint.w, def.footprint.h)) {
    if (!isInGrid(tile.x, tile.y)) {
      return { ok: false, reason: 'That placement goes beyond the map edge.' };
    }
    if (!isCellOwned(state, tile.x, tile.y)) {
      return { ok: false, reason: 'You can only build on your own land.' };
    }
    if (isBlockedTerrain(tile.x, tile.y)) {
      return { ok: false, reason: 'That spot is blocked by the farm road or pond.' };
    }
    const occupant = getBuildingAt(state, tile.x, tile.y, ignoreBuildingId);
    if (occupant) {
      return { ok: false, reason: 'That space is already occupied.' };
    }
  }
  return { ok: true };
}

export interface BuildOutcome {
  state: GameState | null;
  error?: string;
  buildingId?: string;
  buildingType?: BuildableBuildingType;
  costCents?: number;
}

/** Place and pay for a new field or warehouse. */
export function buildBuilding(
  state: GameState,
  type: BuildableBuildingType,
  x: number,
  y: number,
  now: number = Date.now(),
  makeId: (prefix: string) => string = createEntityId,
): BuildOutcome {
  if (!BUILD_MENU.includes(type) || !isBuildableBuilding(type)) {
    return { state: null, error: 'That building is not available yet.' };
  }
  const def = getBuildingDef(type);
  if (!def) return { state: null, error: 'Unknown building type.' };
  if (state.player.level < def.requiresLevel) {
    return {
      state: null,
      error: `Reach level ${def.requiresLevel} to build a ${def.name}.`,
    };
  }
  const placement = canPlaceBuilding(state, type, x, y);
  if (!placement.ok) return { state: null, error: placement.reason };
  if (state.player.moneyCents < def.costCents) {
    return { state: null, error: `Not enough money for a ${def.name} (${formatMoney(def.costCents)}).` };
  }

  const safeNow = Number.isFinite(now) ? now : Date.now();
  const charged = debit(
    state,
    def.costCents,
    'construction',
    `Built ${def.name}`,
    safeNow,
  );
  if (!charged) return { state: null, error: 'Not enough money for that building.' };

  const building: PlacedBuilding = {
    id: makeId('bld'),
    type,
    x,
    y,
    createdAt: safeNow,
    crop: null,
    chickenCoop: type === 'coop' ? createCoopState(safeNow) : null,
    factory: type === 'feed_mill' ? createFactoryState(type, safeNow) : null,
  };

  return {
    state: {
      ...charged,
      buildings: [...charged.buildings, building],
      stats: { ...charged.stats, buildingsBuilt: charged.stats.buildingsBuilt + 1 },
    },
    buildingId: building.id,
    buildingType: type,
    costCents: def.costCents,
  };
}

export interface RemoveOutcome {
  state: GameState | null;
  error?: string;
  buildingId: string;
  refundCents?: number;
  removedType?: BuildingTypeId;
  lostCrop?: boolean;
}

/** Demolish a removable building, checking storage consequences first. */
export function removeBuilding(
  state: GameState,
  buildingId: string,
  now: number = Date.now(),
): RemoveOutcome {
  const building = state.buildings.find((item) => item.id === buildingId);
  if (!building) return { state: null, error: 'That building could not be found.', buildingId };
  const def = getBuildingDef(building.type);
  if (!def) return { state: null, error: 'That building could not be found.', buildingId };
  if (!def.removable) {
    return { state: null, error: `${def.name} is part of the original homestead.`, buildingId };
  }
  if (
    building.type === 'coop' &&
    building.chickenCoop &&
    (building.chickenCoop.chickens > 0 ||
      building.chickenCoop.feedStock > 0 ||
      building.chickenCoop.pendingEggs > 0)
  ) {
    return {
      state: null,
      error: 'A coop with hens, feed or eggs cannot be demolished.',
      buildingId,
    };
  }
  if (
    building.type === 'feed_mill' &&
    building.factory &&
    building.factory.queue.length > 0
  ) {
    return {
      state: null,
      error: 'A factory with active or queued batches cannot be demolished.',
      buildingId,
    };
  }
  if (building.type === 'warehouse') {
    const warehouseCount = state.buildings.filter((item) => item.type === 'warehouse').length;
    if (warehouseCount <= 1) {
      return {
        state: null,
        error: 'Keep at least one warehouse to store your harvests.',
        buildingId,
      };
    }
  }
  const nextBuildings = state.buildings.filter((item) => item.id !== buildingId);
  const nextCapacity = nextBuildings.reduce(
    (total, item) => total + (BUILDING_DEFS[item.type]?.storageCapacity ?? 0),
    0,
  );
  if (getTotalStored(state) > nextCapacity) {
    return {
      state: null,
      error: `Sell some crops first — only ${nextCapacity} storage would remain.`,
      buildingId,
    };
  }

  const refundCents = Math.floor(def.costCents * def.refundRate);
  let working: GameState = {
    ...state,
    buildings: nextBuildings,
    stats: { ...state.stats, buildingsRemoved: state.stats.buildingsRemoved + 1 },
  };
  if (refundCents > 0) {
    working = credit(
      working,
      refundCents,
      'demolition_refund',
      `Removed ${def.name}`,
      Number.isFinite(now) ? now : Date.now(),
      buildingId,
    );
  }
  return {
    state: working,
    buildingId,
    refundCents,
    removedType: building.type,
    lostCrop: Boolean(building.crop),
  };
}

export interface RelocateOutcome {
  state: GameState | null;
  error?: string;
  buildingId: string;
}

/** Move a movable building to a new valid anchor, preserving crops and id. */
export function relocateBuilding(
  state: GameState,
  buildingId: string,
  x: number,
  y: number,
): RelocateOutcome {
  const building = state.buildings.find((item) => item.id === buildingId);
  if (!building) return { state: null, error: 'That building could not be found.', buildingId };
  const def = getBuildingDef(building.type);
  if (!def) return { state: null, error: 'That building could not be found.', buildingId };
  if (!def.movable) {
    return { state: null, error: `${def.name} cannot be moved.`, buildingId };
  }
  if (!isBuildableBuilding(building.type)) {
    return { state: null, error: `${def.name} cannot be moved.`, buildingId };
  }
  const placement = canPlaceBuilding(state, building.type, x, y, buildingId);
  if (!placement.ok) return { state: null, error: placement.reason, buildingId };
  return {
    state: {
      ...state,
      buildings: state.buildings.map((item) =>
        item.id === buildingId ? { ...item, x, y } : item,
      ),
    },
    buildingId,
  };
}

export function getWarehouseCount(state: GameState): number {
  return state.buildings.filter((item) => item.type === 'warehouse').length;
}

export function getStorageSummary(state: GameState): {
  used: number;
  capacity: number;
  available: number;
} {
  return {
    used: getTotalStored(state),
    capacity: getStorageCapacity(state),
    available: getAvailableCapacity(state),
  };
}

export function getAvailableBuildTypes(): BuildableBuildingType[] {
  return [...BUILD_MENU];
}

export function isBlockedByRoadOrPond(tile: GridPoint): boolean {
  return isBlockedTerrain(tile.x, tile.y);
}
