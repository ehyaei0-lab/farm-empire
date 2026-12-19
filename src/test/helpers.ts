import type { BuildableBuildingType, GameState } from '../game/core/types';
import { canPlaceBuilding } from '../game/systems/buildings';
import { GRID_H, GRID_W } from '../game/core/iso';
import { createInitialState } from '../game/state/createInitialState';

export const TEST_NOW = 1_750_000_000_000;

export function makeTestState(now: number = TEST_NOW): GameState {
  let counter = 0;
  return createInitialState(now, {
    seed: 42,
    makeId: (prefix) => `${prefix}_${++counter}`,
  });
}

export function getFirstField(state: GameState) {
  const field = state.buildings.find((building) => building.type === 'field');
  if (!field) throw new Error('Expected at least one starting field.');
  return field;
}

export function getFirstCoop(state: GameState) {
  const coop = state.buildings.find((building) => building.type === 'coop');
  if (!coop || !coop.chickenCoop) {
    throw new Error('Expected a starting chicken coop with flock state.');
  }
  return coop;
}

export function findFreeAnchor(
  state: GameState,
  type: BuildableBuildingType,
  skip: { x: number; y: number } | null = null,
): { x: number; y: number } {
  for (let y = 0; y < GRID_H; y += 1) {
    for (let x = 0; x < GRID_W; x += 1) {
      if (skip && skip.x === x && skip.y === y) continue;
      if (canPlaceBuilding(state, type, x, y).ok) return { x, y };
    }
  }
  throw new Error(`No free anchor found for ${type}.`);
}
