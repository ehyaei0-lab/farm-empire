import { BUILDING_DEFS, BUILD_MENU, getBuildingDef, isBuildableBuilding } from '../config/buildings';
import { GAME_CONFIG } from '../config/gameConfig';
import { getCropDef } from '../config/crops';
import { getItemDef } from '../config/items';
import { getRecipeDef } from '../config/recipes';
import { createEntityId } from '../core/ids';
import type {
  BuildableBuildingType,
  CropId,
  FarmStoreSnapshot,
  GameState,
  InteractionMode,
  ItemId,
  PlayerSettings,
  RecipeId,
  Toast,
  ToastTone,
} from '../core/types';
import { createInitialState } from '../state/createInitialState';
import { SaveService } from '../persistence/saveService';
import { buildBuilding, getBuildingById, relocateBuilding, removeBuilding } from '../systems/buildings';
import {
  buyChicken,
  buyChickenFeed,
  collectEggs,
  fillCoopFeed,
  settleAllCoops,
  upgradeCoop,
} from '../systems/chickens';
import { awardXp, formatMoney, sellItem as sellItemState } from '../systems/economy';
import { harvestCrop, plantCrop } from '../systems/farming';
import { completeGoals } from '../systems/goals';
import { getItemCount } from '../systems/inventory';
import {
  enqueueRecipe,
  pauseFactory,
  resumeFactory,
  setFactoryAutoProduce,
  settleAllFactories,
} from '../systems/production';

export interface UiMessage {
  message: string;
  tone: ToastTone;
}

/**
 * Framework-agnostic game controller.
 *
 * - Owns authoritative game state and exposes immutable snapshots to React.
 * - Exposes intents (plant, harvest, build, sell…) to Phaser and UI alike.
 * - Persistence runs only through SaveService; gameplay rules only in systems.
 * - All state transitions are atomic and validated before they are committed.
 */
export class GameController {
  private gameState: GameState;
  private mode: InteractionMode = { kind: 'idle' };
  private selectedBuildingId: string | null = null;
  private toasts: Toast[] = [];
  private saveStatus: FarmStoreSnapshot['saveStatus'] = 'idle';
  private lastSavedAt: number | null = null;
  private cameraFocusNonce = 0;
  private snapshot: FarmStoreSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly toastTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private autoSaveInterval: ReturnType<typeof setInterval> | null = null;
  private productionInterval: ReturnType<typeof setInterval> | null = null;
  private savePromise: Promise<void> | null = null;
  private saveQueued = false;
  private disposed = false;

  constructor(
    initialState: GameState,
    private readonly saveService: SaveService,
    private readonly now: () => number = () => Date.now(),
  ) {
    // Settlement on construction is the reopening path: offline coop cycles
    // become real pending eggs, feed consumption and care changes immediately.
    this.gameState = settleAllCoops(initialState, this.now());
    this.gameState = settleAllFactories(this.gameState, this.now());
    this.snapshot = this.makeSnapshot();
  }

  // -------------------------------------------------------------------------
  // React external-store integration
  // -------------------------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): FarmStoreSnapshot => this.snapshot;

  private makeSnapshot(): FarmStoreSnapshot {
    return {
      game: this.gameState,
      mode: this.mode,
      selectedBuildingId: this.selectedBuildingId,
      toasts: [...this.toasts],
      saveStatus: this.saveStatus,
      lastSavedAt: this.lastSavedAt,
      cameraFocusNonce: this.cameraFocusNonce,
    };
  }

  private emit(): void {
    if (this.disposed) return;
    this.snapshot = this.makeSnapshot();
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        // A broken UI subscriber must never break the game loop.
      }
    }
  }

  // -------------------------------------------------------------------------
  // Notifications
  // -------------------------------------------------------------------------

  addToast(message: string, tone: ToastTone = 'info'): void {
    this.queueToasts([{ message, tone }]);
    this.emit();
  }

  private queueToasts(messages: readonly UiMessage[]): void {
    if (messages.length === 0) return;
    const createdAt = this.now();
    const next = [...this.toasts];
    for (const item of messages) {
      const id = createEntityId('toast');
      const toast: Toast = { id, tone: item.tone, message: item.message, createdAt };
      next.push(toast);
      const timer = setTimeout(() => {
        this.toastTimers.delete(id);
        this.toasts = this.toasts.filter((entry) => entry.id !== id);
        this.emit();
      }, 4200);
      this.toastTimers.set(id, timer);
    }
    const max = GAME_CONFIG.persistence.maxStoredToasts;
    const trimmed = next.length > max ? next.slice(next.length - max) : next;
    // Clean timers for toasts that are no longer shown.
    const keptIds = new Set(trimmed.map((entry) => entry.id));
    for (const toast of next) {
      if (!keptIds.has(toast.id)) {
        const timer = this.toastTimers.get(toast.id);
        if (timer) clearTimeout(timer);
        this.toastTimers.delete(toast.id);
      }
    }
    this.toasts = trimmed;
  }

  dismissToast(id: string): void {
    const timer = this.toastTimers.get(id);
    if (timer) clearTimeout(timer);
    this.toastTimers.delete(id);
    this.toasts = this.toasts.filter((toast) => toast.id !== id);
    this.emit();
  }

  dismissAllToasts(): void {
    for (const timer of this.toastTimers.values()) clearTimeout(timer);
    this.toastTimers.clear();
    this.toasts = [];
    this.emit();
  }

  // -------------------------------------------------------------------------
  // Selection and interaction mode
  // -------------------------------------------------------------------------

  selectBuilding(buildingId: string | null): void {
    if (this.mode.kind !== 'idle') return;
    const nextId =
      buildingId && getBuildingById(this.gameState, buildingId) ? buildingId : null;
    if (nextId === this.selectedBuildingId) return;
    this.selectedBuildingId = nextId;
    this.emit();
  }

  beginBuild(type: BuildableBuildingType): boolean {
    if (!isBuildableBuilding(type)) {
      this.addToast('That building is not available yet.', 'info');
      return false;
    }
    const def = getBuildingDef(type);
    if (!def) return false;
    if (this.gameState.player.level < def.requiresLevel) {
      this.addToast(`Reach level ${def.requiresLevel} to build a ${def.name}.`, 'info');
      return false;
    }
    if (this.gameState.player.moneyCents < def.costCents) {
      this.addToast(
        `Not enough money for a ${def.name} (${formatMoney(def.costCents)}).`,
        'error',
      );
      return false;
    }
    this.mode = { kind: 'placing', buildingType: type, movingId: null };
    this.selectedBuildingId = null;
    this.emit();
    return true;
  }

  beginMoveSelected(): boolean {
    if (this.mode.kind !== 'idle') return false;
    if (!this.selectedBuildingId) return false;
    const building = getBuildingById(this.gameState, this.selectedBuildingId);
    if (!building) {
      this.selectedBuildingId = null;
      this.emit();
      return false;
    }
    const def = getBuildingDef(building.type);
    if (!def || !def.movable || !isBuildableBuilding(building.type)) {
      this.addToast(`${def?.name ?? 'That building'} cannot be moved.`, 'info');
      return false;
    }
    this.mode = { kind: 'placing', buildingType: building.type, movingId: building.id };
    this.selectedBuildingId = null;
    this.emit();
    return true;
  }

  cancelMode(): void {
    if (this.mode.kind === 'idle') return;
    this.mode = { kind: 'idle' };
    this.emit();
  }

  /**
   * Place a ghost at a grid anchor. Called by the Phaser scene after a ground
   * click in placement mode. Failures keep placement mode active and explain why.
   */
  tryPlaceAt(x: number, y: number): boolean {
    if (this.mode.kind !== 'placing') return false;
    const activeMode = this.mode;

    if (activeMode.movingId) {
      const outcome = relocateBuilding(this.gameState, activeMode.movingId, x, y);
      if (!outcome.state) {
        this.addToast(outcome.error ?? 'That building cannot be placed there.', 'error');
        return false;
      }
      const def = getBuildingDef(activeMode.buildingType);
      const messages: UiMessage[] = [
        { message: `${def?.name ?? 'Building'} moved.`, tone: 'success' },
      ];
      this.commit(outcome.state, {
        mode: { kind: 'idle' },
        selectedBuildingId: outcome.buildingId,
        messages,
      });
      return true;
    }

    const startedAt = this.now();
    const outcome = buildBuilding(
      this.gameState,
      activeMode.buildingType,
      x,
      y,
      startedAt,
    );
    if (!outcome.state || !outcome.buildingId) {
      this.addToast(outcome.error ?? 'That building cannot be placed there.', 'error');
      return false;
    }
    const def = getBuildingDef(activeMode.buildingType);
    const messages: UiMessage[] = [
      {
        message: `Built ${def?.name ?? 'building'} for ${formatMoney(def?.costCents ?? 0)}.`,
        tone: 'success',
      },
    ];
    const nextState = this.applyRewards(
      outcome.state,
      GAME_CONFIG.xp.constructBuilding,
      messages,
    );
    this.commit(nextState, {
      mode: { kind: 'idle' },
      selectedBuildingId: outcome.buildingId,
      messages,
    });
    return true;
  }

  // -------------------------------------------------------------------------
  // Farming and selling
  // -------------------------------------------------------------------------

  plantSelected(cropId: CropId): boolean {
    if (!this.selectedBuildingId || this.mode.kind !== 'idle') return false;
    const cropDef = getCropDef(cropId);
    if (!cropDef) {
      this.addToast('That crop is not available.', 'error');
      return false;
    }
    const outcome = plantCrop(
      this.gameState,
      this.selectedBuildingId,
      cropId,
      this.now(),
    );
    if (!outcome.state || !outcome.crop) {
      this.addToast(outcome.error ?? 'That crop cannot be planted here.', 'error');
      return false;
    }
    const messages: UiMessage[] = [
      {
        message: `Planted ${outcome.crop.name}. Seeds cost ${formatMoney(outcome.costCents ?? 0)}.`,
        tone: 'success',
      },
    ];
    const nextState = this.applyRewards(
      outcome.state,
      GAME_CONFIG.xp.plantCrop,
      messages,
    );
    this.commit(nextState, { messages });
    return true;
  }

  harvestSelected(): boolean {
    if (!this.selectedBuildingId || this.mode.kind !== 'idle') return false;
    const outcome = harvestCrop(this.gameState, this.selectedBuildingId, this.now());
    if (!outcome.state || !outcome.itemId || !outcome.quantity) {
      this.addToast(outcome.error ?? 'Nothing is ready to harvest.', 'info');
      return false;
    }
    const messages: UiMessage[] = [
      {
        message: `Harvested ${outcome.quantity} ${outcome.cropName} — stored in the warehouse.`,
        tone: 'success',
      },
    ];
    const nextState = this.applyRewards(
      outcome.state,
      GAME_CONFIG.xp.harvestCrop,
      messages,
    );
    this.commit(nextState, { messages });
    return true;
  }

  sellItem(itemId: ItemId, quantity = 1): boolean {
    const outcome = sellItemState(this.gameState, itemId, quantity, this.now());
    if (!outcome.state) {
      this.addToast(outcome.error ?? 'That sale could not be completed.', 'error');
      return false;
    }
    const name = getItemName(itemId);
    const messages: UiMessage[] = [
      {
        message: `Sold ${outcome.quantity} ${name}${outcome.quantity === 1 ? '' : 's'} for ${formatMoney(outcome.totalCents)}.`,
        tone: 'success',
      },
    ];
    const nextState = this.applyRewards(outcome.state, 0, messages);
    this.commit(nextState, { messages });
    return true;
  }

  sellAll(itemId: ItemId): boolean {
    const quantity = getItemCount(this.gameState, itemId);
    if (quantity <= 0) {
      this.addToast(`No ${getItemName(itemId)} to sell.`, 'info');
      return false;
    }
    return this.sellItem(itemId, quantity);
  }

  // -------------------------------------------------------------------------
  // Chickens and eggs
  // -------------------------------------------------------------------------

  /** Buy the configured chicken-feed bundle into warehouse storage. */
  buyChickenFeed(): boolean {
    const outcome = buyChickenFeed(this.gameState, this.now());
    if (!outcome.state) {
      this.addToast(outcome.error ?? 'Chicken feed could not be bought.', 'error');
      return false;
    }
    const messages: UiMessage[] = [
      {
        message: `Bought ${outcome.quantity} chicken feed for ${formatMoney(outcome.totalCents)}.`,
        tone: 'success',
      },
    ];
    this.commit(outcome.state, { messages });
    return true;
  }

  /** Buy one hen and house it in the selected coop. */
  buySelectedChicken(): boolean {
    if (!this.selectedBuildingId || this.mode.kind !== 'idle') return false;
    const outcome = buyChicken(this.gameState, this.selectedBuildingId, this.now());
    if (!outcome.state || !outcome.chickens) {
      this.addToast(outcome.error ?? 'A hen could not be bought.', 'error');
      return false;
    }
    const messages: UiMessage[] = [
      {
        message: `A new hen moved in (${outcome.chickens}/${outcome.capacity} housed).`,
        tone: 'success',
      },
    ];
    this.commit(outcome.state, { messages });
    return true;
  }

  /** Move feed from warehouse stock into the selected coop's trough. */
  fillSelectedCoopFeed(): boolean {
    if (!this.selectedBuildingId || this.mode.kind !== 'idle') return false;
    const outcome = fillCoopFeed(this.gameState, this.selectedBuildingId, this.now());
    if (!outcome.state || !outcome.moved) {
      this.addToast(outcome.error ?? 'The feed trough could not be filled.', 'error');
      return false;
    }
    const messages: UiMessage[] = [
      {
        message: `Filled the trough with ${outcome.moved} feed (${outcome.feedStock}/${outcome.feedCapacity}).`,
        tone: 'success',
      },
    ];
    this.commit(outcome.state, { messages });
    return true;
  }

  /** Collect laid eggs from the selected coop into warehouse inventory. */
  collectSelectedEggs(): boolean {
    if (!this.selectedBuildingId || this.mode.kind !== 'idle') return false;
    const outcome = collectEggs(this.gameState, this.selectedBuildingId, this.now());
    if (!outcome.state || !outcome.collected) {
      this.addToast(outcome.error ?? 'No eggs could be collected.', 'error');
      return false;
    }
    const messages: UiMessage[] = [
      {
        message: `Collected ${outcome.collected} egg${outcome.collected === 1 ? '' : 's'} into the warehouse.`,
        tone: 'success',
      },
    ];
    if ((outcome.remainingPending ?? 0) > 0) {
      messages.push({
        message: `${outcome.remainingPending} egg${outcome.remainingPending === 1 ? '' : 's'} still wait in the coop.`,
        tone: 'info',
      });
    }
    this.commit(outcome.state, { messages });
    return true;
  }

  /** Upgrade the selected coop to the next housing/trough level. */
  upgradeSelectedCoop(): boolean {
    if (!this.selectedBuildingId || this.mode.kind !== 'idle') return false;
    const outcome = upgradeCoop(this.gameState, this.selectedBuildingId, this.now());
    if (!outcome.state || !outcome.newLevel) {
      this.addToast(outcome.error ?? 'The coop could not be upgraded.', 'error');
      return false;
    }
    const messages: UiMessage[] = [
      {
        message: `Coop upgraded to level ${outcome.newLevel}. Houses ${outcome.capacity} hens; trough holds ${outcome.feedCapacity}.`,
        tone: 'success',
      },
    ];
    this.commit(outcome.state, { messages });
    return true;
  }

  // -------------------------------------------------------------------------
  // Factory production
  // -------------------------------------------------------------------------

  /** Queue one batch of a recipe in the selected factory. */
  queueFactoryRecipe(recipeId: RecipeId): boolean {
    if (!this.selectedBuildingId || this.mode.kind !== 'idle') return false;
    const outcome = enqueueRecipe(
      this.gameState,
      this.selectedBuildingId,
      recipeId,
      this.now(),
    );
    if (!outcome.state) {
      this.addToast(outcome.error ?? 'The batch could not be queued.', 'error');
      return false;
    }
    const recipe = getRecipeDef(recipeId);
    const messages: UiMessage[] = [
      {
        message: `Queued ${recipe?.name ?? 'production batch'}. Inputs and operating cost were consumed.`,
        tone: 'success',
      },
    ];
    this.commit(outcome.state, { messages });
    return true;
  }

  /** Pause or resume the selected factory. */
  toggleSelectedFactoryPause(): boolean {
    if (!this.selectedBuildingId || this.mode.kind !== 'idle') return false;
    const building = getBuildingById(this.gameState, this.selectedBuildingId);
    if (!building || building.type !== 'feed_mill' || !building.factory) {
      this.addToast('That building is not a factory.', 'error');
      return false;
    }
    const wasPaused = building.factory.paused;
    const outcome = wasPaused
      ? resumeFactory(this.gameState, building.id, this.now())
      : pauseFactory(this.gameState, building.id, this.now());
    if (!outcome.state) {
      this.addToast(outcome.error ?? 'The factory could not change state.', 'error');
      return false;
    }
    const messages: UiMessage[] = [
      {
        message: wasPaused ? 'Production resumed.' : 'Production paused.',
        tone: 'info',
      },
    ];
    this.commit(outcome.state, { messages });
    return true;
  }

  /** Enable or disable automatic repeats of the selected recipe. */
  setSelectedFactoryAutoProduce(enabled: boolean): boolean {
    if (!this.selectedBuildingId || this.mode.kind !== 'idle') return false;
    const outcome = setFactoryAutoProduce(
      this.gameState,
      this.selectedBuildingId,
      enabled,
      this.now(),
    );
    if (!outcome.state) {
      this.addToast(outcome.error ?? 'Auto-production could not be changed.', 'error');
      return false;
    }
    const messages: UiMessage[] = [
      {
        message: enabled ? 'Auto-production enabled.' : 'Auto-production disabled.',
        tone: 'info',
      },
    ];
    this.commit(outcome.state, { messages });
    return true;
  }

  demolishSelected(): boolean {
    if (!this.selectedBuildingId || this.mode.kind !== 'idle') return false;
    const outcome = removeBuilding(this.gameState, this.selectedBuildingId, this.now());
    if (!outcome.state || !outcome.removedType) {
      this.addToast(outcome.error ?? 'That building cannot be removed.', 'error');
      return false;
    }
    const removedDef = getBuildingDef(outcome.removedType);
    const messages: UiMessage[] = [];
    const refund = outcome.refundCents ?? 0;
    messages.push({
      message:
        refund > 0
          ? `Removed ${removedDef?.name ?? 'building'}. Refund: ${formatMoney(refund)}.`
          : `Removed ${removedDef?.name ?? 'building'}.`,
      tone: 'success',
    });
    if (outcome.lostCrop) {
      messages.push({
        message: 'The growing crop in that field was lost.',
        tone: 'info',
      });
    }
    const nextState = this.applyRewards(outcome.state, 0, messages);
    this.commit(nextState, { selectedBuildingId: null, messages });
    return true;
  }

  // -------------------------------------------------------------------------
  // Rewards and goals
  // -------------------------------------------------------------------------

  /**
   * Grant XP, complete any newly satisfied goals and collect notification
   * messages. Goal rewards are applied exactly once because completion ids
   * are part of game state.
   */
  private applyRewards(
    stateAfterAction: GameState,
    xpGain: number,
    messages: UiMessage[],
  ): GameState {
    const beforeLevel = this.gameState.player.level;
    let next = xpGain > 0 ? awardXp(stateAfterAction, xpGain).state : stateAfterAction;

    const goalOutcome = completeGoals(next, this.now());
    next = goalOutcome.state;
    for (const goal of goalOutcome.completed) {
      messages.push({
        message: `Goal complete — ${goal.title}! +${formatMoney(goal.rewardCents)}, +${goal.rewardXp} XP.`,
        tone: 'success',
      });
    }

    const afterLevel = next.player.level;
    if (afterLevel > beforeLevel) {
      messages.push({
        message: `Level up! You reached level ${afterLevel}.`,
        tone: 'success',
      });
      for (const type of BUILD_MENU) {
        const def = BUILDING_DEFS[type];
        if (def.requiresLevel > beforeLevel && def.requiresLevel <= afterLevel) {
          messages.push({
            message: `New build unlocked: ${def.name}.`,
            tone: 'info',
          });
        }
      }
    }
    return next;
  }

  // -------------------------------------------------------------------------
  // Settings, camera, reset
  // -------------------------------------------------------------------------

  setSetting<K extends keyof PlayerSettings>(key: K, value: PlayerSettings[K]): void {
    if (this.gameState.settings[key] === value) return;
    const next: GameState = {
      ...this.gameState,
      settings: { ...this.gameState.settings, [key]: value } as PlayerSettings,
    };
    this.commit(next, { silentSave: false });
  }

  recenterCamera(): void {
    this.cameraFocusNonce += 1;
    this.emit();
  }

  async resetFarm(): Promise<void> {
    this.mode = { kind: 'idle' };
    this.selectedBuildingId = null;
    this.toasts = [];
    for (const timer of this.toastTimers.values()) clearTimeout(timer);
    this.toastTimers.clear();
    this.gameState = createInitialState(this.now());
    this.cameraFocusNonce += 1;
    this.queueToasts([{ message: 'A fresh farm is ready. Happy growing!', tone: 'success' }]);
    this.emit();
    this.scheduleAutosave();
    await this.persistNow();
  }

  // -------------------------------------------------------------------------
  // State commit and persistence
  // -------------------------------------------------------------------------

  private commit(
    nextState: GameState,
    options: {
      mode?: InteractionMode;
      selectedBuildingId?: string | null;
      messages?: UiMessage[];
      silentSave?: boolean;
    } = {},
  ): void {
    this.gameState = nextState;
    if (options.mode !== undefined) this.mode = options.mode;
    if (options.selectedBuildingId !== undefined) {
      this.selectedBuildingId = options.selectedBuildingId;
    }
    if (
      this.selectedBuildingId &&
      !this.gameState.buildings.some((building) => building.id === this.selectedBuildingId)
    ) {
      this.selectedBuildingId = null;
    }
    if (this.selectedBuildingId && this.mode.kind !== 'idle') {
      // Selection is only meaningful in idle mode; placement owns the cursor.
      this.selectedBuildingId = null;
    }
    if (options.messages && options.messages.length > 0) {
      this.queueToasts(options.messages);
    }
    if (!options.silentSave) this.scheduleAutosave();
    this.emit();
  }

  startAutoSave(): void {
    if (this.autoSaveInterval !== null) return;
    this.autoSaveInterval = setInterval(() => {
      void this.persistNow();
    }, GAME_CONFIG.persistence.autosaveIntervalMs);
    // A one-second derived tick makes open factories finish batches and keeps
    // snapshots current. Timestamps, not this interval, decide completion.
    this.productionInterval = setInterval(() => {
      this.tickProduction();
    }, 1_000);
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', this.handlePageHide);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private readonly handlePageHide = (): void => {
    void this.persistNow();
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      void this.persistNow();
    }
  };

  private tickProduction(): void {
    if (this.disposed) return;
    const next = settleAllFactories(this.gameState, this.now());
    if (next === this.gameState) return;
    this.gameState = next;
    this.scheduleAutosave();
    this.emit();
  }

  private scheduleAutosave(): void {
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.persistNow();
    }, GAME_CONFIG.persistence.autosaveDebounceMs);
  }

  /** Request a save. Concurrent calls are serialized and the latest state wins. */
  persistNow = (): Promise<void> => {
    this.saveQueued = true;
    if (!this.savePromise) {
      this.savePromise = this.runSaveLoop();
    }
    return this.savePromise;
  };

  private async runSaveLoop(): Promise<void> {
    try {
      while (this.saveQueued) {
        this.saveQueued = false;
        if (this.disposed) return;
        this.saveStatus = 'saving';
        this.emit();
        try {
          await this.saveService.save(this.gameState);
          this.saveStatus = 'saved';
          this.lastSavedAt = this.now();
        } catch {
          this.saveStatus = 'error';
          this.queueToasts([
            {
              message: 'Could not save progress. Check your browser storage and try again.',
              tone: 'error',
            },
          ]);
        }
        this.emit();
      }
    } finally {
      this.savePromise = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    if (this.autoSaveInterval !== null) clearInterval(this.autoSaveInterval);
    if (this.productionInterval !== null) clearInterval(this.productionInterval);
    for (const timer of this.toastTimers.values()) clearTimeout(timer);
    this.toastTimers.clear();
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.handlePageHide);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.listeners.clear();
  }
}

function getItemName(itemId: ItemId): string {
  return getItemDef(itemId)?.name ?? itemId;
}
