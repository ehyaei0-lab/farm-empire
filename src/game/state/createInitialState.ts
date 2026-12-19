import {
  INITIAL_BUILDINGS,
  INITIAL_OWNED_RECT,
  BUILDING_DEFS,
} from '../config/buildings';
import { createCoopState } from '../config/chickens';
import { GAME_CONFIG } from '../config/gameConfig';
import { createEntityId, createSeed } from '../core/ids';
import type { GameState, PlacedBuilding } from '../core/types';

export function createInitialState(
  now: number = Date.now(),
  options: { seed?: number; makeId?: (prefix: string) => string } = {},
): GameState {
  const makeId = options.makeId ?? createEntityId;
  const worldSeed = options.seed ?? createSeed();
  const createdAt = Number.isFinite(now) ? Math.floor(now) : Date.now();

  const buildings: PlacedBuilding[] = INITIAL_BUILDINGS.map((spec) => ({
    id: makeId('bld'),
    type: spec.type,
    x: spec.x,
    y: spec.y,
    createdAt,
    crop: null,
    chickenCoop: spec.type === 'coop' ? createCoopState(createdAt) : null,
    factory: null,
  }));

  return {
    version: 3,
    createdAt,
    worldSeed,
    player: {
      moneyCents: GAME_CONFIG.economy.startingMoneyCents,
      xp: GAME_CONFIG.economy.startingXp,
      level: GAME_CONFIG.economy.startingLevel,
    },
    inventory: {},
    buildings,
    ownedRects: [{ ...INITIAL_OWNED_RECT }],
    settings: {
      showGrid: false,
      ambience: true,
    },
    stats: {
      cropsPlanted: 0,
      cropsHarvested: 0,
      itemsSold: 0,
      salesCents: 0,
      buildingsBuilt: 0,
      buildingsRemoved: 0,
    },
    completedGoalIds: [],
    ledger: [],
  };
}

/** Total warehouse capacity represented by a list of buildings. */
export function getInitialStorageCapacity(): number {
  return INITIAL_BUILDINGS.reduce(
    (total, spec) => total + (BUILDING_DEFS[spec.type]?.storageCapacity ?? 0),
    0,
  );
}
