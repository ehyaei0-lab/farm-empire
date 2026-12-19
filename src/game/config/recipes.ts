import { BUILDING_DEFS } from './buildings';
import { ITEM_DEFS } from './items';
import type { BuildingTypeId, ItemId, RecipeId } from '../core/types';

export interface RecipeInput {
  itemId: ItemId;
  quantity: number;
}

export interface RecipeOutput {
  itemId: ItemId;
  quantity: number;
}

export interface RecipeDef {
  id: RecipeId;
  name: string;
  description: string;
  /** Factory building type that can run this recipe. */
  buildingType: BuildingTypeId;
  inputs: readonly RecipeInput[];
  outputs: readonly RecipeOutput[];
  durationSeconds: number;
  /** Integer cents charged when a batch is enqueued. */
  operatingCostCents: number;
  requiredLevel: number;
}

export const FACTORY_CONFIG = {
  /** Maximum batches waiting or running in one factory queue. */
  queueCapacity: 4,
  /** Safety cap for one settlement pass; inputs normally empty the queue first. */
  maxSettlementSteps: 500,
} as const;

/**
 * All factory recipes. Adding a recipe here is enough for the generic engine
 * and UI to discover it; no production chain is hardcoded in the engine.
 */
export const RECIPE_DEFS: Record<RecipeId, RecipeDef> = {
  corn_to_chicken_feed: {
    id: 'corn_to_chicken_feed',
    name: 'Mill Chicken Feed',
    description: 'Grind one corn into a generous batch of chicken feed for the coop.',
    buildingType: 'feed_mill',
    inputs: [{ itemId: 'corn', quantity: 1 }],
    outputs: [{ itemId: 'chicken_feed', quantity: 8 }],
    durationSeconds: 30,
    operatingCostCents: 100,
    requiredLevel: 2,
  },
};

export const RECIPE_IDS = Object.keys(RECIPE_DEFS) as RecipeId[];

export function getRecipeDef(id: string): RecipeDef | null {
  return (RECIPE_DEFS as Record<string, RecipeDef>)[id] ?? null;
}

export function getRecipesForBuilding(buildingType: BuildingTypeId): RecipeDef[] {
  return RECIPE_IDS.map((id) => RECIPE_DEFS[id]).filter(
    (recipe) => recipe.buildingType === buildingType,
  );
}

/** First recipe for a factory type, used as the default auto-produce choice. */
export function getDefaultRecipeIdForBuilding(
  buildingType: BuildingTypeId,
): RecipeId | null {
  return getRecipesForBuilding(buildingType)[0]?.id ?? null;
}

export function getRecipeDurationMs(recipe: RecipeDef): number {
  return Math.max(1, recipe.durationSeconds * 1_000);
}

export function isKnownItemId(value: unknown): value is ItemId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ITEM_DEFS, value);
}

export function isKnownBuildingType(value: unknown): value is BuildingTypeId {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(BUILDING_DEFS, value)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateItemLines(
  lines: unknown,
  label: string,
  errors: string[],
): void {
  if (!Array.isArray(lines) || lines.length === 0) {
    errors.push(`${label} must contain at least one entry.`);
    return;
  }
  const seen = new Set<string>();
  lines.forEach((line, index) => {
    const where = `${label}[${index}]`;
    if (!isRecord(line)) {
      errors.push(`${where} must be an object.`);
      return;
    }
    if (!isKnownItemId(line.itemId)) {
      errors.push(`${where}.itemId must reference a known item.`);
    } else if (seen.has(line.itemId)) {
      errors.push(`${label} contains duplicate item "${line.itemId}".`);
    } else {
      seen.add(line.itemId);
    }
    if (
      typeof line.quantity !== 'number' ||
      !Number.isInteger(line.quantity) ||
      line.quantity <= 0
    ) {
      errors.push(`${where}.quantity must be a positive integer.`);
    }
  });
}

/**
 * Validate a recipe definition. Returns a list of human-readable errors;
 * an empty list means the recipe is structurally valid and references known
 * items/buildings. This keeps future recipes safe without engine changes.
 */
export function validateRecipeDefinition(candidate: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(candidate)) return ['Recipe must be an object.'];

  if (typeof candidate.id !== 'string' || candidate.id.trim().length === 0) {
    errors.push('Recipe id must be a non-empty string.');
  }
  if (typeof candidate.name !== 'string' || candidate.name.trim().length === 0) {
    errors.push('Recipe name must be a non-empty string.');
  }
  if (typeof candidate.description !== 'string' || candidate.description.trim().length === 0) {
    errors.push('Recipe description must be a non-empty string.');
  }
  if (!isKnownBuildingType(candidate.buildingType)) {
    errors.push('Recipe buildingType must reference a known building.');
  }
  validateItemLines(candidate.inputs, 'inputs', errors);
  validateItemLines(candidate.outputs, 'outputs', errors);

  if (
    typeof candidate.durationSeconds !== 'number' ||
    !Number.isFinite(candidate.durationSeconds) ||
    candidate.durationSeconds <= 0
  ) {
    errors.push('Recipe durationSeconds must be a positive number.');
  }
  if (
    typeof candidate.operatingCostCents !== 'number' ||
    !Number.isSafeInteger(candidate.operatingCostCents) ||
    candidate.operatingCostCents < 0
  ) {
    errors.push('Recipe operatingCostCents must be a non-negative integer.');
  }
  if (
    typeof candidate.requiredLevel !== 'number' ||
    !Number.isInteger(candidate.requiredLevel) ||
    candidate.requiredLevel < 1
  ) {
    errors.push('Recipe requiredLevel must be a positive integer.');
  }
  return errors;
}

/** Validate the whole registry, including key/id agreement. */
export function validateRecipeRegistry(
  recipes: Record<string, unknown> = RECIPE_DEFS,
): string[] {
  const errors: string[] = [];
  for (const [key, candidate] of Object.entries(recipes)) {
    const recipeErrors = validateRecipeDefinition(candidate);
    for (const error of recipeErrors) {
      errors.push(`${key}: ${error}`);
    }
    if (isRecord(candidate) && typeof candidate.id === 'string' && candidate.id !== key) {
      errors.push(`${key}: recipe id "${candidate.id}" must match its registry key.`);
    }
  }
  return errors;
}
