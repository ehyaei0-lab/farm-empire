import type { ItemId } from '../core/types';

export type CropId = 'corn' | 'wheat';

export interface CropDef {
  id: CropId;
  name: string;
  description: string;
  /** Cost of one planting, in integer cents. */
  seedCostCents: number;
  /** Real elapsed seconds required to reach maturity. */
  growthSeconds: number;
  yieldItemId: ItemId;
  yieldQuantity: number;
  /** One unit sells for this price at the base market. */
  sellPriceCents: number;
  requiredLevel: number;
  /** UI accent colour for crop cards and progress bars. */
  accent: string;
  accentSoft: string;
  /**
   * Fraction thresholds for the four visual growth stages.
   * Stage 1: sprout, 2: growing, 3: ripening, 4: ready.
   */
  stageThresholds: readonly [number, number, number, number];
  /** Future watering requirement; kept in config so the UI can evolve cleanly. */
  waterRequired: boolean;
}

export const CROP_DEFS: Record<CropId, CropDef> = {
  corn: {
    id: 'corn',
    name: 'Corn',
    description: 'A high-yield crop for patient farmers. Plant, wait, and cash in.',
    seedCostCents: 1_200,
    growthSeconds: 40,
    yieldItemId: 'corn',
    yieldQuantity: 6,
    sellPriceCents: 600,
    requiredLevel: 1,
    accent: '#f6c344',
    accentSoft: '#fff1b8',
    stageThresholds: [0, 0.34, 0.67, 1],
    waterRequired: false,
  },
  wheat: {
    id: 'wheat',
    name: 'Wheat',
    description: 'A quick, dependable grain that matures faster than corn.',
    seedCostCents: 800,
    growthSeconds: 30,
    yieldItemId: 'wheat',
    yieldQuantity: 5,
    sellPriceCents: 500,
    requiredLevel: 1,
    accent: '#e9b44c',
    accentSoft: '#f8e8bd',
    stageThresholds: [0, 0.34, 0.67, 1],
    waterRequired: false,
  },
};

export const CROP_IDS = Object.keys(CROP_DEFS) as CropId[];

export function getCropDef(id: string): CropDef | null {
  return (CROP_DEFS as Record<string, CropDef>)[id] ?? null;
}

export function getCropDurationMs(crop: CropDef, speed = 1): number {
  return Math.max(1, crop.growthSeconds * 1_000) / Math.max(0.01, speed);
}

/** Estimated gross revenue in cents for one harvest of this crop. */
export function getCropGrossRevenueCents(crop: CropDef): number {
  return crop.yieldQuantity * crop.sellPriceCents;
}

export function getCropProfitCents(crop: CropDef): number {
  return getCropGrossRevenueCents(crop) - crop.seedCostCents;
}
