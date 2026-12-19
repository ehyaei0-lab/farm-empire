import {
  FACTORY_CONFIG,
  getDefaultRecipeIdForBuilding,
  getRecipeDef,
  getRecipeDurationMs,
  type RecipeDef,
} from '../config/recipes';
import { getItemDef } from '../config/items';
import { createEntityId } from '../core/ids';
import type {
  BuildingTypeId,
  FactoryState,
  GameState,
  ProductionJob,
  RecipeId,
} from '../core/types';
import { debit, formatMoney } from './economy';
import {
  addItems,
  getAvailableCapacity,
  getItemCount,
  removeItems,
} from './inventory';

export interface FactoryActionOutcome {
  state: GameState | null;
  error?: string;
  buildingId: string;
}

export interface EnqueueRecipeOutcome extends FactoryActionOutcome {
  jobId?: string;
  recipeId?: RecipeId;
  costCents?: number;
}

export interface FactoryJobView {
  job: ProductionJob;
  recipe: RecipeDef;
  status: 'queued' | 'running' | 'completed';
  progress: number;
  remainingMs: number;
}

function safeNow(now: number): number {
  return Number.isFinite(now) ? Math.max(0, Math.floor(now)) : Date.now();
}

function cloneFactory(factory: FactoryState): FactoryState {
  return {
    ...factory,
    queue: factory.queue.map((job) => ({ ...job })),
  };
}

/** Fresh factory state for a newly built factory building. */
export function createFactoryState(
  buildingType: BuildingTypeId,
  now: number,
): FactoryState {
  void safeNow(now);
  return {
    queue: [],
    autoProduce: false,
    paused: false,
    pausedAt: null,
    selectedRecipeId: getDefaultRecipeIdForBuilding(buildingType),
  };
}

function replaceFactory(
  state: GameState,
  buildingId: string,
  factory: FactoryState,
): GameState {
  return {
    ...state,
    buildings: state.buildings.map((building) =>
      building.id === buildingId ? { ...building, factory } : building,
    ),
  };
}

interface ConsumeOutcome {
  state: GameState | null;
  error?: string;
}

/**
 * Atomically check and consume recipe inputs plus the operating cost.
 * Nothing is mutated on failure, so a queue entry can never half-charge.
 */
function consumeInputsAndCost(
  state: GameState,
  recipe: RecipeDef,
  timestamp: number,
  jobId: string,
): ConsumeOutcome {
  for (const input of recipe.inputs) {
    const have = getItemCount(state, input.itemId);
    if (have < input.quantity) {
      const def = getItemDef(input.itemId);
      return {
        state: null,
        error: `Not enough ${def?.name ?? input.itemId}: need ${input.quantity}, have ${have}.`,
      };
    }
  }
  if (state.player.moneyCents < recipe.operatingCostCents) {
    return {
      state: null,
      error: `Not enough money for the operating cost (${formatMoney(recipe.operatingCostCents)}).`,
    };
  }

  let working = state;
  for (const input of recipe.inputs) {
    const after = removeItems(working, input.itemId, input.quantity);
    if (!after) {
      return { state: null, error: 'Recipe inputs changed while queuing.' };
    }
    working = after;
  }
  if (recipe.operatingCostCents > 0) {
    const charged = debit(
      working,
      recipe.operatingCostCents,
      'production_cost',
      `Production: ${recipe.name}`,
      timestamp,
      jobId,
    );
    if (!charged) {
      return { state: null, error: 'Not enough money for the operating cost.' };
    }
    working = charged;
  }
  return { state: working };
}

interface DeliverOutcome {
  state: GameState | null;
}

/** Deliver all outputs only if the warehouse can hold the whole batch. */
function deliverOutputs(state: GameState, recipe: RecipeDef): DeliverOutcome {
  const totalQuantity = recipe.outputs.reduce((sum, output) => sum + output.quantity, 0);
  if (getAvailableCapacity(state) < totalQuantity) {
    return { state: null };
  }
  let working = state;
  for (const output of recipe.outputs) {
    working = addItems(working, output.itemId, output.quantity);
  }
  return { state: working };
}

interface AutoEnqueueOutcome {
  state: GameState;
  factory: FactoryState;
}

/** Try to automatically queue one more batch of the selected recipe. */
function tryAutoEnqueue(
  state: GameState,
  factory: FactoryState,
  buildingType: BuildingTypeId,
  startAt: number,
): AutoEnqueueOutcome | null {
  if (factory.queue.length > 0) return null;
  if (!factory.selectedRecipeId) return null;
  const recipe = getRecipeDef(factory.selectedRecipeId);
  if (!recipe || recipe.buildingType !== buildingType) return null;
  if (state.player.level < recipe.requiredLevel) return null;

  const jobId = createEntityId('job');
  const consumed = consumeInputsAndCost(state, recipe, startAt, jobId);
  if (!consumed.state) return null;

  const nextFactory = cloneFactory(factory);
  nextFactory.queue.push({
    id: jobId,
    recipeId: recipe.id,
    startedAt: startAt,
    completedAt: null,
  });
  return { state: consumed.state, factory: nextFactory };
}

/**
 * Settle one factory up to `now` from timestamps.
 *
 * - Completed batches deliver outputs only when the warehouse has room; if
 *   full, the batch stays at the queue head with completedAt set.
 * - The next queued batch starts at the previous completion timestamp.
 * - Automatic production repeats the selected recipe while inputs and money
 *   remain.
 * - The same `now` twice is a no-op, preventing duplicate outputs.
 */
export function settleFactory(
  state: GameState,
  buildingId: string,
  now: number,
): GameState {
  const currentNow = safeNow(now);
  const initialBuilding = state.buildings.find((building) => building.id === buildingId);
  if (
    !initialBuilding ||
    initialBuilding.type !== 'feed_mill' ||
    !initialBuilding.factory
  ) {
    return state;
  }

  let working = state;
  let factory = cloneFactory(initialBuilding.factory);
  let changed = false;
  let steps = 0;

  while (steps < FACTORY_CONFIG.maxSettlementSteps) {
    steps += 1;

    if (factory.paused) {
      // Even while paused, a finished batch may be handed to the warehouse
      // once room is available. No new batch starts while paused.
      if (factory.queue.length > 0 && factory.queue[0].completedAt !== null) {
        const head = factory.queue[0];
        const recipe = getRecipeDef(head.recipeId);
        if (!recipe) break;
        const delivered = deliverOutputs(working, recipe);
        if (!delivered.state) break;
        working = delivered.state;
        factory.queue.shift();
        changed = true;
      }
      break;
    }

    if (factory.queue.length === 0) {
      if (!factory.autoProduce) break;
      const auto = tryAutoEnqueue(working, factory, initialBuilding.type, currentNow);
      if (!auto) break;
      working = auto.state;
      factory = auto.factory;
      changed = true;
      continue;
    }

    const head = factory.queue[0];

    if (head.completedAt !== null) {
      const recipe = getRecipeDef(head.recipeId);
      if (!recipe) break;
      const delivered = deliverOutputs(working, recipe);
      if (!delivered.state) break; // Warehouse full; keep the completed batch.
      working = delivered.state;
      const finishedAt = head.completedAt;
      factory.queue.shift();
      changed = true;

      if (factory.queue.length > 0) {
        factory.queue[0] = {
          ...factory.queue[0],
          startedAt: factory.queue[0].startedAt ?? finishedAt,
        };
        continue;
      }
      if (factory.autoProduce) {
        const auto = tryAutoEnqueue(working, factory, initialBuilding.type, finishedAt);
        if (!auto) break;
        working = auto.state;
        factory = auto.factory;
        continue;
      }
      break;
    }

    if (head.startedAt === null) {
      factory.queue[0] = { ...head, startedAt: currentNow };
      changed = true;
      continue;
    }

    const recipe = getRecipeDef(head.recipeId);
    if (!recipe) break;
    const completionAt = head.startedAt + getRecipeDurationMs(recipe);
    if (completionAt > currentNow) break;
    factory.queue[0] = { ...head, completedAt: completionAt };
    changed = true;
  }

  if (!changed) return state;
  return replaceFactory(working, buildingId, factory);
}

/** Settle every factory; deterministic in building order. */
export function settleAllFactories(state: GameState, now: number): GameState {
  const currentNow = safeNow(now);
  let working = state;
  for (const building of state.buildings) {
    if (building.type !== 'feed_mill' || !building.factory) continue;
    const settled = settleFactory(working, building.id, currentNow);
    if (settled !== working) working = settled;
  }
  return working;
}

/**
 * Queue one recipe batch. Inputs and the operating cost are consumed now;
 * outputs arrive when the batch's timestamp completes and the warehouse has
 * room. The queue is bounded by FACTORY_CONFIG.queueCapacity.
 */
export function enqueueRecipe(
  state: GameState,
  buildingId: string,
  recipeId: RecipeId,
  now: number = Date.now(),
): EnqueueRecipeOutcome {
  const currentNow = safeNow(now);
  const working = settleFactory(state, buildingId, currentNow);
  const building = working.buildings.find((item) => item.id === buildingId);
  if (!building) {
    return { state: null, error: 'That factory could not be found.', buildingId };
  }
  if (building.type !== 'feed_mill' || !building.factory) {
    return { state: null, error: 'That building is not a factory.', buildingId };
  }
  const recipe = getRecipeDef(recipeId);
  if (!recipe) {
    return { state: null, error: 'That recipe does not exist.', buildingId };
  }
  if (recipe.buildingType !== building.type) {
    return {
      state: null,
      error: `${recipe.name} cannot be made in a ${building.type}.`,
      buildingId,
    };
  }
  if (working.player.level < recipe.requiredLevel) {
    return {
      state: null,
      error: `Reach level ${recipe.requiredLevel} to run ${recipe.name}.`,
      buildingId,
    };
  }
  if (building.factory.queue.length >= FACTORY_CONFIG.queueCapacity) {
    return {
      state: null,
      error: `The production queue is full (${FACTORY_CONFIG.queueCapacity}/${FACTORY_CONFIG.queueCapacity}).`,
      buildingId,
    };
  }

  const jobId = createEntityId('job');
  const consumed = consumeInputsAndCost(working, recipe, currentNow, jobId);
  if (!consumed.state) {
    return {
      state: null,
      error: consumed.error ?? 'The batch could not be queued.',
      buildingId,
    };
  }

  const factory = cloneFactory(building.factory);
  const job: ProductionJob = {
    id: jobId,
    recipeId: recipe.id,
    startedAt: factory.paused || factory.queue.length > 0 ? null : currentNow,
    completedAt: null,
  };
  factory.queue.push(job);
  factory.selectedRecipeId = recipe.id;

  return {
    state: replaceFactory(consumed.state, buildingId, factory),
    buildingId,
    jobId,
    recipeId: recipe.id,
    costCents: recipe.operatingCostCents,
  };
}

export interface JobViewResult {
  job: ProductionJob;
  recipe: RecipeDef;
  status: 'queued' | 'running' | 'completed';
  progress: number;
  remainingMs: number;
}

/**
 * Pure UI/read helper: derive the displayed status of a job from timestamps
 * without mutating state or awarding outputs.
 */
export function getFactoryJobView(
  job: ProductionJob,
  factory: FactoryState,
  now: number,
): JobViewResult | null {
  const recipe = getRecipeDef(job.recipeId);
  if (!recipe) return null;
  const currentNow = safeNow(now);
  if (job.completedAt !== null) {
    return { job, recipe, status: 'completed', progress: 1, remainingMs: 0 };
  }
  if (job.startedAt === null) {
    return {
      job,
      recipe,
      status: 'queued',
      progress: 0,
      remainingMs: getRecipeDurationMs(recipe),
    };
  }
  const effectiveNow =
    factory.paused && factory.pausedAt !== null
      ? Math.min(currentNow, factory.pausedAt)
      : currentNow;
  const durationMs = getRecipeDurationMs(recipe);
  const elapsed = Math.max(0, effectiveNow - job.startedAt);
  const progress = Math.max(0, Math.min(1, elapsed / durationMs));
  return {
    job,
    recipe,
    status: 'running',
    progress,
    remainingMs: Math.max(0, durationMs - elapsed),
  };
}

/** Pause a factory, preserving the active batch's elapsed progress. */
export function pauseFactory(
  state: GameState,
  buildingId: string,
  now: number = Date.now(),
): FactoryActionOutcome {
  const currentNow = safeNow(now);
  const working = settleFactory(state, buildingId, currentNow);
  const building = working.buildings.find((item) => item.id === buildingId);
  if (!building) {
    return { state: null, error: 'That factory could not be found.', buildingId };
  }
  if (building.type !== 'feed_mill' || !building.factory) {
    return { state: null, error: 'That building is not a factory.', buildingId };
  }
  if (building.factory.paused) return { state: working, buildingId };
  const factory = cloneFactory(building.factory);
  factory.paused = true;
  factory.pausedAt = currentNow;
  return { state: replaceFactory(working, buildingId, factory), buildingId };
}

/** Resume a paused factory, shifting the active batch past paused time. */
export function resumeFactory(
  state: GameState,
  buildingId: string,
  now: number = Date.now(),
): FactoryActionOutcome {
  const currentNow = safeNow(now);
  const building = state.buildings.find((item) => item.id === buildingId);
  if (!building) {
    return { state: null, error: 'That factory could not be found.', buildingId };
  }
  if (building.type !== 'feed_mill' || !building.factory) {
    return { state: null, error: 'That building is not a factory.', buildingId };
  }
  if (!building.factory.paused) {
    return { state: settleFactory(state, buildingId, currentNow), buildingId };
  }

  // While still paused, deliver any finished batch that already has warehouse
  // room. This leaves the next batch unstarted so it begins at resume time.
  const settledWhilePaused = settleFactory(state, buildingId, currentNow);
  const pausedBuilding = settledWhilePaused.buildings.find(
    (item) => item.id === buildingId,
  );
  if (!pausedBuilding) {
    return { state: null, error: 'That factory could not be found.', buildingId };
  }
  const factory = cloneFactory(
    pausedBuilding.factory ?? createFactoryState(pausedBuilding.type, currentNow),
  );
  const pausedAt = factory.pausedAt ?? currentNow;
  const pausedDuration = Math.max(0, currentNow - pausedAt);
  factory.queue = factory.queue.map((job) => {
    if (job.startedAt === null || job.completedAt !== null) return job;
    return { ...job, startedAt: job.startedAt + pausedDuration };
  });
  factory.paused = false;
  factory.pausedAt = null;

  const resumed = replaceFactory(settledWhilePaused, buildingId, factory);
  return { state: settleFactory(resumed, buildingId, currentNow), buildingId };
}

/** Toggle automatic repeat production. Enabling may start a batch now. */
export function setFactoryAutoProduce(
  state: GameState,
  buildingId: string,
  enabled: boolean,
  now: number = Date.now(),
): FactoryActionOutcome {
  const currentNow = safeNow(now);
  const initialBuilding = state.buildings.find((item) => item.id === buildingId);
  if (!initialBuilding) {
    return { state: null, error: 'That factory could not be found.', buildingId };
  }
  if (initialBuilding.type !== 'feed_mill' || !initialBuilding.factory) {
    return { state: null, error: 'That building is not a factory.', buildingId };
  }

  if (!enabled) {
    // Disable first so settling cannot start one last automatic batch.
    const disabledFactory = cloneFactory(initialBuilding.factory);
    disabledFactory.autoProduce = false;
    const disabledState = replaceFactory(state, buildingId, disabledFactory);
    return {
      state: settleFactory(disabledState, buildingId, currentNow),
      buildingId,
    };
  }

  const working = settleFactory(state, buildingId, currentNow);
  const building = working.buildings.find((item) => item.id === buildingId);
  if (!building || building.type !== 'feed_mill' || !building.factory) {
    return { state: null, error: 'That factory could not be found.', buildingId };
  }
  const factory = cloneFactory(building.factory);
  factory.autoProduce = true;
  const updated = replaceFactory(working, buildingId, factory);
  return {
    state: settleFactory(updated, buildingId, currentNow),
    buildingId,
  };
}
