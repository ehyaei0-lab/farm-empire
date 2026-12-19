import { GAME_CONFIG } from '../config/gameConfig';
import { getItemDef, getSellValueCents } from '../config/items';
import { getLevelForXp } from '../config/progression';
import { createEntityId } from '../core/ids';
import type { GameState, ItemId, LedgerEntry, LedgerKind } from '../core/types';
import {
  addItems,
  canStore,
  getItemCount,
  removeItems,
} from './inventory';

export function formatMoney(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.trunc(cents) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const dollars = Math.floor(abs / 100);
  const remainder = abs % 100;
  const amount = remainder === 0 ? dollars.toLocaleString('en-US') : `${dollars.toLocaleString('en-US')}.${String(remainder).padStart(2, '0')}`;
  return `${negative ? '-' : ''}$${amount}`;
}

export function formatCents(cents: number): string {
  return formatMoney(cents);
}

function appendLedger(state: GameState, entry: LedgerEntry): GameState {
  const next = [...state.ledger, entry];
  const overflow = Math.max(0, next.length - GAME_CONFIG.persistence.maxLedgerEntries);
  return {
    ...state,
    ledger: overflow > 0 ? next.slice(overflow) : next,
  };
}

function makeLedgerEntry(
  kind: LedgerKind,
  amountCents: number,
  label: string,
  at: number,
  refId?: string,
): LedgerEntry {
  return {
    id: createEntityId('txn'),
    at: Number.isFinite(at) ? Math.floor(at) : Date.now(),
    kind,
    amountCents,
    label,
    ...(refId ? { refId } : {}),
  };
}

/** Debit money and record an auditable transaction. Returns null if unaffordable. */
export function debit(
  state: GameState,
  amountCents: number,
  kind: LedgerKind,
  label: string,
  at: number = Date.now(),
  refId?: string,
): GameState | null {
  if (!Number.isFinite(amountCents) || amountCents <= 0) return null;
  const amount = Math.floor(amountCents);
  if (state.player.moneyCents < amount) return null;
  const withMoney: GameState = {
    ...state,
    player: { ...state.player, moneyCents: state.player.moneyCents - amount },
  };
  return appendLedger(withMoney, makeLedgerEntry(kind, -amount, label, at, refId));
}

/** Credit money and record an auditable transaction. */
export function credit(
  state: GameState,
  amountCents: number,
  kind: LedgerKind,
  label: string,
  at: number = Date.now(),
  refId?: string,
): GameState {
  if (!Number.isFinite(amountCents) || amountCents <= 0) return state;
  const amount = Math.floor(amountCents);
  const withMoney: GameState = {
    ...state,
    player: { ...state.player, moneyCents: state.player.moneyCents + amount },
  };
  return appendLedger(withMoney, makeLedgerEntry(kind, amount, label, at, refId));
}

export interface XpOutcome {
  state: GameState;
  leveledUp: boolean;
  previousLevel: number;
  newLevel: number;
}

/** Award experience. Level is always derived from the centralized XP table. */
export function awardXp(state: GameState, amount: number): XpOutcome {
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      state,
      leveledUp: false,
      previousLevel: state.player.level,
      newLevel: state.player.level,
    };
  }
  const xp = state.player.xp + Math.floor(amount);
  const level = getLevelForXp(xp);
  const leveledUp = level > state.player.level;
  return {
    state: {
      ...state,
      player: { ...state.player, xp, level },
    },
    leveledUp,
    previousLevel: state.player.level,
    newLevel: level,
  };
}

export interface SaleOutcome {
  state: GameState | null;
  itemId: ItemId;
  quantity: number;
  totalCents: number;
  error?: string;
}

/**
 * Sell a crop from warehouse inventory at the base market price.
 * Integer cents only; statistics and the ledger update atomically.
 */
export function sellItem(
  state: GameState,
  itemId: ItemId,
  quantity: number,
  at: number = Date.now(),
): SaleOutcome {
  const def = getItemDef(itemId);
  if (!def) {
    return { state: null, itemId, quantity, totalCents: 0, error: 'Unknown product.' };
  }
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { state: null, itemId, quantity, totalCents: 0, error: 'Choose at least 1 item to sell.' };
  }
  const amount = Math.floor(quantity);
  const owned = getItemCount(state, itemId);
  if (owned < amount) {
    return {
      state: null,
      itemId,
      quantity: amount,
      totalCents: 0,
      error: `You only have ${owned} ${def.name.toLowerCase()}.`,
    };
  }
  const totalCents = getSellValueCents(itemId, amount);
  const afterRemoval = removeItems(state, itemId, amount);
  if (!afterRemoval) {
    return { state: null, itemId, quantity: amount, totalCents: 0, error: 'Inventory changed.' };
  }
  const withSale: GameState = {
    ...afterRemoval,
    player: {
      ...afterRemoval.player,
      moneyCents: afterRemoval.player.moneyCents + totalCents,
    },
    stats: {
      ...afterRemoval.stats,
      itemsSold: afterRemoval.stats.itemsSold + amount,
      salesCents: afterRemoval.stats.salesCents + totalCents,
    },
  };
  const finalState = appendLedger(
    withSale,
    makeLedgerEntry(
      'sale',
      totalCents,
      `Sold ${amount} ${def.name}${amount === 1 ? '' : 's'}`,
      at,
    ),
  );
  return { state: finalState, itemId, quantity: amount, totalCents };
}

export function sumLedgerByKind(state: GameState, kind: LedgerKind): number {
  return state.ledger
    .filter((entry) => entry.kind === kind)
    .reduce((total, entry) => total + entry.amountCents, 0);
}

export interface BuyOutcome {
  state: GameState | null;
  error?: string;
  itemId: ItemId;
  quantity: number;
  totalCents: number;
}

/**
 * Buy a purchasable supply item at its configured base cost. Capacity and
 * money are checked before anything is changed; all amounts are integer cents.
 */
export function buyItem(
  state: GameState,
  itemId: ItemId,
  quantity: number,
  at: number = Date.now(),
): BuyOutcome {
  const def = getItemDef(itemId);
  if (!def) {
    return { state: null, itemId, quantity, totalCents: 0, error: 'Unknown supply item.' };
  }
  if (def.baseBuyPriceCents === undefined) {
    return {
      state: null,
      itemId,
      quantity,
      totalCents: 0,
      error: `${def.name} is not available to buy.`,
    };
  }
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { state: null, itemId, quantity, totalCents: 0, error: 'Choose at least 1 item to buy.' };
  }
  const amount = Math.floor(quantity);
  if (!canStore(state, amount)) {
    return {
      state: null,
      itemId,
      quantity: amount,
      totalCents: 0,
      error: 'Warehouse is full. Sell some goods before buying supplies.',
    };
  }
  const totalCents = def.baseBuyPriceCents * amount;
  const charged = debit(
    state,
    totalCents,
    'supply_purchase',
    `Bought ${amount} × ${def.name}`,
    at,
  );
  if (!charged) {
    return {
      state: null,
      itemId,
      quantity: amount,
      totalCents: 0,
      error: `Not enough money for ${amount} × ${def.name} (${formatMoney(totalCents)}).`,
    };
  }
  return {
    state: addItems(charged, itemId, amount),
    itemId,
    quantity: amount,
    totalCents,
  };
}
