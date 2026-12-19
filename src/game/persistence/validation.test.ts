import { describe, expect, it } from 'vitest';
import { migrateEnvelope } from './migrations';
import { validateGameState } from './validation';
import type { GameState } from '../core/types';
import { makeTestState, TEST_NOW } from '../../test/helpers';

function cloneState() {
  return structuredClone(makeTestState());
}

describe('save validation and repair', () => {
  it('accepts a clean initial state', () => {
    const state = makeTestState();
    const validated = validateGameState(cloneState(), TEST_NOW);
    expect(validated).not.toBeNull();
    expect(validated?.version).toBe(3);
    expect(validated?.player).toEqual(state.player);
    expect(validated?.buildings).toHaveLength(state.buildings.length);
  });

  it('rejects missing, negative or structurally broken data', () => {
    expect(validateGameState(null)).toBeNull();
    expect(validateGameState({})).toBeNull();
    expect(validateGameState({ ...cloneState(), version: 4 })).toBeNull();
    expect(validateGameState({ ...cloneState(), ownedRects: [] })).toBeNull();
    expect(
      validateGameState({
        ...cloneState(),
        player: { ...cloneState().player, moneyCents: -1 },
      }),
    ).toBeNull();
    expect(
      validateGameState({
        ...cloneState(),
        inventory: { corn: -1 },
      }),
    ).toBeNull();
    expect(
      validateGameState({
        ...cloneState(),
        buildings: 'not-an-array',
      }),
    ).toBeNull();
  });

  it('rejects overlapping buildings and buildings outside owned land', () => {
    const state = cloneState();
    const fields = state.buildings.filter((building) => building.type === 'field');
    expect(fields).toHaveLength(2);
    const overlapping = {
      ...state,
      buildings: state.buildings.map((building) =>
        building.id === fields[1].id ? { ...building, x: fields[0].x, y: fields[0].y } : building,
      ),
    };
    expect(validateGameState(overlapping, TEST_NOW)).toBeNull();

    const outside = {
      ...state,
      buildings: state.buildings.map((building) =>
        building.id === fields[1].id ? { ...building, x: 0, y: 0 } : building,
      ),
    };
    expect(validateGameState(outside, TEST_NOW)).toBeNull();
  });

  it('rejects inventory that exceeds derived warehouse capacity', () => {
    const state = cloneState();
    state.inventory = { corn: 121 };
    expect(validateGameState(state, TEST_NOW)).toBeNull();

    const noWarehouse = cloneState();
    noWarehouse.buildings = noWarehouse.buildings.filter((b) => b.type !== 'warehouse');
    noWarehouse.inventory = { corn: 1 };
    expect(validateGameState(noWarehouse, TEST_NOW)).toBeNull();

    noWarehouse.inventory = {};
    expect(validateGameState(noWarehouse, TEST_NOW)).not.toBeNull();
  });

  it('repairs safe metadata: derives level, clamps future crops and drops invalid crops', () => {
    const state = cloneState();
    state.player.xp = 150;
    state.player.level = 1;
    const field = state.buildings.find((b) => b.type === 'field')!;
    field.crop = { cropId: 'corn', plantedAt: TEST_NOW + 9_999_999 };
    const house = state.buildings.find((b) => b.type === 'farmhouse')!;
    house.crop = { cropId: 'corn', plantedAt: TEST_NOW };
    state.settings = { showGrid: true, ambience: false };
    state.completedGoalIds = ['not-a-goal', 'first_seeds', 'first_seeds'];

    const validated = validateGameState(state, TEST_NOW);
    expect(validated).not.toBeNull();
    expect(validated?.player.level).toBe(3);
    expect(validated?.buildings.find((b) => b.id === field.id)?.crop).toEqual({
      cropId: 'corn',
      plantedAt: TEST_NOW,
    });
    expect(validated?.buildings.find((b) => b.id === house.id)?.crop).toBeNull();
    expect(validated?.completedGoalIds).toEqual(['first_seeds']);
    expect(validated?.settings).toEqual({ showGrid: true, ambience: false });
  });

  it('normalizes missing settings, stats, goals and ledger fields', () => {
    const raw = cloneState() as unknown as Record<string, unknown>;
    delete raw.settings;
    delete raw.stats;
    delete raw.completedGoalIds;
    delete raw.ledger;
    const validated = validateGameState(raw, TEST_NOW);
    expect(validated).not.toBeNull();
    expect(validated?.settings).toEqual({ showGrid: false, ambience: true });
    expect(validated?.stats.cropsPlanted).toBe(0);
    expect(validated?.completedGoalIds).toEqual([]);
    expect(validated?.ledger).toEqual([]);
  });

  it('validates coop state, clamps future cycle timestamps and rejects impossible flocks', () => {
    const state = cloneState();
    const coop = state.buildings.find((b) => b.type === 'coop')!;
    expect(coop.chickenCoop).not.toBeNull();
    coop.chickenCoop = {
      level: 1,
      chickens: 4,
      feedStock: 8,
      pendingEggs: 3,
      health: 80,
      happiness: 85,
      lastSettledAt: TEST_NOW + 10_000,
    };
    const validated = validateGameState(state, TEST_NOW);
    expect(validated).not.toBeNull();
    expect(validated?.buildings.find((b) => b.id === coop.id)?.chickenCoop).toMatchObject({
      chickens: 4,
      feedStock: 8,
      pendingEggs: 3,
      health: 80,
      happiness: 85,
      lastSettledAt: TEST_NOW,
    });

    const tooManyHens = cloneState();
    tooManyHens.buildings.find((b) => b.type === 'coop')!.chickenCoop!.chickens = 9;
    expect(validateGameState(tooManyHens, TEST_NOW)).toBeNull();

    const tooMuchFeed = cloneState();
    tooMuchFeed.buildings.find((b) => b.type === 'coop')!.chickenCoop!.feedStock = 20;
    expect(validateGameState(tooMuchFeed, TEST_NOW)).toBeNull();

    const badCare = cloneState();
    badCare.buildings.find((b) => b.type === 'coop')!.chickenCoop!.health = 101;
    expect(validateGameState(badCare, TEST_NOW)).toBeNull();
  });

  it('filters malformed ledger entries without crashing', () => {
    const raw = cloneState() as unknown as Record<string, unknown>;
    raw.ledger = [
      { id: 'txn_1', at: TEST_NOW, kind: 'sale', amountCents: 600, label: 'Sold Corn' },
      { id: 'txn_1', at: TEST_NOW, kind: 'sale', amountCents: 600, label: 'Duplicate id' },
      { id: 'txn_2', at: TEST_NOW, kind: 'not-real', amountCents: 500, label: 'Bad kind' },
      { id: 'txn_3', at: TEST_NOW, kind: 'sale', amountCents: 12.5, label: 'Fractional' },
      { id: 'txn_4', at: TEST_NOW, kind: 'sale', amountCents: 500, label: '' },
      { id: 'txn_5', at: TEST_NOW, kind: 'construction', amountCents: -8000, label: 'Built Field' },
    ];
    const validated = validateGameState(raw, TEST_NOW);
    expect(validated?.ledger).toHaveLength(2);
    expect(validated?.ledger[0].id).toBe('txn_1');
    expect(validated?.ledger[1].id).toBe('txn_5');
  });
});

describe('save version migration', () => {
  it('runs every migration step in order to the target version', () => {
    const raw = { version: 1, savedAt: 123, state: { count: 1 } };
    const out = migrateEnvelope(raw, {
      targetVersion: 3,
      migrations: {
        1: (state) => ({ ...(state as object), count: (state as { count: number }).count + 1 }),
        2: (state) => ({ ...(state as object), count: (state as { count: number }).count * 10 }),
      },
    });
    expect(out).not.toBeNull();
    expect(out?.version).toBe(3);
    expect(out?.state).toEqual({ count: 20 });
  });

  it('migrates version 1 saves through coop and factory schema steps', () => {
    const current = cloneState();
    const oldState = {
      ...current,
      version: 1,
      buildings: current.buildings.map((building) => {
        const { chickenCoop: _dropCoop, factory: _dropFactory, ...rest } = building;
        return rest;
      }),
    };
    const out = migrateEnvelope({ version: 1, savedAt: TEST_NOW, state: oldState });
    expect(out).not.toBeNull();
    expect(out?.version).toBe(3);
    const migrated = out?.state as GameState;
    const coop = migrated.buildings.find((building) => building.type === 'coop');
    expect(coop?.chickenCoop).toMatchObject({
      level: 1,
      chickens: 0,
      feedStock: 0,
      pendingEggs: 0,
      lastSettledAt: TEST_NOW,
    });
    expect(
      migrated.buildings
        .filter((building) => building.type !== 'coop')
        .every((building) => building.chickenCoop === null),
    ).toBe(true);
    expect(migrated.buildings.every((building) => building.factory === null)).toBe(true);
    expect(validateGameState(migrated, TEST_NOW)).not.toBeNull();
  });

  it('migrates version 2 saves by adding empty factory state slots', () => {
    const current = cloneState();
    const oldState = {
      ...current,
      version: 2,
      buildings: current.buildings.map((building) => {
        const { factory: _dropFactory, ...rest } = building;
        return rest;
      }),
    };
    const out = migrateEnvelope({ version: 2, savedAt: TEST_NOW, state: oldState });
    expect(out).not.toBeNull();
    expect(out?.version).toBe(3);
    const migrated = out?.state as GameState;
    expect(migrated.buildings.every((building) => building.factory === null)).toBe(true);
    expect(
      migrated.buildings.find((building) => building.type === 'coop')?.chickenCoop,
    ).not.toBeNull();
    expect(validateGameState(migrated, TEST_NOW)).not.toBeNull();
  });

  it('rejects unknown future versions and missing migration steps', () => {
    expect(
      migrateEnvelope({ version: 4, savedAt: 1, state: {} }, { targetVersion: 2, migrations: {} }),
    ).toBeNull();
    expect(
      migrateEnvelope({ version: 1, savedAt: 1, state: {} }, { targetVersion: 2, migrations: {} }),
    ).toBeNull();
    expect(migrateEnvelope({ version: 0, savedAt: 1, state: {} })).toBeNull();
    expect(migrateEnvelope('bad')).toBeNull();
  });
});
