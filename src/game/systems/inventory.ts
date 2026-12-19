import { BUILDING_DEFS, getStorageCapacityForBuildings } from '../config/buildings';
import { ITEM_DEFS } from '../config/items';
import type { GameState, ItemId } from '../core/types';

export function getItemCount(state: GameState, itemId: ItemId): number {
  const value = state.inventory[itemId];
  return Number.isFinite(value) ? Math.max(0, Math.floor(value as number)) : 0;
}

export function getTotalStored(state: GameState): number {
  return (Object.keys(state.inventory) as ItemId[]).reduce(
    (total, itemId) => total + getItemCount(state, itemId),
    0,
  );
}

/** Capacity is always derived from buildings and config, never stored twice. */
export function getStorageCapacity(state: GameState): number {
  return getStorageCapacityForBuildings(state.buildings);
}

export function getAvailableCapacity(state: GameState): number {
  return Math.max(0, getStorageCapacity(state) - getTotalStored(state));
}

export function canStore(state: GameState, quantity: number): boolean {
  if (!Number.isFinite(quantity) || quantity < 0) return false;
  return getTotalStored(state) + Math.floor(quantity) <= getStorageCapacity(state);
}

/** Add items to warehouse inventory. Callers must check capacity first. */
export function addItems(state: GameState, itemId: ItemId, quantity: number): GameState {
  if (!ITEM_DEFS[itemId] || quantity <= 0) return state;
  const amount = Math.floor(quantity);
  return {
    ...state,
    inventory: {
      ...state.inventory,
      [itemId]: getItemCount(state, itemId) + amount,
    },
  };
}

/** Remove items, returning null when the player does not have enough. */
export function removeItems(
  state: GameState,
  itemId: ItemId,
  quantity: number,
): GameState | null {
  if (!ITEM_DEFS[itemId] || !Number.isFinite(quantity) || quantity <= 0) return null;
  const amount = Math.floor(quantity);
  const current = getItemCount(state, itemId);
  if (current < amount) return null;
  const nextInventory: Partial<Record<ItemId, number>> = { ...state.inventory };
  const remaining = current - amount;
  if (remaining > 0) nextInventory[itemId] = remaining;
  else delete nextInventory[itemId];
  return { ...state, inventory: nextInventory };
}

/** Capacity that would remain after removing a warehouse. */
export function getCapacityAfterRemovingWarehouse(state: GameState): number {
  return Math.max(
    0,
    getStorageCapacity(state) - (BUILDING_DEFS.warehouse?.storageCapacity ?? 0),
  );
}
