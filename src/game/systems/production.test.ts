import { describe, expect, it } from 'vitest';
import { FACTORY_CONFIG, getRecipeDef, getRecipeDurationMs } from '../config/recipes';
import { getItemDef } from '../config/items';
import { MemoryPersistence } from '../persistence/indexedDb';
import { SaveService } from '../persistence/saveService';
import { GameController } from '../state/GameController';
import { buildBuilding, removeBuilding } from './buildings';
import { addItems, getItemCount, removeItems } from './inventory';
import {
  enqueueRecipe,
  getFactoryJobView,
  pauseFactory,
  resumeFactory,
  setFactoryAutoProduce,
  settleFactory,
} from './production';
import {
  findFreeAnchor,
  makeTestState,
  TEST_NOW,
} from '../../test/helpers';

const RECIPE = 'corn_to_chicken_feed' as const;

function makeFeedMill(
  options: { corn?: number; moneyCents?: number; level?: number } = {},
  now = TEST_NOW,
) {
  const base = makeTestState(now);
  const level = options.level ?? 2;
  const setup = {
    ...base,
    player: {
      ...base.player,
      level,
      xp: level >= 2 ? 50 : 0,
      moneyCents: options.moneyCents ?? 100_000,
    },
  };
  const anchor = findFreeAnchor(setup, 'feed_mill');
  const built = buildBuilding(setup, 'feed_mill', anchor.x, anchor.y, now, (p) => `${p}_mill`);
  if (!built.state || !built.buildingId) {
    throw new Error(built.error ?? 'Could not build test feed mill.');
  }
  let state = built.state;
  if ((options.corn ?? 0) > 0) {
    state = addItems(state, 'corn', options.corn!);
  }
  return { state, buildingId: built.buildingId, anchor };
}

function factoryIn(state: ReturnType<typeof makeTestState>, buildingId: string) {
  const building = state.buildings.find((item) => item.id === buildingId);
  if (!building || !building.factory) {
    throw new Error('Test error: expected a factory with state.');
  }
  return building.factory;
}

function queueOne(
  state: ReturnType<typeof makeTestState>,
  buildingId: string,
  now = TEST_NOW,
) {
  const outcome = enqueueRecipe(state, buildingId, RECIPE, now);
  if (!outcome.state) throw new Error(outcome.error ?? 'Could not queue test batch.');
  return outcome;
}

describe('recipe-driven factory engine', () => {
  it('builds a feed mill, requires level 2 and adds a generic factory state', () => {
    const base = makeTestState();
    const anchor = findFreeAnchor(base, 'feed_mill');
    const locked = buildBuilding(base, 'feed_mill', anchor.x, anchor.y, TEST_NOW);
    expect(locked.state).toBeNull();
    expect(locked.error).toMatch(/level 2/i);

    const setup = {
      ...base,
      player: { ...base.player, level: 2, xp: 50, moneyCents: 100_000 },
    };
    const built = buildBuilding(setup, 'feed_mill', anchor.x, anchor.y, TEST_NOW);
    expect(built.state).not.toBeNull();
    if (!built.state || !built.buildingId) return;
    expect(factoryIn(built.state, built.buildingId)).toEqual({
      queue: [],
      autoProduce: false,
      paused: false,
      pausedAt: null,
      selectedRecipeId: RECIPE,
    });
    expect(
      getItemDef('corn')?.name,
    ).toBe('Corn');
  });

  it('consumes inputs and operating cost atomically when a batch is queued', () => {
    const { state: base, buildingId } = makeFeedMill({ corn: 3 });
    const moneyBefore = base.player.moneyCents;
    const queued = queueOne(base, buildingId, TEST_NOW);
    const state = queued.state!;

    expect(getItemCount(base, 'corn')).toBe(3); // original state untouched
    expect(getItemCount(state, 'corn')).toBe(2);
    expect(state.player.moneyCents).toBe(moneyBefore - 100);
    expect(factoryIn(state, buildingId).queue).toHaveLength(1);
    expect(factoryIn(state, buildingId).queue[0]).toMatchObject({
      id: queued.jobId,
      recipeId: RECIPE,
      startedAt: TEST_NOW,
      completedAt: null,
    });
    expect(state.ledger.at(-1)).toMatchObject({
      kind: 'production_cost',
      amountCents: -100,
      refId: queued.jobId,
    });
  });

  it('rejects invalid queue attempts without consuming inputs or money', () => {
    const noCorn = makeFeedMill({ corn: 0 });
    const moneyBefore = noCorn.state.player.moneyCents;
    const missing = enqueueRecipe(noCorn.state, noCorn.buildingId, RECIPE, TEST_NOW);
    expect(missing.state).toBeNull();
    expect(missing.error).toMatch(/not enough corn/i);
    expect(noCorn.state.player.moneyCents).toBe(moneyBefore);
    expect(noCorn.state.ledger.filter((e) => e.kind === 'production_cost')).toHaveLength(0);

    const withCorn = makeFeedMill({ corn: 1 });
    const poor = {
      ...withCorn.state,
      player: { ...withCorn.state.player, moneyCents: 50 },
    };
    const noMoney = enqueueRecipe(poor, withCorn.buildingId, RECIPE, TEST_NOW);
    expect(noMoney.state).toBeNull();
    expect(noMoney.error).toMatch(/operating cost/i);
    expect(getItemCount(poor, 'corn')).toBe(1);
    expect(poor.player.moneyCents).toBe(50);

    const coop = makeTestState().buildings.find((b) => b.type === 'coop')!;
    const wrongBuilding = enqueueRecipe(
      makeFeedMill({ corn: 1 }).state,
      coop.id,
      RECIPE,
      TEST_NOW,
    );
    expect(wrongBuilding.state).toBeNull();
    expect(wrongBuilding.error).toMatch(/not a factory/i);

    const lockedMill = makeFeedMill({ corn: 1 });
    const locked = {
      ...lockedMill.state,
      player: { ...lockedMill.state.player, level: 1, xp: 0 },
    };
    const lockedOutcome = enqueueRecipe(locked, lockedMill.buildingId, RECIPE, TEST_NOW);
    expect(lockedOutcome.state).toBeNull();
    expect(lockedOutcome.error).toMatch(/reach level 2/i);
    expect(getItemCount(locked, 'corn')).toBe(1);

    expect(
      enqueueRecipe(
        lockedMill.state,
        lockedMill.buildingId,
        'no_such_recipe' as unknown as typeof RECIPE,
        TEST_NOW,
      ).error,
    ).toMatch(/does not exist/i);
  });

  it('enforces the configured queue capacity and consumes only accepted batches', () => {
    const { state: base, buildingId } = makeFeedMill({ corn: 6 });
    const moneyBefore = base.player.moneyCents;
    let state = base;
    for (let i = 0; i < FACTORY_CONFIG.queueCapacity; i += 1) {
      const queued = enqueueRecipe(state, buildingId, RECIPE, TEST_NOW);
      expect(queued.state).not.toBeNull();
      if (!queued.state) return;
      state = queued.state;
    }
    const queue = factoryIn(state, buildingId).queue;
    expect(queue).toHaveLength(FACTORY_CONFIG.queueCapacity);
    expect(queue[0].startedAt).toBe(TEST_NOW);
    expect(queue.slice(1).every((job) => job.startedAt === null)).toBe(true);

    const full = enqueueRecipe(state, buildingId, RECIPE, TEST_NOW);
    expect(full.state).toBeNull();
    expect(full.error).toMatch(/queue is full/i);
    expect(getItemCount(state, 'corn')).toBe(6 - FACTORY_CONFIG.queueCapacity);
    expect(state.player.moneyCents).toBe(
      moneyBefore - FACTORY_CONFIG.queueCapacity * 100,
    );
  });

  it('completes queued batches from timestamps, delivers outputs in order and never duplicates', () => {
    const { state: base, buildingId } = makeFeedMill({ corn: 3 });
    const moneyBefore = base.player.moneyCents;
    let state = queueOne(base, buildingId).state!;
    state = queueOne(state, buildingId).state!;
    const duration = getRecipeDurationMs(getRecipeDef(RECIPE)!);

    expect(factoryIn(state, buildingId).queue).toHaveLength(2);
    expect(getItemCount(state, 'corn')).toBe(1);
    expect(getItemCount(state, 'chicken_feed')).toBe(0);

    // Before the timestamp completes, nothing changes.
    expect(settleFactory(state, buildingId, TEST_NOW + 1_000)).toBe(state);

    const firstDone = settleFactory(state, buildingId, TEST_NOW + duration);
    expect(firstDone).not.toBe(state);
    expect(getItemCount(firstDone, 'chicken_feed')).toBe(8);
    const afterFirst = factoryIn(firstDone, buildingId);
    expect(afterFirst.queue).toHaveLength(1);
    expect(afterFirst.queue[0].startedAt).toBe(TEST_NOW + duration);
    expect(afterFirst.queue[0].completedAt).toBeNull();

    // The same timestamp is a no-op and cannot duplicate the first batch.
    expect(settleFactory(firstDone, buildingId, TEST_NOW + duration)).toBe(firstDone);
    expect(getItemCount(firstDone, 'chicken_feed')).toBe(8);

    const secondDone = settleFactory(
      firstDone,
      buildingId,
      TEST_NOW + duration * 2,
    );
    expect(getItemCount(secondDone, 'chicken_feed')).toBe(16);
    expect(factoryIn(secondDone, buildingId).queue).toHaveLength(0);
    expect(getItemCount(secondDone, 'corn')).toBe(1);
    expect(secondDone.player.moneyCents).toBe(moneyBefore - 200);
    expect(
      secondDone.ledger.filter((entry) => entry.kind === 'production_cost'),
    ).toHaveLength(2);

    expect(settleFactory(secondDone, buildingId, TEST_NOW + duration * 2)).toBe(
      secondDone,
    );
    expect(settleFactory(secondDone, buildingId, TEST_NOW + duration * 100)).toBe(
      secondDone,
    );
    expect(getItemCount(secondDone, 'chicken_feed')).toBe(16);
  });

  it('holds a completed batch when warehouse space is full, then delivers it exactly once', () => {
    const { state: base, buildingId } = makeFeedMill({ corn: 1 });
    let state = addItems(base, 'wheat', 119);
    expect(getItemCount(state, 'wheat') + getItemCount(state, 'corn')).toBe(120);
    state = queueOne(state, buildingId).state!; // corn is consumed, leaving one space
    expect(getItemCount(state, 'wheat')).toBe(119);
    expect(getItemCount(state, 'chicken_feed')).toBe(0);

    const doneAt = TEST_NOW + getRecipeDurationMs(getRecipeDef(RECIPE)!);
    const waiting = settleFactory(state, buildingId, doneAt);
    expect(getItemCount(waiting, 'chicken_feed')).toBe(0);
    expect(factoryIn(waiting, buildingId).queue).toHaveLength(1);
    expect(factoryIn(waiting, buildingId).queue[0].completedAt).toBe(doneAt);
    expect(settleFactory(waiting, buildingId, doneAt)).toBe(waiting);

    const freed = removeItems(waiting, 'wheat', 10)!;
    const delivered = settleFactory(freed, buildingId, doneAt);
    expect(getItemCount(delivered, 'chicken_feed')).toBe(8);
    expect(getItemCount(delivered, 'wheat')).toBe(109);
    expect(factoryIn(delivered, buildingId).queue).toHaveLength(0);
    expect(settleFactory(delivered, buildingId, doneAt)).toBe(delivered);
    expect(settleFactory(delivered, buildingId, doneAt + 60_000)).toBe(delivered);
  });

  it('pauses and resumes a batch, freezing progress and shifting completion by paused time', () => {
    const { state: base, buildingId } = makeFeedMill({ corn: 1 });
    let state = queueOne(base, buildingId).state!;
    const duration = getRecipeDurationMs(getRecipeDef(RECIPE)!);

    const paused = pauseFactory(state, buildingId, TEST_NOW + 15_000);
    expect(paused.state).not.toBeNull();
    if (!paused.state) return;
    state = paused.state;
    expect(factoryIn(state, buildingId)).toMatchObject({
      paused: true,
      pausedAt: TEST_NOW + 15_000,
    });
    expect(factoryIn(state, buildingId).queue[0].startedAt).toBe(TEST_NOW);

    // A normal completion timestamp passes while paused, but nothing finishes.
    expect(settleFactory(state, buildingId, TEST_NOW + duration)).toBe(state);
    expect(getItemCount(state, 'chicken_feed')).toBe(0);

    const resumeAt = TEST_NOW + 60_000;
    const pausedStill = settleFactory(state, buildingId, resumeAt);
    expect(pausedStill).toBe(state);

    const resumed = resumeFactory(pausedStill, buildingId, resumeAt);
    expect(resumed.state).not.toBeNull();
    if (!resumed.state) return;
    const resumedFactory = factoryIn(resumed.state, buildingId);
    expect(resumedFactory.paused).toBe(false);
    expect(resumedFactory.pausedAt).toBeNull();
    // 45 seconds paused: the remaining 15 seconds now end at 75 seconds.
    expect(resumedFactory.queue[0].startedAt).toBe(TEST_NOW + 45_000);
    expect(resumedFactory.queue[0].completedAt).toBeNull();
    expect(
      getFactoryJobView(resumedFactory.queue[0], resumedFactory, resumeAt)?.progress,
    ).toBeCloseTo(0.5, 5);

    expect(settleFactory(resumed.state, buildingId, TEST_NOW + 74_999)).toBe(
      resumed.state,
    );
    const finished = settleFactory(resumed.state, buildingId, TEST_NOW + 75_000);
    expect(getItemCount(finished, 'chicken_feed')).toBe(8);
    expect(factoryIn(finished, buildingId).queue).toHaveLength(0);
  });

  it('auto-produces repeated batches from inputs and timestamp settlement until inputs run out', () => {
    const { state: base, buildingId } = makeFeedMill({ corn: 3 });
    const moneyBefore = base.player.moneyCents;
    let state = queueOne(base, buildingId).state!;
    expect(getItemCount(state, 'corn')).toBe(2);

    const enabled = setFactoryAutoProduce(state, buildingId, true, TEST_NOW);
    expect(enabled.state).not.toBeNull();
    if (!enabled.state) return;
    state = enabled.state;
    expect(factoryIn(state, buildingId).autoProduce).toBe(true);
    expect(factoryIn(state, buildingId).queue).toHaveLength(1);

    const duration = getRecipeDurationMs(getRecipeDef(RECIPE)!);
    const settled = settleFactory(state, buildingId, TEST_NOW + duration * 10);
    expect(getItemCount(settled, 'chicken_feed')).toBe(24); // 3 batches
    expect(getItemCount(settled, 'corn')).toBe(0);
    expect(factoryIn(settled, buildingId).queue).toHaveLength(0);
    expect(factoryIn(settled, buildingId).autoProduce).toBe(true);
    expect(settled.player.moneyCents).toBe(moneyBefore - 300);
    expect(
      settled.ledger.filter((entry) => entry.kind === 'production_cost'),
    ).toHaveLength(3);

    // No duplicate rewards when the same or later time is settled again.
    expect(settleFactory(settled, buildingId, TEST_NOW + duration * 10)).toBe(settled);
    expect(settleFactory(settled, buildingId, TEST_NOW + duration * 50)).toBe(settled);
    expect(getItemCount(settled, 'chicken_feed')).toBe(24);
  });

  it('protects factories with queued batches from demolition and allows removal when empty', () => {
    const { state: base, buildingId } = makeFeedMill({ corn: 1 });
    const busy = queueOne(base, buildingId).state!;
    const blocked = removeBuilding(busy, buildingId, TEST_NOW);
    expect(blocked.state).toBeNull();
    expect(blocked.error).toMatch(/active or queued batches/i);

    const empty = removeBuilding(base, buildingId, TEST_NOW);
    expect(empty.state).not.toBeNull();
    expect(empty.refundCents).toBeGreaterThan(0);
  });

  it('integrates with the controller: queue, pause, resume, save, offline settle and reload', async () => {
    let now = TEST_NOW;
    const { state: base, buildingId } = makeFeedMill({ corn: 2 });
    const saveService = new SaveService(new MemoryPersistence(), () => now);
    const controller = new GameController(base, saveService, () => now);
    controller.selectBuilding(buildingId);

    expect(controller.queueFactoryRecipe(RECIPE)).toBe(true);
    let state = controller.getSnapshot().game;
    expect(factoryIn(state, buildingId).queue).toHaveLength(1);
    expect(getItemCount(state, 'corn')).toBe(1);

    now += 15_000;
    expect(controller.toggleSelectedFactoryPause()).toBe(true); // pauses
    state = controller.getSnapshot().game;
    expect(factoryIn(state, buildingId).paused).toBe(true);

    now += 30_000; // normal completion would have happened; paused must freeze
    expect(controller.toggleSelectedFactoryPause()).toBe(true); // resumes
    state = controller.getSnapshot().game;
    expect(factoryIn(state, buildingId).paused).toBe(false);
    expect(getItemCount(state, 'chicken_feed')).toBe(0);

    now += 15_000; // paused time was 30s: completion is now at TEST_NOW + 60s
    expect(controller.queueFactoryRecipe(RECIPE)).toBe(true);
    state = controller.getSnapshot().game;
    expect(getItemCount(state, 'chicken_feed')).toBe(8);
    expect(getItemCount(state, 'corn')).toBe(0);
    expect(factoryIn(state, buildingId).queue).toHaveLength(1); // second batch started

    await controller.persistNow();
    expect(controller.getSnapshot().saveStatus).toBe('saved');
    const loaded = await saveService.load();
    expect(loaded.state).not.toBeNull();
    expect(factoryIn(loaded.state!, buildingId).queue).toHaveLength(1);

    // Reopening later settles the second batch offline exactly once.
    now += 30_000;
    const reopened = new GameController(loaded.state!, saveService, () => now);
    const reopenedState = reopened.getSnapshot().game;
    expect(getItemCount(reopenedState, 'chicken_feed')).toBe(16);
    expect(factoryIn(reopenedState, buildingId).queue).toHaveLength(0);
    expect(factoryIn(reopenedState, buildingId).paused).toBe(false);

    reopened.dispose();
    controller.dispose();
  });
});
