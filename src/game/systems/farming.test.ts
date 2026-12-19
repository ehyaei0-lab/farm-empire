import { describe, expect, it } from 'vitest';
import { CROP_DEFS } from '../config/crops';
import { getItemCount } from '../systems/inventory';
import {
  getCropProgress,
  harvestCrop,
  plantCrop,
} from '../systems/farming';
import { getFirstField, makeTestState, TEST_NOW } from '../../test/helpers';

describe('crop lifecycle', () => {
  it('calculates growth stages from wall-clock timestamps and handles offline time', () => {
    const crop = { cropId: 'corn' as const, plantedAt: TEST_NOW };
    const durationMs = CROP_DEFS.corn.growthSeconds * 1000;

    expect(getCropProgress(null, TEST_NOW)).toBeNull();
    expect(getCropProgress(crop, TEST_NOW)?.stage).toBe(1);
    expect(getCropProgress(crop, TEST_NOW + durationMs * 0.2)?.stage).toBe(1);
    expect(getCropProgress(crop, TEST_NOW + durationMs * 0.5)?.stage).toBe(2);
    expect(getCropProgress(crop, TEST_NOW + durationMs * 0.8)?.stage).toBe(3);
    expect(getCropProgress(crop, TEST_NOW + durationMs)?.stage).toBe(4);
    expect(getCropProgress(crop, TEST_NOW + durationMs)?.ready).toBe(true);

    // Closing the browser for ten days must finish growth, not pause it.
    const afterOffline = getCropProgress(crop, TEST_NOW + 10 * 24 * 60 * 60 * 1000);
    expect(afterOffline?.ready).toBe(true);
    expect(afterOffline?.progress).toBe(1);
    expect(afterOffline?.remainingMs).toBe(0);

    // A clock that moved backwards never yields negative elapsed time.
    const backwards = getCropProgress(crop, TEST_NOW - 50_000);
    expect(backwards?.elapsedMs).toBe(0);
    expect(backwards?.stage).toBe(1);
    expect(backwards?.ready).toBe(false);
  });

  it('charges seeds atomically, plants and then harvests into inventory', () => {
    const initial = makeTestState();
    const field = getFirstField(initial);
    const beforeMoney = initial.player.moneyCents;

    const planted = plantCrop(initial, field.id, 'corn', TEST_NOW);
    expect(planted.state).not.toBeNull();
    if (!planted.state) return;

    expect(planted.state.player.moneyCents).toBe(
      beforeMoney - CROP_DEFS.corn.seedCostCents,
    );
    expect(planted.state.stats.cropsPlanted).toBe(1);
    const plantedField = planted.state.buildings.find((b) => b.id === field.id);
    expect(plantedField?.crop).toEqual({ cropId: 'corn', plantedAt: TEST_NOW });
    expect(planted.state.ledger.at(-1)?.kind).toBe('seed_purchase');
    expect(planted.state.ledger.at(-1)?.amountCents).toBe(
      -CROP_DEFS.corn.seedCostCents,
    );

    // Cannot harvest early; the state returned is null and callers keep current state.
    const early = harvestCrop(
      planted.state,
      field.id,
      TEST_NOW + CROP_DEFS.corn.growthSeconds * 400,
    );
    expect(early.state).toBeNull();
    expect(early.error).toMatch(/still growing/i);
    expect(early.remainingMs).toBeGreaterThan(0);

    // Offline growth makes the field ready after the browser was closed.
    const readyAt = TEST_NOW + CROP_DEFS.corn.growthSeconds * 1000 + 60_000;
    const harvested = harvestCrop(planted.state, field.id, readyAt);
    expect(harvested.state).not.toBeNull();
    if (!harvested.state) return;
    expect(harvested.quantity).toBe(CROP_DEFS.corn.yieldQuantity);
    expect(harvested.cropId).toBe('corn');
    expect(harvested.itemId).toBe('corn');
    expect(getItemCount(harvested.state, 'corn')).toBe(CROP_DEFS.corn.yieldQuantity);
    expect(harvested.state.stats.cropsHarvested).toBe(1);
    expect(
      harvested.state.buildings.find((b) => b.id === field.id)?.crop,
    ).toBeNull();
  });

  it('prevents double planting, invalid fields and unaffordable seeds', () => {
    const initial = makeTestState();
    const field = getFirstField(initial);
    const planted = plantCrop(initial, field.id, 'wheat', TEST_NOW);
    expect(planted.state).not.toBeNull();
    if (!planted.state) return;

    expect(plantCrop(planted.state, field.id, 'corn', TEST_NOW).error).toMatch(
      /already has a crop/i,
    );

    const house = initial.buildings.find((b) => b.type === 'farmhouse');
    expect(house).toBeDefined();
    expect(plantCrop(initial, house!.id, 'corn', TEST_NOW).error).toMatch(
      /only plant crops in a field/i,
    );
    expect(plantCrop(initial, 'missing-field', 'corn', TEST_NOW).error).toMatch(
      /could not be found/i,
    );

    const broke = { ...initial, player: { ...initial.player, moneyCents: 0 } };
    expect(plantCrop(broke, field.id, 'corn', TEST_NOW).error).toMatch(
      /not enough money/i,
    );
  });

  it('refuses a harvest when warehouse storage is full and leaves the crop intact', () => {
    const initial = makeTestState();
    const field = getFirstField(initial);
    const planted = plantCrop(initial, field.id, 'wheat', TEST_NOW);
    expect(planted.state).not.toBeNull();
    if (!planted.state) return;

    const full = {
      ...planted.state,
      inventory: { wheat: 120 },
    };
    const harvestAt = TEST_NOW + CROP_DEFS.wheat.growthSeconds * 1000 + 1000;
    const result = harvestCrop(full, field.id, harvestAt);
    expect(result.state).toBeNull();
    expect(result.error).toMatch(/warehouse is full/i);
    expect(getItemCount(full, 'wheat')).toBe(120);
    expect(full.buildings.find((b) => b.id === field.id)?.crop).not.toBeNull();
  });
});
