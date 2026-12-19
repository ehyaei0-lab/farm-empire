import { describe, expect, it } from 'vitest';
import { BUILDING_DEFS, getBuildingDef } from '../config/buildings';
import { GRID_W } from '../core/iso';
import {
  buildBuilding,
  canPlaceBuilding,
  getBuildingById,
  getStorageSummary,
  relocateBuilding,
  removeBuilding,
} from './buildings';
import { getStorageCapacity } from './inventory';
import { plantCrop } from './farming';
import { findFreeAnchor, getFirstField, makeTestState, TEST_NOW } from '../../test/helpers';

describe('grid-based building placement', () => {
  it('places only on owned, clear, unoccupied 2x2 ground', () => {
    const state = makeTestState();
    const free = findFreeAnchor(state, 'field');
    expect(canPlaceBuilding(state, 'field', free.x, free.y).ok).toBe(true);

    expect(canPlaceBuilding(state, 'field', 0, 0).reason).toMatch(/own land/i);
    expect(canPlaceBuilding(state, 'field', 14, 10).reason).toMatch(/road or pond/i);
    expect(canPlaceBuilding(state, 'field', 19, 16).reason).toMatch(/road or pond/i);
    expect(canPlaceBuilding(state, 'field', 10, 16).reason).toMatch(/already occupied/i);
    expect(canPlaceBuilding(state, 'field', GRID_W - 1, 10).ok).toBe(false);
  });

  it('builds a field atomically and charges the configured cost', () => {
    const state = makeTestState();
    const free = findFreeAnchor(state, 'field');
    const before = state.buildings.length;
    const outcome = buildBuilding(state, 'field', free.x, free.y, TEST_NOW, (p) => `${p}_new`);
    expect(outcome.state).not.toBeNull();
    if (!outcome.state) return;
    expect(outcome.costCents).toBe(BUILDING_DEFS.field.costCents);
    expect(outcome.state.player.moneyCents).toBe(
      state.player.moneyCents - BUILDING_DEFS.field.costCents,
    );
    expect(outcome.state.buildings).toHaveLength(before + 1);
    expect(outcome.state.stats.buildingsBuilt).toBe(1);
    expect(outcome.state.ledger.at(-1)?.kind).toBe('construction');
    expect(getBuildingById(outcome.state, outcome.buildingId!)).not.toBeNull();
    expect(buildBuilding(state, 'field', free.x, free.y, TEST_NOW).state?.player.moneyCents).toBe(
      state.player.moneyCents - BUILDING_DEFS.field.costCents,
    );
    expect(canPlaceBuilding(outcome.state, 'field', free.x, free.y).ok).toBe(false);
  });

  it('does not charge or place when validation fails', () => {
    const state = makeTestState();
    const bad = buildBuilding(state, 'field', 14, 10, TEST_NOW);
    expect(bad.state).toBeNull();
    expect(bad.error).toMatch(/road or pond/i);

    const free = findFreeAnchor(state, 'field');
    const broke = { ...state, player: { ...state.player, moneyCents: 100 } };
    const failed = buildBuilding(broke, 'field', free.x, free.y, TEST_NOW);
    expect(failed.state).toBeNull();
    expect(failed.error).toMatch(/not enough money/i);
    expect(broke.buildings).toHaveLength(state.buildings.length);
  });

  it('locks warehouses behind the configured level', () => {
    const state = makeTestState();
    const free = findFreeAnchor(state, 'warehouse');
    expect(buildBuilding(state, 'warehouse', free.x, free.y, TEST_NOW).error).toMatch(
      /reach level 2/i,
    );

    const levelled = {
      ...state,
      player: { ...state.player, level: 2, xp: 50 },
    };
    const outcome = buildBuilding(levelled, 'warehouse', free.x, free.y, TEST_NOW);
    expect(outcome.state).not.toBeNull();
    if (!outcome.state) return;
    expect(getStorageCapacity(outcome.state)).toBe(
      getStorageCapacity(levelled) + BUILDING_DEFS.warehouse.storageCapacity,
    );
    expect(getStorageSummary(outcome.state).capacity).toBe(240);
  });

  it('moves a field without spending money and preserves its growing crop', () => {
    const state = makeTestState();
    const field = getFirstField(state);
    const target = findFreeAnchor({ ...state, buildings: state.buildings.filter((b) => b.id !== field.id) }, 'field');
    const planted = plantCrop(state, field.id, 'corn', TEST_NOW);
    expect(planted.state).not.toBeNull();
    if (!planted.state) return;

    const moved = relocateBuilding(planted.state, field.id, target.x, target.y);
    expect(moved.state).not.toBeNull();
    if (!moved.state) return;
    const movedField = getBuildingById(moved.state, field.id);
    expect(movedField?.x).toBe(target.x);
    expect(movedField?.y).toBe(target.y);
    expect(movedField?.crop).toEqual({ cropId: 'corn', plantedAt: TEST_NOW });
    expect(moved.state.player.moneyCents).toBe(planted.state.player.moneyCents);

    const blocked = relocateBuilding(moved.state, field.id, 9, 9);
    expect(blocked.state).toBeNull();
    expect(blocked.error).toMatch(/occupied/i);
  });

  it('refunds only removable buildings and protects the last warehouse and storage limits', () => {
    const state = makeTestState();
    const field = getFirstField(state);
    const fixed = removeBuilding(state, state.buildings.find((b) => b.type === 'farmhouse')!.id, TEST_NOW);
    expect(fixed.state).toBeNull();
    expect(fixed.error).toMatch(/original homestead/i);

    const onlyWarehouse = state.buildings.find((b) => b.type === 'warehouse')!;
    expect(removeBuilding(state, onlyWarehouse.id, TEST_NOW).error).toMatch(
      /at least one warehouse/i,
    );

    const free = findFreeAnchor(state, 'field');
    const placed = buildBuilding(state, 'field', free.x, free.y, TEST_NOW);
    expect(placed.state).not.toBeNull();
    if (!placed.state) return;
    const rem = removeBuilding(placed.state, placed.buildingId!, TEST_NOW);
    expect(rem.state).not.toBeNull();
    if (!rem.state) return;
    expect(rem.refundCents).toBe(
      Math.floor(BUILDING_DEFS.field.costCents * BUILDING_DEFS.field.refundRate),
    );
    expect(rem.state.player.moneyCents).toBe(
      placed.state.player.moneyCents + rem.refundCents!,
    );
    expect(rem.state.stats.buildingsRemoved).toBe(1);
    expect(getBuildingById(rem.state, placed.buildingId!)).toBeNull();
  });

  it('blocks warehouse demolition when the remaining capacity could not hold inventory', () => {
    const level2 = {
      ...makeTestState(),
      player: { ...makeTestState().player, level: 2, xp: 50 },
    };
    const free = findFreeAnchor(level2, 'warehouse');
    const built = buildBuilding(level2, 'warehouse', free.x, free.y, TEST_NOW);
    expect(built.state).not.toBeNull();
    if (!built.state) return;

    const overloaded = {
      ...built.state,
      inventory: { corn: 130 },
    };
    const blocked = removeBuilding(overloaded, built.buildingId!, TEST_NOW);
    expect(blocked.state).toBeNull();
    expect(blocked.error).toMatch(/only 120 storage/i);

    const safe = {
      ...built.state,
      inventory: { corn: 100 },
    };
    const removed = removeBuilding(safe, built.buildingId!, TEST_NOW);
    expect(removed.state).not.toBeNull();
    if (!removed.state) return;
    expect(getStorageCapacity(removed.state)).toBe(120);
    expect(removed.refundCents).toBe(
      Math.floor(getBuildingDef('warehouse')!.costCents * getBuildingDef('warehouse')!.refundRate),
    );
  });
});
