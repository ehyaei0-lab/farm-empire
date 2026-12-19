import { describe, expect, it } from 'vitest';
import {
  FACTORY_CONFIG,
  RECIPE_DEFS,
  RECIPE_IDS,
  getDefaultRecipeIdForBuilding,
  getRecipeDef,
  getRecipeDurationMs,
  getRecipesForBuilding,
  validateRecipeDefinition,
  validateRecipeRegistry,
} from './recipes';

function validRecipe() {
  return structuredClone(RECIPE_DEFS.corn_to_chicken_feed);
}

describe('data-driven recipe configuration', () => {
  it('defines the feed mill recipe with all required generic fields', () => {
    const recipe = getRecipeDef('corn_to_chicken_feed');
    expect(recipe).not.toBeNull();
    expect(recipe).toMatchObject({
      id: 'corn_to_chicken_feed',
      buildingType: 'feed_mill',
      durationSeconds: 30,
      operatingCostCents: 100,
      requiredLevel: 2,
    });
    expect(recipe?.inputs).toEqual([{ itemId: 'corn', quantity: 1 }]);
    expect(recipe?.outputs).toEqual([{ itemId: 'chicken_feed', quantity: 8 }]);
    expect(getRecipeDurationMs(recipe!)).toBe(30_000);
    expect(FACTORY_CONFIG.queueCapacity).toBeGreaterThan(1);
  });

  it('discovers recipes by factory building type and picks a default for auto-production', () => {
    expect(RECIPE_IDS).toContain('corn_to_chicken_feed');
    expect(getRecipesForBuilding('feed_mill')).toHaveLength(1);
    expect(getRecipesForBuilding('feed_mill')[0].id).toBe('corn_to_chicken_feed');
    expect(getRecipesForBuilding('field')).toEqual([]);
    expect(getDefaultRecipeIdForBuilding('feed_mill')).toBe('corn_to_chicken_feed');
    expect(getDefaultRecipeIdForBuilding('field')).toBeNull();
    expect(getRecipeDef('not_a_recipe')).toBeNull();
  });

  it('validates a good recipe and the whole registry', () => {
    expect(validateRecipeDefinition(validRecipe())).toEqual([]);
    expect(validateRecipeRegistry()).toEqual([]);
  });

  it('reports invalid required fields, references and quantities', () => {
    expect(validateRecipeDefinition(null)).toEqual(['Recipe must be an object.']);

    const bad = validRecipe() as unknown as Record<string, unknown>;
    delete bad.name;
    bad.buildingType = 'space_station';
    bad.inputs = [];
    bad.outputs = [{ itemId: 'unobtainium', quantity: 0 }];
    bad.durationSeconds = 0;
    bad.operatingCostCents = -5;
    bad.requiredLevel = 0;
    const errors = validateRecipeDefinition(bad);
    expect(errors.length).toBeGreaterThanOrEqual(6);
    expect(errors.some((error) => /name/i.test(error))).toBe(true);
    expect(errors.some((error) => /buildingType/i.test(error))).toBe(true);
    expect(errors.some((error) => /inputs/i.test(error))).toBe(true);
    expect(errors.some((error) => /outputs/i.test(error))).toBe(true);
    expect(errors.some((error) => /durationSeconds/i.test(error))).toBe(true);
    expect(errors.some((error) => /operatingCost/i.test(error))).toBe(true);
    expect(errors.some((error) => /requiredLevel/i.test(error))).toBe(true);
  });

  it('rejects duplicate item lines, fractional quantities and mismatched registry keys', () => {
    const duplicateInputs = validRecipe();
    (duplicateInputs as unknown as Record<string, unknown>).inputs = [
      { itemId: 'corn', quantity: 1 },
      { itemId: 'corn', quantity: 2 },
    ];
    expect(validateRecipeDefinition(duplicateInputs).some((e) => /duplicate/i.test(e))).toBe(
      true,
    );

    const fractional = validRecipe();
    (fractional as unknown as Record<string, unknown>).inputs = [
      { itemId: 'corn', quantity: 1.5 },
    ];
    expect(validateRecipeDefinition(fractional).some((e) => /positive integer/i.test(e))).toBe(
      true,
    );

    const fractionCost = validRecipe();
    (fractionCost as unknown as Record<string, unknown>).operatingCostCents = 1.5;
    expect(
      validateRecipeDefinition(fractionCost).some((e) => /operatingCost/i.test(e)),
    ).toBe(true);

    const mismatched = validateRecipeRegistry({
      wrong_key: validRecipe(),
    });
    expect(mismatched.some((error) => /must match its registry key/i.test(error))).toBe(
      true,
    );
  });
});
