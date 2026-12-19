import { describe, expect, it } from 'vitest';
import {
  CHICKEN_CONFIG,
  COOP_LEVELS,
  createCoopState,
  getCoopCycleDurationMs,
  getCoopLevelDef,
  getFeedBundleCostCents,
} from '../config/chickens';
import { ITEM_DEFS } from '../config/items';
import { MemoryPersistence } from '../persistence/indexedDb';
import { SaveService } from '../persistence/saveService';
import { GameController } from '../state/GameController';
import { buildBuilding, relocateBuilding, removeBuilding } from './buildings';
import { sellItem } from './economy';
import {
  addItems,
  getItemCount,
  removeItems,
} from './inventory';
import {
  buyChicken,
  buyChickenFeed,
  collectEggs,
  fillCoopFeed,
  getCoopCycleInfo,
  settleAllCoops,
  settleCoopState,
  upgradeCoop,
} from './chickens';
import { getFirstCoop, makeTestState, TEST_NOW, findFreeAnchor } from '../../test/helpers';

function coopIn(state: ReturnType<typeof makeTestState>, coopId: string) {
  const building = state.buildings.find((item) => item.id === coopId);
  if (!building || !building.chickenCoop) {
    throw new Error('Test error: expected a coop with state.');
  }
  return building.chickenCoop;
}

function buyHens(
  state: ReturnType<typeof makeTestState>,
  coopId: string,
  count: number,
  now = TEST_NOW,
) {
  let working = state;
  for (let i = 0; i < count; i += 1) {
    const outcome = buyChicken(working, coopId, now);
    if (!outcome.state) throw new Error(outcome.error ?? 'Could not buy hen in test');
    working = outcome.state;
  }
  return working;
}

describe('chicken coop and flock lifecycle', () => {
  it('starts with an empty, cared-for coop and configured care values', () => {
    const state = makeTestState();
    const coop = getFirstCoop(state);
    expect(coop.chickenCoop).toEqual({
      level: 1,
      chickens: 0,
      feedStock: 0,
      pendingEggs: 0,
      health: CHICKEN_CONFIG.startingHealth,
      happiness: CHICKEN_CONFIG.startingHappiness,
      lastSettledAt: TEST_NOW,
    });
    expect(getCoopLevelDef(1).capacity).toBe(4);
    expect(getCoopLevelDef(1).feedCapacity).toBe(8);
  });

  it('buys hens up to the configured housing capacity and charges each purchase', () => {
    const initial = makeTestState();
    const coop = getFirstCoop(initial);
    const capacity = getCoopLevelDef(1).capacity;
    const bought = buyHens(initial, coop.id, capacity, TEST_NOW);

    const flock = coopIn(bought, coop.id);
    expect(flock.chickens).toBe(capacity);
    expect(flock.lastSettledAt).toBe(TEST_NOW);
    expect(bought.player.moneyCents).toBe(
      initial.player.moneyCents - capacity * CHICKEN_CONFIG.purchaseCostCents,
    );
    expect(bought.ledger.filter((entry) => entry.kind === 'animal_purchase')).toHaveLength(
      capacity,
    );

    const full = buyChicken(bought, coop.id, TEST_NOW + 20);
    expect(full.state).toBeNull();
    expect(full.error).toMatch(/coop is full/i);

    const broke = {
      ...initial,
      player: { ...initial.player, moneyCents: 10 },
    };
    expect(buyChicken(broke, coop.id, TEST_NOW).error).toMatch(/not enough money/i);
    const farmhouse = initial.buildings.find((building) => building.type === 'farmhouse')!;
    expect(buyChicken(initial, farmhouse.id, TEST_NOW).error).toMatch(/only live in a chicken coop/i);
  });

  it('moves real feed from warehouse stock into the trough and respects trough capacity', () => {
    const initial = makeTestState();
    const coop = getFirstCoop(initial);

    // No hens yet: filling is refused and inventory is untouched.
    const noHens = fillCoopFeed(initial, coop.id, TEST_NOW);
    expect(noHens.state).toBeNull();
    expect(noHens.error).toMatch(/buy a hen/i);

    let state = buyHens(initial, coop.id, 1, TEST_NOW);
    const noFeed = fillCoopFeed(state, coop.id, TEST_NOW);
    expect(noFeed.state).toBeNull();
    expect(noFeed.error).toMatch(/no chicken feed/i);

    state = addItems(state, 'chicken_feed', 20);
    const beforeMoney = state.player.moneyCents;
    const filled = fillCoopFeed(state, coop.id, TEST_NOW);
    expect(filled.state).not.toBeNull();
    if (!filled.state) return;
    state = filled.state;

    expect(filled.moved).toBe(getCoopLevelDef(1).feedCapacity);
    expect(coopIn(state, coop.id).feedStock).toBe(8);
    expect(getItemCount(state, 'chicken_feed')).toBe(12);
    expect(state.player.moneyCents).toBe(beforeMoney);
    expect(getItemCount(initial, 'chicken_feed')).toBe(0);

    const second = fillCoopFeed(state, coop.id, TEST_NOW);
    expect(second.state).toBeNull();
    expect(second.error).toMatch(/trough is already full/i);
    expect(getItemCount(state, 'chicken_feed')).toBe(12);
  });

  it('produces eggs from fed cycles, consumes feed, updates care and avoids duplicate rewards', () => {
    const initial = makeTestState();
    const coop = getFirstCoop(initial);
    const cycleMs = getCoopCycleDurationMs();
    let state = buyHens(initial, coop.id, 2, TEST_NOW);
    state = addItems(state, 'chicken_feed', 20);
    const filled = fillCoopFeed(state, coop.id, TEST_NOW);
    expect(filled.state).not.toBeNull();
    if (!filled.state) return;
    state = filled.state;

    const afterTwoCyclesAt = TEST_NOW + cycleMs * 2;
    const projected = settleCoopState(coopIn(state, coop.id), afterTwoCyclesAt);
    expect(projected.feedStock).toBe(4);
    expect(projected.pendingEggs).toBe(4);
    expect(projected.health).toBe(
      CHICKEN_CONFIG.startingHealth + 2 * CHICKEN_CONFIG.fedHealthGain,
    );
    expect(projected.happiness).toBe(
      CHICKEN_CONFIG.startingHappiness + 2 * CHICKEN_CONFIG.fedHappinessGain,
    );
    expect(projected.lastSettledAt).toBe(afterTwoCyclesAt);

    // Same timestamp: no extra eggs, no extra feed consumed.
    const duplicate = settleCoopState(projected, afterTwoCyclesAt);
    expect(duplicate).toBe(projected);
    expect(duplicate.pendingEggs).toBe(4);

    // Ten days offline: the remaining feed feeds two more cycles (8 eggs total),
    // then unfed cycles drain health and happiness without creating free eggs.
    const tenDaysLater = afterTwoCyclesAt + 10 * 24 * 60 * 60 * 1000;
    const offline = settleCoopState(projected, tenDaysLater);
    expect(offline.feedStock).toBe(0);
    expect(offline.pendingEggs).toBe(8);
    expect(offline.health).toBe(0);
    expect(offline.happiness).toBe(0);
    expect(offline.lastSettledAt).toBeLessThanOrEqual(tenDaysLater);
    expect(offline.lastSettledAt).toBeGreaterThan(tenDaysLater - cycleMs);

    const offlineAgain = settleCoopState(offline, tenDaysLater);
    expect(offlineAgain).toBe(offline);
    expect(offlineAgain.pendingEggs).toBe(8);

    const cycleInfo = getCoopCycleInfo(coopIn(state, coop.id), afterTwoCyclesAt);
    expect(cycleInfo.coop.pendingEggs).toBe(4);
    expect(cycleInfo.progress).toBe(0);
    expect(cycleInfo.remainingMs).toBe(cycleMs);
  });

  it('pauses production when feed is insufficient and does not invent eggs', () => {
    const initial = makeTestState();
    const coop = getFirstCoop(initial);
    const cycleMs = getCoopCycleDurationMs();
    let state = buyHens(initial, coop.id, 2, TEST_NOW);
    state = addItems(state, 'chicken_feed', 1);
    const filled = fillCoopFeed(state, coop.id, TEST_NOW);
    expect(filled.state).not.toBeNull();
    if (!filled.state) return;
    const withOneFeed = coopIn(filled.state, coop.id);
    expect(withOneFeed.feedStock).toBe(1);

    const settled = settleCoopState(withOneFeed, TEST_NOW + cycleMs * 3);
    // Two hens need 2 feed per cycle, so one feed cannot feed a full cycle.
    expect(settled.feedStock).toBe(1);
    expect(settled.pendingEggs).toBe(0);
    expect(settled.health).toBeLessThan(CHICKEN_CONFIG.startingHealth);
    expect(settled.happiness).toBeLessThan(CHICKEN_CONFIG.startingHappiness);
  });

  it('collects eggs into warehouse inventory with capacity checks, partial collection and selling', () => {
    const initial = makeTestState();
    const coop = getFirstCoop(initial);
    const cycleMs = getCoopCycleDurationMs();

    expect(collectEggs(initial, coop.id, TEST_NOW).error).toMatch(/no eggs/i);

    let state = buyHens(initial, coop.id, 2, TEST_NOW);
    state = addItems(state, 'chicken_feed', 20);
    const filled = fillCoopFeed(state, coop.id, TEST_NOW);
    if (!filled.state) throw new Error(filled.error);
    state = filled.state;
    const collectAt = TEST_NOW + cycleMs * 2;
    state = settleAllCoops(state, collectAt);
    expect(coopIn(state, coop.id).pendingEggs).toBe(4);

    // Fill the warehouse completely: 108 corn + 12 feed = 120/120.
    const full = {
      ...state,
      inventory: { ...state.inventory, corn: 108 },
    };
    expect(getItemCount(full, 'corn') + getItemCount(full, 'chicken_feed')).toBe(120);
    const blocked = collectEggs(full, coop.id, collectAt);
    expect(blocked.state).toBeNull();
    expect(blocked.error).toMatch(/warehouse is full/i);
    expect(coopIn(full, coop.id).pendingEggs).toBe(4);

    // Make room for three eggs; the rest stay safely in the coop.
    const roomForThree = {
      ...full,
      inventory: { corn: 105, chicken_feed: 12 },
    };
    const partial = collectEggs(roomForThree, coop.id, collectAt);
    expect(partial.state).not.toBeNull();
    if (!partial.state) return;
    expect(partial.collected).toBe(3);
    expect(partial.remainingPending).toBe(1);
    expect(getItemCount(partial.state, 'egg')).toBe(3);
    expect(getItemCount(partial.state, 'corn')).toBe(105);
    expect(coopIn(partial.state, coop.id).pendingEggs).toBe(1);

    // The same timestamp never produces additional eggs; free one slot for the last egg.
    const freed = removeItems(partial.state, 'corn', 1);
    expect(freed).not.toBeNull();
    if (!freed) return;
    const last = collectEggs(freed, coop.id, collectAt);
    expect(last.state).not.toBeNull();
    if (!last.state) return;
    expect(last.collected).toBe(1);
    expect(last.remainingPending).toBe(0);
    expect(getItemCount(last.state, 'egg')).toBe(4);
    expect(collectEggs(last.state, coop.id, collectAt).error).toMatch(/no eggs/i);

    const sold = sellItem(last.state, 'egg', 4, collectAt);
    expect(sold.state).not.toBeNull();
    expect(sold.totalCents).toBe(4 * ITEM_DEFS.egg.baseSellPriceCents);
    expect(sold.state?.stats.itemsSold).toBe(4);
    expect(sold.state?.stats.salesCents).toBe(4 * ITEM_DEFS.egg.baseSellPriceCents);
  });

  it('upgrades coop housing and trough capacity, preserves the flock and stops at max level', () => {
    const base = makeTestState();
    const rich = {
      ...base,
      player: { ...base.player, moneyCents: 100_000 },
    };
    const coop = getFirstCoop(rich);
    let state = buyHens(rich, coop.id, 4, TEST_NOW);
    const moneyAfterHens = state.player.moneyCents;
    expect(state.player.moneyCents).toBe(
      rich.player.moneyCents - 4 * CHICKEN_CONFIG.purchaseCostCents,
    );

    const firstCost = getCoopLevelDef(1).upgradeCostCents!;
    const first = upgradeCoop(state, coop.id, TEST_NOW + 10);
    expect(first.state).not.toBeNull();
    if (!first.state) return;
    state = first.state;
    expect(first.newLevel).toBe(2);
    expect(first.capacity).toBe(COOP_LEVELS[1].capacity);
    expect(first.feedCapacity).toBe(COOP_LEVELS[1].feedCapacity);
    expect(state.player.moneyCents).toBe(moneyAfterHens - firstCost);
    expect(coopIn(state, coop.id)).toMatchObject({
      level: 2,
      chickens: 4,
      lastSettledAt: TEST_NOW,
    });
    const fifth = buyChicken(state, coop.id, TEST_NOW + 11);
    expect(fifth.state).not.toBeNull();
    if (!fifth.state) return;
    state = fifth.state;
    expect(coopIn(state, coop.id).chickens).toBe(5);

    const secondCost = getCoopLevelDef(2).upgradeCostCents!;
    const second = upgradeCoop(state, coop.id, TEST_NOW + 12);
    expect(second.state).not.toBeNull();
    if (!second.state) return;
    state = second.state;
    expect(second.newLevel).toBe(3);
    expect(second.capacity).toBe(COOP_LEVELS[2].capacity);
    expect(second.feedCapacity).toBe(COOP_LEVELS[2].feedCapacity);
    expect(state.player.moneyCents).toBe(
      rich.player.moneyCents - 5 * CHICKEN_CONFIG.purchaseCostCents - firstCost - secondCost,
    );
    expect(coopIn(state, coop.id).chickens).toBe(5);

    const third = upgradeCoop(state, coop.id, TEST_NOW + 13);
    expect(third.state).toBeNull();
    expect(third.error).toMatch(/fully upgraded/i);
    expect(state.ledger.filter((entry) => entry.kind === 'upgrade')).toHaveLength(2);

    const poor = {
      ...makeTestState(),
      player: { ...makeTestState().player, moneyCents: 500 },
    };
    expect(upgradeCoop(poor, coop.id, TEST_NOW).error).toMatch(/not enough money/i);
  });

  it('buys chicken feed bundles into warehouse stock and respects money and storage', () => {
    const initial = makeTestState();
    const bought = buyChickenFeed(initial, TEST_NOW);
    expect(bought.state).not.toBeNull();
    if (!bought.state) return;
    expect(bought.quantity).toBe(CHICKEN_CONFIG.feedBundleQuantity);
    expect(bought.totalCents).toBe(getFeedBundleCostCents());
    expect(getItemCount(bought.state, 'chicken_feed')).toBe(
      CHICKEN_CONFIG.feedBundleQuantity,
    );
    expect(bought.state.player.moneyCents).toBe(
      initial.player.moneyCents - getFeedBundleCostCents(),
    );
    expect(bought.state.ledger.at(-1)?.kind).toBe('supply_purchase');

    const poor = {
      ...initial,
      player: { ...initial.player, moneyCents: 50 },
    };
    const noMoney = buyChickenFeed(poor, TEST_NOW);
    expect(noMoney.state).toBeNull();
    expect(noMoney.error).toMatch(/not enough money/i);

    const nearlyFull = {
      ...initial,
      inventory: { corn: 115 },
    };
    const noSpace = buyChickenFeed(nearlyFull, TEST_NOW);
    expect(noSpace.state).toBeNull();
    expect(noSpace.error).toMatch(/warehouse is full/i);
    expect(nearlyFull.player.moneyCents).toBe(initial.player.moneyCents);
  });

  it('builds a working coop, relocates it with its flock and protects occupied coops from demolition', () => {
    const initial = makeTestState();
    const anchor = findFreeAnchor(initial, 'coop');
    const built = buildBuilding(initial, 'coop', anchor.x, anchor.y, TEST_NOW);
    expect(built.state).not.toBeNull();
    if (!built.state || !built.buildingId) return;
    const newCoop = coopIn(built.state, built.buildingId);
    expect(newCoop).toMatchObject({
      level: 1,
      chickens: 0,
      feedStock: 0,
      pendingEggs: 0,
      lastSettledAt: TEST_NOW,
    });
    expect(built.state.player.moneyCents).toBe(
      initial.player.moneyCents - built.costCents!,
    );

    const emptyRemoval = removeBuilding(built.state, built.buildingId, TEST_NOW);
    expect(emptyRemoval.state).not.toBeNull();
    if (!emptyRemoval.state) return;
    expect(emptyRemoval.refundCents).toBe(Math.floor(built.costCents! * 0.5));

    const housed = buyChicken(built.state, built.buildingId, TEST_NOW);
    expect(housed.state).not.toBeNull();
    if (!housed.state) return;
    const occupied = removeBuilding(housed.state, built.buildingId, TEST_NOW);
    expect(occupied.state).toBeNull();
    expect(occupied.error).toMatch(/hens, feed or eggs/i);

    const target = findFreeAnchor(housed.state, 'coop');
    const moved = relocateBuilding(housed.state, built.buildingId, target.x, target.y);
    expect(moved.state).not.toBeNull();
    if (!moved.state) return;
    const movedBuilding = moved.state.buildings.find((b) => b.id === built.buildingId);
    expect(movedBuilding).toMatchObject({ x: target.x, y: target.y });
    expect(movedBuilding?.chickenCoop?.chickens).toBe(1);
  });

  it('participates in the controller flow, settles offline production and reloads cleanly', async () => {
    let now = TEST_NOW;
    const saveService = new SaveService(new MemoryPersistence(), () => now);
    const controller = new GameController(makeTestState(), saveService, () => now);
    const coop = getFirstCoop(controller.getSnapshot().game);
    controller.selectBuilding(coop.id);

    expect(controller.buyChickenFeed()).toBe(true);
    expect(controller.buySelectedChicken()).toBe(true);
    expect(controller.fillSelectedCoopFeed()).toBe(true);
    expect(controller.collectSelectedEggs()).toBe(false);

    now += getCoopCycleDurationMs();
    expect(controller.collectSelectedEggs()).toBe(true);
    let state = controller.getSnapshot().game;
    expect(getItemCount(state, 'egg')).toBe(1);
    expect(coopIn(state, coop.id).pendingEggs).toBe(0);
    expect(coopIn(state, coop.id).feedStock).toBe(7);

    expect(controller.sellAll('egg')).toBe(true);
    state = controller.getSnapshot().game;
    expect(getItemCount(state, 'egg')).toBe(0);
    expect(state.stats.salesCents).toBe(ITEM_DEFS.egg.baseSellPriceCents);

    // No duplicate collection or production at the same timestamp.
    expect(controller.collectSelectedEggs()).toBe(false);
    expect(coopIn(controller.getSnapshot().game, coop.id).pendingEggs).toBe(0);

    await controller.persistNow();
    expect(controller.getSnapshot().saveStatus).toBe('saved');
    const loaded = await saveService.load();
    expect(loaded.source).toBe('autosave');
    expect(loaded.state).not.toBeNull();
    expect(loaded.state?.player.moneyCents).toBe(state.player.moneyCents);
    expect(getItemCount(loaded.state!, 'chicken_feed')).toBe(2);
    expect(coopIn(loaded.state!, coop.id)).toMatchObject({
      level: 1,
      chickens: 1,
      feedStock: 7,
      pendingEggs: 0,
      health: CHICKEN_CONFIG.startingHealth + CHICKEN_CONFIG.fedHealthGain,
      happiness: CHICKEN_CONFIG.startingHappiness + CHICKEN_CONFIG.fedHappinessGain,
    });

    // Reopening later settles offline production in the controller constructor.
    now += getCoopCycleDurationMs() * 2;
    const reopened = new GameController(loaded.state!, saveService, () => now);
    const reopenedCoop = coopIn(reopened.getSnapshot().game, coop.id);
    expect(reopenedCoop.pendingEggs).toBe(2);
    expect(reopenedCoop.feedStock).toBe(5);
    expect(reopened.getSnapshot().game.inventory.egg).toBeUndefined();
    reopened.dispose();
    controller.dispose();
  });

  it('projects cycle progress for UI without mutating or awarding anything', () => {
    const initial = makeTestState();
    const coop = getFirstCoop(initial);
    const cycleMs = getCoopCycleDurationMs();
    const state = buyHens(initial, coop.id, 1, TEST_NOW);
    const info = getCoopCycleInfo(coopIn(state, coop.id), TEST_NOW + cycleMs * 1.5);
    expect(info.progress).toBeCloseTo(0.5, 5);
    expect(info.remainingMs).toBeCloseTo(cycleMs * 0.5, 5);
    expect(info.coop.pendingEggs).toBe(0); // no feed: no eggs even offline
    expect(coopIn(state, coop.id).lastSettledAt).toBe(TEST_NOW); // pure projection
    expect(createCoopState(TEST_NOW).lastSettledAt).toBe(TEST_NOW);
  });
});
