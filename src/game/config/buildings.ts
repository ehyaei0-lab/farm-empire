import type {
  BuildableBuildingType,
  BuildingTypeId,
  Footprint,
  GridPoint,
} from '../core/types';

export interface BuildingDef {
  type: BuildingTypeId;
  name: string;
  description: string;
  footprint: Footprint;
  /** Construction cost in cents; only buildable types have a cost. */
  costCents: number;
  /** Fixed buildings are part of the original homestead and cannot be moved. */
  fixed: boolean;
  movable: boolean;
  removable: boolean;
  /** Fraction of the build cost refunded when demolished. */
  refundRate: number;
  /** Added storage capacity for warehouses. */
  storageCapacity: number;
  requiresLevel: number;
  /** Short label used in the settlement / construction-in-progress panel. */
  statusLabel: string;
}

export const BUILDING_DEFS: Record<BuildingTypeId, BuildingDef> = {
  field: {
    type: 'field',
    name: 'Field',
    description: 'A 2×2 plot of tilled soil ready for corn or wheat.',
    footprint: { w: 2, h: 2 },
    costCents: 8_000,
    fixed: false,
    movable: true,
    removable: true,
    refundRate: 0.5,
    storageCapacity: 0,
    requiresLevel: 1,
    statusLabel: 'Farmland',
  },
  warehouse: {
    type: 'warehouse',
    name: 'Warehouse',
    description: 'Adds storage capacity for every crop you harvest.',
    footprint: { w: 2, h: 2 },
    costCents: 24_000,
    fixed: false,
    movable: true,
    removable: true,
    refundRate: 0.5,
    storageCapacity: 120,
    requiresLevel: 2,
    statusLabel: 'Storage',
  },
  farmhouse: {
    type: 'farmhouse',
    name: 'Farmhouse',
    description: 'The heart of your homestead. Cozy, creaky, and full of ambition.',
    footprint: { w: 2, h: 2 },
    costCents: 0,
    fixed: true,
    movable: false,
    removable: false,
    refundRate: 0,
    storageCapacity: 0,
    requiresLevel: 1,
    statusLabel: 'Homestead',
  },
  barn: {
    type: 'barn',
    name: 'Old Barn',
    description: 'A weathered barn waiting for the livestock days ahead.',
    footprint: { w: 2, h: 2 },
    costCents: 0,
    fixed: true,
    movable: false,
    removable: false,
    refundRate: 0,
    storageCapacity: 0,
    requiresLevel: 1,
    statusLabel: 'Homestead',
  },
  coop: {
    type: 'coop',
    name: 'Chicken Coop',
    description: 'A warm, straw-lined coop. House hens, feed them and collect fresh eggs.',
    footprint: { w: 2, h: 2 },
    costCents: 15_000,
    fixed: false,
    movable: true,
    removable: true,
    refundRate: 0.5,
    storageCapacity: 0,
    requiresLevel: 1,
    statusLabel: 'Poultry',
  },
  feed_mill: {
    type: 'feed_mill',
    name: 'Feed Mill',
    description: 'A busy little mill that grinds corn into chicken feed on a production queue.',
    footprint: { w: 2, h: 2 },
    costCents: 22_000,
    fixed: false,
    movable: true,
    removable: true,
    refundRate: 0.5,
    storageCapacity: 0,
    requiresLevel: 2,
    statusLabel: 'Processing',
  },
  construction: {
    type: 'construction',
    name: 'Construction Plot',
    description: 'Timber and stone stacked for the next big thing.',
    footprint: { w: 2, h: 2 },
    costCents: 0,
    fixed: true,
    movable: false,
    removable: false,
    refundRate: 0,
    storageCapacity: 0,
    requiresLevel: 1,
    statusLabel: 'Reserved site',
  },
};

export const BUILD_MENU: BuildableBuildingType[] = [
  'field',
  'coop',
  'feed_mill',
  'warehouse',
];

export function getBuildingDef(type: string): BuildingDef | null {
  return (BUILDING_DEFS as Record<string, BuildingDef>)[type] ?? null;
}

export function isBuildableBuilding(type: string): type is BuildableBuildingType {
  return (
    type === 'field' ||
    type === 'coop' ||
    type === 'feed_mill' ||
    type === 'warehouse'
  );
}

/** Total storage capacity is derived from the warehouses currently owned. */
export function getStorageCapacityForBuildings(
  buildings: readonly { type: BuildingTypeId }[],
): number {
  return buildings.reduce(
    (total, building) => total + (BUILDING_DEFS[building.type]?.storageCapacity ?? 0),
    0,
  );
}

// ---------------------------------------------------------------------------
// Initial homestead layout
// ---------------------------------------------------------------------------

export const INITIAL_OWNED_RECT = { x: 6, y: 8, w: 16, h: 12 } as const;

export interface InitialBuildingSpec {
  type: BuildingTypeId;
  x: number;
  y: number;
}

export const INITIAL_BUILDINGS: readonly InitialBuildingSpec[] = [
  { type: 'farmhouse', x: 9, y: 9 },
  { type: 'barn', x: 17, y: 9 },
  { type: 'construction', x: 19, y: 9 },
  { type: 'warehouse', x: 8, y: 14 },
  { type: 'coop', x: 17, y: 14 },
  { type: 'field', x: 10, y: 16 },
  { type: 'field', x: 12, y: 16 },
];

/** Cobblestone lane tiles. Roads are decorative scenery and block construction. */
export const ROAD_TILES: readonly GridPoint[] = (() => {
  const tiles: GridPoint[] = [];
  for (let y = 8; y <= 19; y += 1) tiles.push({ x: 14, y });
  for (let x = 7; x <= 13; x += 1) tiles.push({ x, y: 12 });
  return tiles;
})();

/** Sparkling pond on the east side of the farm. */
export const POND_TILES: readonly GridPoint[] = [
  { x: 19, y: 16 },
  { x: 20, y: 16 },
  { x: 19, y: 17 },
  { x: 20, y: 17 },
];

export const ROAD_KEY_PREFIX = 'road';
export const POND_KEY_PREFIX = 'pond';
