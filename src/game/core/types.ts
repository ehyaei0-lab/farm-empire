/**
 * Domain types for Farm Empire.
 *
 * These interfaces are the explicit game-state contract shared by the engine,
 * persistence layer and UI. Gameplay systems never read from browser storage
 * directly, and the rendering layer never owns authoritative state.
 */

export type CropId = 'corn' | 'wheat';
export type ItemId = 'corn' | 'wheat' | 'egg' | 'chicken_feed';
export type RecipeId = 'corn_to_chicken_feed';

export type BuildingTypeId =
  | 'field'
  | 'warehouse'
  | 'farmhouse'
  | 'barn'
  | 'coop'
  | 'feed_mill'
  | 'construction';

export type BuildableBuildingType = Extract<
  BuildingTypeId,
  'field' | 'warehouse' | 'coop' | 'feed_mill'
>;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Footprint {
  w: number;
  h: number;
}

export interface PlantedCrop {
  cropId: CropId;
  /** Unix timestamp in milliseconds. Growth is always derived from this. */
  plantedAt: number;
}

/**
 * Flock state for a chicken coop. Production and care are derived from the
 * lastSettledAt timestamp; no background timer is authoritative.
 */
export interface ChickenCoopState {
  /** Upgrade level, starting at 1. */
  level: number;
  /** Number of hens currently housed in this coop. */
  chickens: number;
  /** Chicken feed moved from the warehouse into the coop trough. */
  feedStock: number;
  /** Eggs laid and waiting to be collected, not yet in warehouse storage. */
  pendingEggs: number;
  /** Flock health, 0–100. */
  health: number;
  /** Flock happiness, 0–100. */
  happiness: number;
  /** Timestamp of the last settled production cycle. */
  lastSettledAt: number;
}

/** One batch in a factory queue. Inputs and cost are paid when enqueued. */
export interface ProductionJob {
  id: string;
  recipeId: RecipeId;
  /** When the batch started; null while waiting behind another batch. */
  startedAt: number | null;
  /** When the batch finished; outputs may still be waiting for space. */
  completedAt: number | null;
}

/**
 * Generic factory state. The queue head is the active (or completed-waiting)
 * batch; later entries are queued or paused. Production is derived from these
 * timestamps and never from background timers.
 */
export interface FactoryState {
  queue: ProductionJob[];
  autoProduce: boolean;
  paused: boolean;
  pausedAt: number | null;
  /** Recipe used for the next manual batch and automatic repeats. */
  selectedRecipeId: RecipeId | null;
}

export interface PlacedBuilding {
  /** Stable unique id; survives saves, moves and future network sync. */
  id: string;
  type: BuildingTypeId;
  /** Grid coordinates of the top-left footprint tile. */
  x: number;
  y: number;
  createdAt: number;
  /** Present only on fields that currently hold a growing or ready crop. */
  crop: PlantedCrop | null;
  /** Present only on chicken coops. */
  chickenCoop: ChickenCoopState | null;
  /** Present only on factories such as the feed mill. */
  factory: FactoryState | null;
}

export interface PlayerState {
  moneyCents: number;
  xp: number;
  level: number;
}

export interface PlayerSettings {
  showGrid: boolean;
  ambience: boolean;
}

export interface PlayerStats {
  cropsPlanted: number;
  cropsHarvested: number;
  itemsSold: number;
  salesCents: number;
  buildingsBuilt: number;
  buildingsRemoved: number;
}

export type StatMetric = keyof PlayerStats;

export type LedgerKind =
  | 'seed_purchase'
  | 'animal_purchase'
  | 'supply_purchase'
  | 'production_cost'
  | 'upgrade'
  | 'sale'
  | 'construction'
  | 'demolition_refund'
  | 'goal_reward'
  | 'level_reward';

/**
 * Every money movement is recorded as an auditable transaction with an explicit,
 * stable id. Signed amounts are stored in integer cents.
 */
export interface LedgerEntry {
  id: string;
  at: number;
  kind: LedgerKind;
  amountCents: number;
  label: string;
  refId?: string;
}

export type ToastTone = 'success' | 'error' | 'info';

export interface Toast {
  id: string;
  tone: ToastTone;
  message: string;
  createdAt: number;
}

export type InteractionMode =
  | { kind: 'idle' }
  | {
      kind: 'placing';
      buildingType: BuildableBuildingType;
      /** When set, an existing building is being relocated rather than created. */
      movingId: string | null;
    };

export interface GameState {
  version: 3;
  createdAt: number;
  worldSeed: number;
  player: PlayerState;
  inventory: Partial<Record<ItemId, number>>;
  buildings: PlacedBuilding[];
  /** Owned land rectangles. Expansion adds more rectangles in later phases. */
  ownedRects: Rect[];
  settings: PlayerSettings;
  stats: PlayerStats;
  completedGoalIds: string[];
  ledger: LedgerEntry[];
}

/** Snapshot consumed by React through useSyncExternalStore. */
export interface FarmStoreSnapshot {
  game: GameState;
  mode: InteractionMode;
  selectedBuildingId: string | null;
  toasts: Toast[];
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  lastSavedAt: number | null;
  cameraFocusNonce: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface GridPoint {
  x: number;
  y: number;
}

export interface WorldPoint {
  x: number;
  y: number;
}
