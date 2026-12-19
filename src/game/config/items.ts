import type { ItemId } from '../core/types';

export type ItemCategory = 'crop' | 'animal' | 'supply';

export interface ItemDef {
  id: ItemId;
  name: string;
  description: string;
  /** Base market value for one unit, in integer cents. */
  baseSellPriceCents: number;
  /** Base supply cost for one unit. Only purchasable items define this. */
  baseBuyPriceCents?: number;
  category: ItemCategory;
}

/**
 * Product definitions. Future products (milk, flour, bread, clothes…) are
 * added here and automatically become sellable through the item registry.
 * Supplies such as chicken feed define a buy price and can be purchased.
 */
export const ITEM_DEFS: Record<ItemId, ItemDef> = {
  corn: {
    id: 'corn',
    name: 'Corn',
    description: 'Sweet golden cobs. A reliable first cash crop.',
    baseSellPriceCents: 600,
    category: 'crop',
  },
  wheat: {
    id: 'wheat',
    name: 'Wheat',
    description: 'Fast-growing grain that keeps the farm moving.',
    baseSellPriceCents: 500,
    category: 'crop',
  },
  egg: {
    id: 'egg',
    name: 'Egg',
    description: 'Fresh eggs from the coop. A steady seller at market.',
    baseSellPriceCents: 500,
    category: 'animal',
  },
  chicken_feed: {
    id: 'chicken_feed',
    name: 'Chicken Feed',
    description: 'Wholesome grain feed for the coop trough.',
    baseSellPriceCents: 50,
    baseBuyPriceCents: 100,
    category: 'supply',
  },
};

export const ITEM_IDS = Object.keys(ITEM_DEFS) as ItemId[];

export function getItemDef(id: string): ItemDef | null {
  return (ITEM_DEFS as Record<string, ItemDef>)[id] ?? null;
}

/** Integer cents for a given quantity; never floating point. */
export function getSellValueCents(itemId: ItemId, quantity: number): number {
  const def = ITEM_DEFS[itemId];
  if (!def || quantity <= 0) return 0;
  return def.baseSellPriceCents * Math.floor(quantity);
}
