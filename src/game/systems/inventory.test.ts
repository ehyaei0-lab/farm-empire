import { describe, expect, it } from 'vitest';
import {
  addItems,
  canStore,
  getAvailableCapacity,
  getCapacityAfterRemovingWarehouse,
  getItemCount,
  getStorageCapacity,
  getTotalStored,
  removeItems,
} from './inventory';
import { makeTestState } from '../../test/helpers';

describe('warehouse inventory', () => {
  it('derives capacity from warehouses and keeps totals in sync', () => {
    const state = makeTestState();
    expect(getStorageCapacity(state)).toBe(120);
    expect(getTotalStored(state)).toBe(0);
    expect(getAvailableCapacity(state)).toBe(120);
    expect(getCapacityAfterRemovingWarehouse(state)).toBe(0);
  });

  it('adds and removes integer quantities without ever going negative', () => {
    const state = makeTestState();
    const added = addItems(state, 'corn', 5);
    expect(getItemCount(added, 'corn')).toBe(5);
    expect(getItemCount(state, 'corn')).toBe(0);

    const more = addItems(added, 'corn', 3);
    expect(getItemCount(more, 'corn')).toBe(8);

    const removed = removeItems(more, 'corn', 5);
    expect(removed).not.toBeNull();
    expect(getItemCount(removed!, 'corn')).toBe(3);

    const allRemoved = removeItems(removed!, 'corn', 3);
    expect(allRemoved).not.toBeNull();
    expect(getItemCount(allRemoved!, 'corn')).toBe(0);
    expect(allRemoved!.inventory.corn).toBeUndefined();

    expect(removeItems(removed!, 'corn', 4)).toBeNull();
    expect(addItems(state, 'corn', 0)).toBe(state);
    expect(addItems(state, 'corn', -2)).toBe(state);
    expect(removeItems(state, 'corn', 0)).toBeNull();
  });

  it('checks totals across all items against the warehouse capacity', () => {
    const state = makeTestState();
    expect(canStore(state, 120)).toBe(true);
    expect(canStore(state, 121)).toBe(false);
    const filled = addItems(state, 'corn', 70);
    const withWheat = addItems(filled, 'wheat', 50);
    expect(getTotalStored(withWheat)).toBe(120);
    expect(canStore(withWheat, 0)).toBe(true);
    expect(canStore(withWheat, 1)).toBe(false);
    expect(getAvailableCapacity(withWheat)).toBe(0);
  });
});
