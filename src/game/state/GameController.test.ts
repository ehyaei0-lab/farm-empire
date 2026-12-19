import { describe, expect, it } from 'vitest';
import { CROP_DEFS } from '../config/crops';
import { MemoryPersistence } from '../persistence/indexedDb';
import { SaveService } from '../persistence/saveService';
import { getItemCount } from '../systems/inventory';
import { GameController } from './GameController';
import { TEST_NOW, getFirstField, makeTestState } from '../../test/helpers';

describe('GameController integration', () => {
  it('selects, plants, harvests, sells, saves and reloads without duplicate rewards', async () => {
    let now = TEST_NOW;
    const adapter = new MemoryPersistence();
    const saveService = new SaveService(adapter, () => now);
    const state = makeTestState(TEST_NOW);
    const controller = new GameController(state, saveService, () => now);

    const field = getFirstField(controller.getSnapshot().game);
    controller.selectBuilding(field.id);
    expect(controller.getSnapshot().selectedBuildingId).toBe(field.id);

    expect(controller.plantSelected('corn')).toBe(true);
    const afterPlant = controller.getSnapshot().game;
    expect(afterPlant.player.moneyCents).toBe(
      state.player.moneyCents - CROP_DEFS.corn.seedCostCents,
    );
    expect(afterPlant.stats.cropsPlanted).toBe(1);
    expect(controller.getSnapshot().toasts.length).toBeGreaterThan(0);

    now += CROP_DEFS.corn.growthSeconds * 1000 + 1000;
    expect(controller.harvestSelected()).toBe(true);
    const afterHarvest = controller.getSnapshot().game;
    expect(afterHarvest.stats.cropsHarvested).toBe(1);
    expect(getItemCount(afterHarvest, 'corn')).toBe(CROP_DEFS.corn.yieldQuantity);

    expect(controller.sellAll('corn')).toBe(true);
    const afterSale = controller.getSnapshot().game;
    expect(getItemCount(afterSale, 'corn')).toBe(0);
    expect(afterSale.stats.itemsSold).toBe(CROP_DEFS.corn.yieldQuantity);
    expect(afterSale.stats.salesCents).toBe(
      CROP_DEFS.corn.yieldQuantity * CROP_DEFS.corn.sellPriceCents,
    );

    await controller.persistNow();
    expect(controller.getSnapshot().saveStatus).toBe('saved');
    const loaded = await saveService.load();
    expect(loaded.source).toBe('autosave');
    expect(loaded.state).not.toBeNull();
    expect(loaded.state?.stats.cropsPlanted).toBe(1);
    expect(loaded.state?.stats.cropsHarvested).toBe(1);
    expect(getItemCount(loaded.state!, 'corn')).toBe(0);
    expect(loaded.state?.player.moneyCents).toBe(afterSale.player.moneyCents);

    controller.dispose();
  });

  it('starts placement only for unlocked, affordable buildings and cancels cleanly', async () => {
    const saveService = new SaveService(new MemoryPersistence(), () => TEST_NOW);
    const controller = new GameController(makeTestState(), saveService, () => TEST_NOW);

    expect(controller.beginBuild('field')).toBe(true);
    expect(controller.getSnapshot().mode.kind).toBe('placing');
    controller.cancelMode();
    expect(controller.getSnapshot().mode.kind).toBe('idle');

    const refund = controller.tryPlaceAt(10, 16);
    expect(refund).toBe(false);
    controller.beginBuild('field');
    expect(controller.tryPlaceAt(10, 16)).toBe(false);
    expect(controller.getSnapshot().mode.kind).toBe('placing');
    controller.dispose();
  });
});
