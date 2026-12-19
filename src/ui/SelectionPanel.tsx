import { CROP_IDS, getCropDef, getCropDurationMs, getCropGrossRevenueCents, getCropProfitCents } from '../game/config/crops';
import { getBuildingDef } from '../game/config/buildings';
import {
  CHICKEN_CONFIG,
  createCoopState,
  getCoopLevelDef,
  getCoopUpgradeCostCents,
  getFeedBundleCostCents,
  getNextCoopLevelDef,
} from '../game/config/chickens';
import { getItemDef } from '../game/config/items';
import {
  FACTORY_CONFIG,
  getRecipeDef,
  getRecipeDurationMs,
  getRecipesForBuilding,
  type RecipeDef,
} from '../game/config/recipes';
import { formatMoney } from '../game/systems/economy';
import { getCropProgress, formatRemaining } from '../game/systems/farming';
import { getCoopCycleInfo } from '../game/systems/chickens';
import { getStorageSummary } from '../game/systems/buildings';
import { getItemCount } from '../game/systems/inventory';
import {
  createFactoryState,
  getFactoryJobView,
} from '../game/systems/production';
import type { FarmStoreSnapshot, ItemId, PlacedBuilding } from '../game/core/types';
import type { GameController } from '../game/state/GameController';
import { Icon, type IconName } from './Icon';
import { SidePanel } from './SidePanel';
import { useNow } from './hooks';

interface SelectionPanelProps {
  controller: GameController;
  snapshot: FarmStoreSnapshot;
  building: PlacedBuilding;
  onClose: () => void;
  onOpenInventory: () => void;
}

const STAGE_LABELS = [
  'Empty soil',
  'Sprouting',
  'Growing',
  'Ripening',
  'Ready to harvest',
] as const;

function buildingIcon(type: PlacedBuilding['type']): IconName {
  switch (type) {
    case 'field':
      return 'field';
    case 'warehouse':
      return 'warehouse';
    case 'farmhouse':
      return 'home';
    case 'coop':
      return 'barn';
    case 'feed_mill':
      return 'factory';
    case 'construction':
      return 'build';
    case 'barn':
    default:
      return 'barn';
  }
}

function itemIconName(itemId: ItemId): IconName {
  if (itemId === 'corn') return 'corn';
  if (itemId === 'wheat') return 'wheat';
  if (itemId === 'egg') return 'egg';
  return 'feed';
}

function recipeQueueLabel(
  recipe: RecipeDef,
  state: FarmStoreSnapshot['game'],
  queueFull: boolean,
): { label: string; canQueue: boolean } {
  if (state.player.level < recipe.requiredLevel) {
    return { label: `Unlocks at level ${recipe.requiredLevel}`, canQueue: false };
  }
  if (queueFull) {
    return { label: 'Queue full', canQueue: false };
  }
  for (const input of recipe.inputs) {
    const have = getItemCount(state, input.itemId);
    if (have < input.quantity) {
      const name = getItemDef(input.itemId)?.name ?? input.itemId;
      return {
        label: `Need ${input.quantity - have} ${name}`,
        canQueue: false,
      };
    }
  }
  if (state.player.moneyCents < recipe.operatingCostCents) {
    return {
      label: `Need ${formatMoney(recipe.operatingCostCents - state.player.moneyCents)} more`,
      canQueue: false,
    };
  }
  return { label: `Queue batch · ${formatMoney(recipe.operatingCostCents)}`, canQueue: true };
}

function healthStatus(value: number): string {
  if (value >= 80) return 'Thriving';
  if (value >= 55) return 'Healthy';
  if (value >= 30) return 'Weakened';
  return 'Poorly';
}

function happinessStatus(value: number): string {
  if (value >= 80) return 'Cheerful';
  if (value >= 55) return 'Content';
  if (value >= 30) return 'Restless';
  return 'Unhappy';
}

export function SelectionPanel({
  controller,
  snapshot,
  building,
  onClose,
  onOpenInventory,
}: SelectionPanelProps) {
  const now = useNow(250);
  const { game } = snapshot;
  const def = getBuildingDef(building.type);
  if (!def) return null;

  const isField = building.type === 'field';
  const isCoop = building.type === 'coop';
  const progress = isField ? getCropProgress(building.crop, now) : null;
  const crop = building.crop ? getCropDef(building.crop.cropId) : null;
  const ready = Boolean(progress?.ready);
  const refundCents = Math.floor(def.costCents * def.refundRate);
  const storage = getStorageSummary(game);
  const storagePercent =
    storage.capacity > 0 ? Math.min(100, (storage.used / storage.capacity) * 100) : 0;

  const coopInfo = isCoop
    ? getCoopCycleInfo(building.chickenCoop ?? createCoopState(now), now)
    : null;
  const coopState = coopInfo?.coop ?? null;
  const coopLevel = coopState ? getCoopLevelDef(coopState.level) : null;
  const nextCoopLevel = coopState ? getNextCoopLevelDef(coopState.level) : null;
  const coopUpgradeCost = coopState ? getCoopUpgradeCostCents(coopState.level) : null;
  const warehouseFeed = isCoop ? getItemCount(game, 'chicken_feed') : 0;
  const feedSpace =
    coopState && coopLevel ? Math.max(0, coopLevel.feedCapacity - coopState.feedStock) : 0;
  const feedToMove = Math.min(feedSpace, warehouseFeed);
  const coopFull = Boolean(
    coopState && coopLevel && coopState.chickens >= coopLevel.capacity,
  );
  const pendingEggs = coopState?.pendingEggs ?? 0;
  const collectable = Math.min(pendingEggs, storage.available);
  const feedBundleQuantity = CHICKEN_CONFIG.feedBundleQuantity;
  const feedBundleCost = getFeedBundleCostCents();
  const missingHenMoney = Math.max(
    0,
    CHICKEN_CONFIG.purchaseCostCents - game.player.moneyCents,
  );
  const missingUpgradeMoney =
    coopUpgradeCost !== null
      ? Math.max(0, coopUpgradeCost - game.player.moneyCents)
      : 0;
  const missingFeedMoney = Math.max(0, feedBundleCost - game.player.moneyCents);
  const feedStorageShort = Math.max(0, feedBundleQuantity - storage.available);
  const canBuyHen = Boolean(coopState && coopLevel && !coopFull && missingHenMoney === 0);
  const canUpgradeCoop = Boolean(
    coopState && nextCoopLevel && missingUpgradeMoney === 0,
  );
  const canFillTrough = Boolean(
    coopState && coopState.chickens > 0 && feedSpace > 0 && warehouseFeed > 0,
  );
  const canBuyFeed = missingFeedMoney === 0 && feedStorageShort === 0;
  const canCollectEggs = pendingEggs > 0 && collectable > 0;
  const coopBusy = Boolean(
    coopState &&
      (coopState.chickens > 0 ||
        coopState.feedStock > 0 ||
        coopState.pendingEggs > 0),
  );

  const isFactory = building.type === 'feed_mill';
  const factory = isFactory
    ? building.factory ?? createFactoryState('feed_mill', now)
    : null;
  const factoryRecipes = isFactory ? getRecipesForBuilding('feed_mill') : [];
  const factoryQueue = factory?.queue ?? [];
  const factoryPaused = factory?.paused ?? false;
  const factoryAuto = factory?.autoProduce ?? false;
  const factoryQueueFull = factoryQueue.length >= FACTORY_CONFIG.queueCapacity;
  const factoryHeadView =
    factory && factoryQueue.length > 0
      ? getFactoryJobView(factoryQueue[0], factory, now)
      : null;
  const selectedFactoryRecipe = factory?.selectedRecipeId
    ? getRecipeDef(factory.selectedRecipeId)
    : null;
  const factoryStatusLabel = !factory
    ? ''
    : factoryPaused
      ? 'Production paused'
      : factoryHeadView?.status === 'completed'
        ? 'Waiting for warehouse space'
        : factoryHeadView?.status === 'running'
          ? 'Milling in progress'
          : factoryAuto
            ? 'Auto-production waiting for inputs'
            : 'Factory idle';
  const factoryBusy = Boolean(factory && factory.queue.length > 0);

  const fillLabel = !coopState || coopState.chickens <= 0
    ? 'No hens yet'
    : feedSpace <= 0
      ? 'Trough full'
      : warehouseFeed <= 0
        ? 'No feed in warehouse'
        : `Fill trough · ${feedToMove} feed`;
  const buyFeedLabel =
    missingFeedMoney > 0
      ? `Need ${formatMoney(missingFeedMoney)} more`
      : feedStorageShort > 0
        ? `Need ${feedStorageShort} storage`
        : `Buy ${feedBundleQuantity} feed · ${formatMoney(feedBundleCost)}`;
  const buyHenLabel = !coopState || !coopLevel
    ? 'Unavailable'
    : coopFull
      ? `Coop full (${coopState.chickens}/${coopLevel.capacity})`
      : missingHenMoney > 0
        ? `Need ${formatMoney(missingHenMoney)} more`
        : `Buy Hen · ${formatMoney(CHICKEN_CONFIG.purchaseCostCents)}`;
  const upgradeLabel =
    !coopState
      ? 'Unavailable'
      : !nextCoopLevel || coopUpgradeCost === null
        ? 'Fully upgraded'
        : missingUpgradeMoney > 0
          ? `Need ${formatMoney(missingUpgradeMoney)} more`
          : `Upgrade · ${formatMoney(coopUpgradeCost ?? 0)}`;

  return (
    <SidePanel
      eyebrow={def.statusLabel}
      title={def.name}
      icon={buildingIcon(building.type)}
      onClose={onClose}
      tone={ready || pendingEggs > 0 ? 'harvest' : 'default'}
    >
      {isField && (
        <>
          {!building.crop && (
            <>
              <p className="panel-lead">
                A fresh 2 × 2 plot of tilled soil. Choose what to grow — each crop
                takes real time and pays out when harvested.
              </p>

              <div className="crop-options">
                {CROP_IDS.map((cropId) => {
                  const option = getCropDef(cropId);
                  if (!option) return null;
                  const locked = game.player.level < option.requiredLevel;
                  const missing = Math.max(0, option.seedCostCents - game.player.moneyCents);
                  const disabled = locked || missing > 0;
                  const growTime = formatRemaining(getCropDurationMs(option));
                  const gross = getCropGrossRevenueCents(option);
                  const profit = getCropProfitCents(option);
                  return (
                    <article
                      key={cropId}
                      className={`crop-option ${disabled ? 'is-disabled' : ''}`}
                      style={{
                        backgroundImage: `radial-gradient(circle at 95% 0%, ${option.accent}2e, transparent 46%)`,
                      }}
                    >
                      <div className="crop-option-head">
                        <span
                          className="crop-icon-lg"
                          style={{ background: option.accentSoft, color: '#5f4317' }}
                        >
                          <Icon name={cropId === 'corn' ? 'corn' : 'wheat'} size={32} />
                        </span>
                        <div className="crop-option-title">
                          <h3>{option.name}</h3>
                          <p>{option.description}</p>
                        </div>
                      </div>

                      <div className="crop-facts">
                        <span className="crop-fact">
                          <Icon name="clock" size={14} />
                          {growTime}
                        </span>
                        <span className="crop-fact">
                          <Icon name="harvest" size={14} />
                          {option.yieldQuantity} × {formatMoney(option.sellPriceCents)}
                        </span>
                        <span className="crop-fact crop-fact-profit">
                          <Icon name="coin" size={14} />
                          +{formatMoney(profit)} profit
                        </span>
                      </div>

                      <div className="crop-option-footer">
                        <div>
                          <span className="cost-label">Seed cost</span>
                          <strong className="cost-value">{formatMoney(option.seedCostCents)}</strong>
                          <span className="cost-sub">Harvest value {formatMoney(gross)}</span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={disabled}
                          onClick={() => controller.plantSelected(cropId)}
                        >
                          {locked
                            ? `Unlocks at level ${option.requiredLevel}`
                            : missing > 0
                              ? `Need ${formatMoney(missing)} more`
                              : `Plant ${option.name}`}
                        </button>
                      </div>
                      {locked && (
                        <p className="lock-note">
                          <Icon name="lock" size={14} />
                          Reach level {option.requiredLevel} to plant {option.name}.
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>

              <div className="panel-note">
                <Icon name="info" size={16} />
                <p>
                  Crops keep growing while the browser is closed. Come back when the
                  harvest badge appears above the field.
                </p>
              </div>
            </>
          )}

          {building.crop && progress && crop && !ready && (
            <>
              <div
                className="crop-status-card"
                style={{
                  backgroundImage: `radial-gradient(circle at 90% 0%, ${crop.accent}30, transparent 45%)`,
                }}
              >
                <div className="crop-status-head">
                  <span
                    className="crop-icon-lg"
                    style={{ background: crop.accentSoft, color: '#5f4317' }}
                  >
                    <Icon name={crop.id === 'corn' ? 'corn' : 'wheat'} size={34} />
                  </span>
                  <div className="crop-status-title">
                    <p className="eyebrow">{STAGE_LABELS[progress.stage]}</p>
                    <h3>{crop.name} is growing</h3>
                  </div>
                  <span className="time-chip">
                    <Icon name="clock" size={14} />
                    {formatRemaining(progress.remainingMs)}
                  </span>
                </div>

                <div
                  className="grow-bar"
                  role="progressbar"
                  aria-label={`${crop.name} growth`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress.progress * 100)}
                >
                  <span style={{ width: `${Math.round(progress.progress * 100)}%` }} />
                </div>
                <div className="grow-meta">
                  <span>{Math.round(progress.progress * 100)}% grown</span>
                  <span>
                    Ready around{' '}
                    {new Date(progress.readyAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              </div>

              <div className="field-expectation">
                <span className="expectation-icon">
                  <Icon name="harvest" size={20} />
                </span>
                <div>
                  <span className="eyebrow">Expected harvest</span>
                  <strong>
                    {crop.yieldQuantity} {crop.name} · {formatMoney(getCropGrossRevenueCents(crop))}
                  </strong>
                  <p>
                    Growth continues while you are away and while this panel is closed.
                  </p>
                </div>
              </div>
            </>
          )}

          {building.crop && progress && crop && ready && (
            <>
              <div className="harvest-banner">
                <span className="harvest-burst" aria-hidden="true" />
                <div className="harvest-head">
                  <span
                    className="crop-icon-lg harvest-icon"
                    style={{ background: crop.accentSoft, color: '#5f4317' }}
                  >
                    <Icon name={crop.id === 'corn' ? 'corn' : 'wheat'} size={36} />
                  </span>
                  <div>
                    <p className="eyebrow">Harvest day</p>
                    <h3>{crop.name} is ready!</h3>
                  </div>
                </div>
                <p className="harvest-copy">
                  Gather {crop.yieldQuantity} {crop.name} worth{' '}
                  {formatMoney(getCropGrossRevenueCents(crop))} at the base market
                  price. Make sure the warehouse has room.
                </p>
                <button
                  type="button"
                  className="btn btn-harvest btn-wide"
                  onClick={() => controller.harvestSelected()}
                >
                  <Icon name="harvest" size={20} />
                  Harvest {crop.yieldQuantity} {crop.name}
                </button>
                <p className="harvest-footnote">
                  {storage.available} storage space available · {storage.used} /{' '}
                  {storage.capacity} used
                </p>
              </div>
            </>
          )}
        </>
      )}

      {!isField && (
        <>
          <p className="panel-lead">{def.description}</p>

          {building.type === 'warehouse' && (
            <>
              <div className="storage-card">
                <div className="storage-card-head">
                  <div className="storage-title">
                    <span className="storage-icon">
                      <Icon name="warehouse" size={22} />
                    </span>
                    <div>
                      <p className="eyebrow">Warehouse space</p>
                      <strong>
                        {storage.used} <span>/ {storage.capacity}</span>
                      </strong>
                    </div>
                  </div>
                  <span className="status-pill">
                    {storage.capacity > 0 ? `${Math.round(storagePercent)}% full` : 'Empty'}
                  </span>
                </div>
                <div className="storage-bar" role="presentation">
                  <span style={{ width: `${storagePercent}%` }} />
                </div>
                <p className="storage-hint">
                  Open the warehouse to sell crops, check stock and review recent
                  transactions.
                </p>
              </div>
              <button type="button" className="btn btn-primary btn-wide" onClick={onOpenInventory}>
                <Icon name="crate" size={18} />
                Open warehouse
              </button>
            </>
          )}

          {building.type === 'farmhouse' && (
            <div className="home-card">
              <span className="home-icon">
                <Icon name="home" size={26} />
              </span>
              <div>
                <h3>Home sweet homestead</h3>
                <p>
                  A warm kettle, a creaky porch and a view over your fields. Every
                  farm empire starts with a kitchen table and a big idea.
                </p>
              </div>
            </div>
          )}

          {building.type === 'barn' && (
            <div className="home-card barn-card">
              <span className="home-icon">
                <Icon name="barn" size={26} />
              </span>
              <div>
                <h3>The old barn</h3>
                <p>
                  Sturdy beams and plenty of hay. This quiet barn will welcome
                  livestock and larger harvests in the chapters ahead.
                </p>
              </div>
            </div>
          )}

          {building.type === 'coop' && coopState && coopLevel && coopInfo && (
            <>
              <div className="coop-status-card">
                <div className="coop-status-head">
                  <span className="coop-status-icon">
                    <Icon name="barn" size={24} />
                  </span>
                  <div className="coop-status-title">
                    <p className="eyebrow">Flock & housing</p>
                    <h3>
                      {coopState.chickens} of {coopLevel.capacity} hens housed
                    </h3>
                  </div>
                  <span className="status-pill">Level {coopState.level}</span>
                </div>

                <div className="coop-counts">
                  <div className="coop-count">
                    <span className="coop-count-icon">
                      <Icon name="egg" size={20} />
                    </span>
                    <div>
                      <span className="eyebrow">Eggs waiting</span>
                      <strong>{pendingEggs}</strong>
                    </div>
                  </div>
                  <div className="coop-count">
                    <span className="coop-count-icon coop-feed-icon">
                      <Icon name="feed" size={20} />
                    </span>
                    <div>
                      <span className="eyebrow">Trough</span>
                      <strong>
                        {coopState.feedStock} / {coopLevel.feedCapacity}
                      </strong>
                    </div>
                  </div>
                  <div className="coop-count">
                    <span className="coop-count-icon coop-hen-icon">
                      <Icon name="barn" size={20} />
                    </span>
                    <div>
                      <span className="eyebrow">Hens</span>
                      <strong>
                        {coopState.chickens} / {coopLevel.capacity}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="care-grid">
                  <div className="care-card">
                    <div className="care-head">
                      <span className="care-icon care-icon-health">
                        <Icon name="heart" size={18} />
                      </span>
                      <div>
                        <span className="eyebrow">Health</span>
                        <strong>{Math.round(coopState.health)}%</strong>
                      </div>
                      <span className="care-status">{healthStatus(coopState.health)}</span>
                    </div>
                    <div
                      className="care-bar"
                      role="progressbar"
                      aria-label="Flock health"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(coopState.health)}
                    >
                      <span style={{ width: `${Math.round(coopState.health)}%` }} />
                    </div>
                  </div>
                  <div className="care-card">
                    <div className="care-head">
                      <span className="care-icon care-icon-mood">
                        <Icon name="sparkle" size={18} />
                      </span>
                      <div>
                        <span className="eyebrow">Happiness</span>
                        <strong>{Math.round(coopState.happiness)}%</strong>
                      </div>
                      <span className="care-status">
                        {happinessStatus(coopState.happiness)}
                      </span>
                    </div>
                    <div
                      className="care-bar care-bar-mood"
                      role="progressbar"
                      aria-label="Flock happiness"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(coopState.happiness)}
                    >
                      <span style={{ width: `${Math.round(coopState.happiness)}%` }} />
                    </div>
                  </div>
                </div>

                <p className="storage-hint">
                  Fed cycles restore health and happiness. An empty trough lets both
                  fall as cycles pass, even while the game is closed.
                </p>
              </div>

              <div
                className={`harvest-banner coop-egg-banner ${
                  pendingEggs > 0 ? 'is-ready' : 'is-waiting'
                }`}
              >
                <span className="harvest-burst" aria-hidden="true" />
                <div className="harvest-head">
                  <span className="crop-icon-lg harvest-icon coop-egg-icon">
                    <Icon name="egg" size={36} />
                  </span>
                  <div>
                    <p className="eyebrow">
                      {pendingEggs > 0
                        ? 'Eggs ready'
                        : coopState.chickens > 0
                          ? 'Laying cycle'
                          : 'The coop is waiting'}
                    </p>
                    <h3>
                      {pendingEggs > 0
                        ? `${pendingEggs} egg${pendingEggs === 1 ? '' : 's'} ready to collect`
                        : coopState.chickens > 0
                          ? `Next eggs in ${formatRemaining(coopInfo.remainingMs)}`
                          : 'No hens yet'}
                    </h3>
                  </div>
                </div>
                <p className="harvest-copy">
                  {coopState.chickens <= 0
                    ? 'Buy a hen, add feed to the trough and this coop will start laying eggs every cycle.'
                    : `Each fed hen lays an egg every ${CHICKEN_CONFIG.cycleSeconds} seconds. ${
                        pendingEggs > 0
                          ? 'Collect them into the warehouse before selling at the market.'
                          : `${Math.round(coopInfo.progress * 100)}% of the next cycle has passed.`
                      }`}
                </p>
                <div
                  className="grow-bar"
                  role="progressbar"
                  aria-label="Egg laying cycle"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(coopInfo.progress * 100)}
                >
                  <span style={{ width: `${Math.round(coopInfo.progress * 100)}%` }} />
                </div>
                <div className="grow-meta">
                  <span>
                    {pendingEggs > 0
                      ? `${pendingEggs} waiting in the coop`
                      : `${Math.round(coopInfo.progress * 100)}% of cycle`}
                  </span>
                  <span>
                    {pendingEggs > 0
                      ? 'Collecting is available'
                      : coopState.chickens > 0
                        ? `Cycle ${CHICKEN_CONFIG.cycleSeconds}s`
                        : 'No active cycle'}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-harvest btn-wide"
                  disabled={!canCollectEggs}
                  onClick={() => controller.collectSelectedEggs()}
                >
                  <Icon name="egg" size={20} />
                  {pendingEggs <= 0
                    ? 'No eggs yet'
                    : collectable <= 0
                      ? 'Warehouse full'
                      : `Collect ${collectable} egg${collectable === 1 ? '' : 's'}`}
                </button>
                <p className="harvest-footnote">
                  {pendingEggs > 0 && collectable < pendingEggs
                    ? `${pendingEggs - collectable} egg${
                        pendingEggs - collectable === 1 ? '' : 's'
                      } will stay in the coop for lack of warehouse space.`
                    : `${storage.available} storage space available · ${storage.used} / ${storage.capacity} used`}
                </p>
              </div>

              <div className="coop-actions">
                <div className="coop-action-row">
                  <div className="coop-action-copy">
                    <strong>Buy a hen</strong>
                    <p>
                      Houses {coopState.chickens}/{coopLevel.capacity} ·{' '}
                      {formatMoney(CHICKEN_CONFIG.purchaseCostCents)} each. Fed hens
                      lay eggs every {CHICKEN_CONFIG.cycleSeconds}s cycle.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-small"
                    disabled={!canBuyHen}
                    onClick={() => controller.buySelectedChicken()}
                  >
                    <Icon name="barn" size={16} />
                    {buyHenLabel}
                  </button>
                </div>

                <div className="coop-action-row">
                  <div className="coop-action-copy">
                    <strong>Upgrade coop</strong>
                    <p>
                      {nextCoopLevel
                        ? `Level ${coopState.level} → ${nextCoopLevel.level}: houses ${nextCoopLevel.capacity} hens, trough holds ${nextCoopLevel.feedCapacity}.`
                        : 'This coop is at its maximum housing and trough capacity.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    disabled={!canUpgradeCoop}
                    onClick={() => controller.upgradeSelectedCoop()}
                  >
                    <Icon name="build" size={16} />
                    {upgradeLabel}
                  </button>
                </div>

                <div className="coop-action-row coop-feed-row">
                  <div className="coop-action-copy">
                    <strong>Feed trough</strong>
                    <p>
                      Trough {coopState.feedStock}/{coopLevel.feedCapacity} · Warehouse
                      feed {warehouseFeed} ·{' '}
                      <button
                        type="button"
                        className="inline-link"
                        onClick={onOpenInventory}
                      >
                        open warehouse
                      </button>
                    </p>
                  </div>
                  <div className="coop-feed-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-small"
                      disabled={!canFillTrough}
                      onClick={() => controller.fillSelectedCoopFeed()}
                    >
                      <Icon name="feed" size={16} />
                      {fillLabel}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      disabled={!canBuyFeed}
                      onClick={() => controller.buyChickenFeed()}
                    >
                      {buyFeedLabel}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}

          {building.type === 'feed_mill' && factory && (
            <>
              <div className="coop-status-card factory-status-card">
                <div className="coop-status-head">
                  <span className="coop-status-icon factory-status-icon">
                    <Icon name="factory" size={24} />
                  </span>
                  <div className="coop-status-title">
                    <p className="eyebrow">Production floor</p>
                    <h3>{factoryStatusLabel}</h3>
                  </div>
                  <span className="status-pill">
                    {factoryQueue.length} / {FACTORY_CONFIG.queueCapacity} queue
                  </span>
                </div>
                <p className="storage-hint">
                  Inputs and operating cost are consumed when a batch is queued.
                  Finished goods move to the warehouse when there is room.
                  Auto-production repeats the selected recipe after each completed
                  batch while inputs and money last.
                </p>
              </div>

              <section className="inventory-section" aria-label="Factory recipes">
                <div className="section-heading">
                  <h3>Recipes</h3>
                  <span>{factoryRecipes.length} available</span>
                </div>
                {factoryRecipes.length === 0 ? (
                  <p className="empty-ledger">
                    No recipes are configured for this factory yet.
                  </p>
                ) : (
                  <div className="build-list">
                    {factoryRecipes.map((recipe) => {
                      const queueState = recipeQueueLabel(recipe, game, factoryQueueFull);
                      return (
                        <article
                          key={recipe.id}
                          className="build-card factory-recipe-card"
                          style={{
                            backgroundImage:
                              'radial-gradient(circle at 92% 8%, rgba(214, 151, 92, 0.22), transparent 42%), linear-gradient(145deg, rgba(255, 248, 230, 0.09), rgba(255, 248, 230, 0.03))',
                          }}
                        >
                          <div className="build-card-top">
                            <span
                              className="build-icon"
                              style={{
                                color: '#f2c27f',
                                background: 'rgba(197, 130, 78, 0.16)',
                              }}
                            >
                              <Icon name="factory" size={26} />
                            </span>
                            <div className="build-card-title">
                              <h3>{recipe.name}</h3>
                              <p>{recipe.description}</p>
                            </div>
                          </div>

                          <div className="recipe-io">
                            <div className="recipe-io-row">
                              <span className="recipe-io-label">Inputs</span>
                              <div className="recipe-items">
                                {recipe.inputs.map((input) => {
                                  const have = getItemCount(game, input.itemId);
                                  const name =
                                    getItemDef(input.itemId)?.name ?? input.itemId;
                                  return (
                                    <span
                                      key={input.itemId}
                                      className={`recipe-item ${
                                        have < input.quantity ? 'is-missing' : ''
                                      }`}
                                    >
                                      <Icon name={itemIconName(input.itemId)} size={15} />
                                      {input.quantity} × {name}
                                      <em>({have} in warehouse)</em>
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                            <div className="recipe-io-row">
                              <span className="recipe-io-label">Outputs</span>
                              <div className="recipe-items">
                                {recipe.outputs.map((output) => {
                                  const name =
                                    getItemDef(output.itemId)?.name ?? output.itemId;
                                  return (
                                    <span key={output.itemId} className="recipe-item is-output">
                                      <Icon name={itemIconName(output.itemId)} size={15} />
                                      {output.quantity} × {name}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          </div>

                          <div className="chip-row">
                            <span className="info-chip">
                              <Icon name="clock" size={14} />
                              {formatRemaining(getRecipeDurationMs(recipe))}
                            </span>
                            <span className="info-chip">
                              <Icon name="lock" size={14} />
                              Level {recipe.requiredLevel}
                            </span>
                          </div>

                          <div className="build-card-footer">
                            <div>
                              <span className="cost-label">Operating cost</span>
                              <strong className="cost-value">
                                {formatMoney(recipe.operatingCostCents)}
                              </strong>
                              <span className="cost-sub">
                                Inputs consumed when queued
                              </span>
                            </div>
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={!queueState.canQueue}
                              onClick={() => controller.queueFactoryRecipe(recipe.id)}
                            >
                              {queueState.label}
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="inventory-section" aria-label="Production queue">
                <div className="section-heading">
                  <h3>Production queue</h3>
                  <span>
                    {factoryQueue.length} / {FACTORY_CONFIG.queueCapacity} batches
                  </span>
                </div>
                {factoryQueue.length === 0 ? (
                  <p className="empty-ledger">
                    The mill is idle. Queue a batch above, then let the queue run.
                  </p>
                ) : (
                  <ul className="factory-queue-list">
                    {factoryQueue.map((job, index) => {
                      const view = getFactoryJobView(job, factory!, now);
                      if (!view) return null;
                      const statusText =
                        view.status === 'completed'
                          ? 'Ready — waiting for warehouse space'
                          : view.status === 'running'
                            ? factoryPaused
                              ? 'Paused'
                              : `Milling · ${formatRemaining(view.remainingMs)} left`
                            : 'Queued';
                      return (
                        <li
                          key={job.id}
                          className={`factory-job factory-job-${view.status}`}
                        >
                          <div className="factory-job-head">
                            <span className="factory-job-index">{index + 1}</span>
                            <div className="factory-job-copy">
                              <strong>{view.recipe.name}</strong>
                              <span>{statusText}</span>
                            </div>
                            <span className="job-status-pill">
                              {view.status === 'completed'
                                ? 'Ready'
                                : view.status === 'running'
                                  ? factoryPaused
                                    ? 'Paused'
                                    : 'Running'
                                  : 'Queued'}
                            </span>
                          </div>
                          <div
                            className="grow-bar factory-job-bar"
                            role="progressbar"
                            aria-label={`${view.recipe.name} progress`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={Math.round(view.progress * 100)}
                          >
                            <span style={{ width: `${Math.round(view.progress * 100)}%` }} />
                          </div>
                          {view.status === 'completed' && (
                            <p className="job-note">
                              Outputs are finished. Free warehouse space so this batch
                              can move and the queue can continue.
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <div className="coop-actions">
                <div className="coop-action-row">
                  <div className="coop-action-copy">
                    <strong>Pause / resume</strong>
                    <p>
                      Pausing freezes the active batch and keeps its progress. Queued
                      batches wait until production resumes.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => controller.toggleSelectedFactoryPause()}
                  >
                    <Icon name="clock" size={16} />
                    {factoryPaused ? 'Resume' : 'Pause'}
                  </button>
                </div>
                <div className="coop-action-row">
                  <div className="coop-action-copy">
                    <strong>Auto-production</strong>
                    <p>
                      {selectedFactoryRecipe
                        ? `Keep repeating ${selectedFactoryRecipe.name} whenever the queue empties, while inputs and money last.`
                        : 'Queue a recipe once to choose what auto-production repeats.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={factoryAuto}
                    aria-label="Auto-production"
                    className={`switch ${factoryAuto ? 'is-on' : ''}`}
                    onClick={() => controller.setSelectedFactoryAutoProduce(!factoryAuto)}
                  >
                    <span />
                  </button>
                </div>
              </div>
            </>
          )}

          {building.type === 'construction' && (
            <div className="home-card site-card">
              <span className="home-icon">
                <Icon name="build" size={26} />
              </span>
              <div>
                <h3>Room for what comes next</h3>
                <p>
                  Timber, stone and a freshly cleared pad. This reserved plot is
                  waiting for a future factory or farm workshop.
                </p>
              </div>
            </div>
          )}

          {def.fixed && (
            <p className="fixed-note">
              <Icon name="lock" size={14} />
              Part of the original homestead — this building stays put.
            </p>
          )}
        </>
      )}

      {(def.movable || def.removable) && (
        <>
          <div className="selection-actions">
            {def.movable && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => controller.beginMoveSelected()}
              >
                <Icon name="move" size={17} />
                Move
              </button>
            )}
            {def.removable && (
              <button
                type="button"
                className="btn btn-ghost btn-quiet-danger"
                disabled={(isCoop && coopBusy) || (isFactory && factoryBusy)}
                onClick={() => controller.demolishSelected()}
              >
                <Icon name="trash" size={17} />
                Demolish
              </button>
            )}
          </div>
          {def.removable && (
            <p className="action-note">
              Demolishing refunds {formatMoney(refundCents)} (50% of the build cost).
              {building.crop ? ' The growing crop would be lost.' : ''}
              {isCoop && coopBusy
                ? ' A coop with hens, feed or eggs cannot be demolished.'
                : ''}
              {isFactory && factoryBusy
                ? ' A factory with active or queued batches cannot be demolished.'
                : ''}
            </p>
          )}
        </>
      )}
    </SidePanel>
  );
}
