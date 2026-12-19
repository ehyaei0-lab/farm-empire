import { getCropDef } from '../game/config/crops';
import { CHICKEN_CONFIG, getFeedBundleCostCents } from '../game/config/chickens';
import { ITEM_DEFS, ITEM_IDS } from '../game/config/items';
import { formatMoney } from '../game/systems/economy';
import {
  getAvailableCapacity,
  getItemCount,
  getStorageCapacity,
  getTotalStored,
} from '../game/systems/inventory';
import type { FarmStoreSnapshot, ItemId } from '../game/core/types';
import type { GameController } from '../game/state/GameController';
import { Icon } from './Icon';
import { SidePanel } from './SidePanel';

interface InventoryPanelProps {
  controller: GameController;
  snapshot: FarmStoreSnapshot;
  onClose: () => void;
}

function itemIcon(itemId: ItemId): 'corn' | 'wheat' | 'egg' | 'feed' {
  if (itemId === 'corn') return 'corn';
  if (itemId === 'wheat') return 'wheat';
  if (itemId === 'egg') return 'egg';
  return 'feed';
}

function itemVisual(itemId: ItemId): { accent: string; soft: string } {
  const crop = getCropDef(itemId);
  if (crop) return { accent: crop.accent, soft: crop.accentSoft };
  if (itemId === 'egg') return { accent: '#eeb05a', soft: '#fff0cf' };
  return { accent: '#c99562', soft: '#f3dfc3' };
}

export function InventoryPanel({ controller, snapshot, onClose }: InventoryPanelProps) {
  const { game } = snapshot;
  const used = getTotalStored(game);
  const capacity = getStorageCapacity(game);
  const percent = capacity > 0 ? Math.min(100, (used / capacity) * 100) : 0;
  const ledger = [...game.ledger].reverse().slice(0, 4);
  const full = used >= capacity && capacity > 0;
  const farmGoods = ITEM_IDS.filter((id) => id !== 'chicken_feed');
  const feedQuantity = getItemCount(game, 'chicken_feed');
  const feedBundleQuantity = CHICKEN_CONFIG.feedBundleQuantity;
  const feedBundleCost = getFeedBundleCostCents();
  const availableCapacity = getAvailableCapacity(game);
  const missingFeedMoney = Math.max(0, feedBundleCost - game.player.moneyCents);
  const feedSpaceShort = Math.max(0, feedBundleQuantity - availableCapacity);
  const canBuyFeed = missingFeedMoney === 0 && feedSpaceShort === 0;
  const feedSellPrice = ITEM_DEFS.chicken_feed.baseSellPriceCents;

  return (
    <SidePanel
      eyebrow="Warehouse"
      title="Storage & market"
      icon="crate"
      onClose={onClose}
    >
      <section className="storage-card" aria-label="Warehouse capacity">
        <div className="storage-card-head">
          <div className="storage-title">
            <span className="storage-icon">
              <Icon name="warehouse" size={22} />
            </span>
            <div>
              <p className="eyebrow">Warehouse space</p>
              <strong className={full ? 'text-danger' : ''}>
                {used} <span>/ {capacity}</span>
              </strong>
            </div>
          </div>
          <span className={`status-pill ${full ? 'is-warning' : ''}`}>
            {capacity === 0 ? 'No storage' : full ? 'Full' : 'Room to grow'}
          </span>
        </div>
        <div
          className={`storage-bar ${full ? 'is-full' : ''}`}
          role="progressbar"
          aria-label="Warehouse used"
          aria-valuemin={0}
          aria-valuemax={Math.max(1, capacity)}
          aria-valuenow={used}
        >
          <span style={{ width: `${percent}%` }} />
        </div>
        <p className="storage-hint">
          {capacity === 0
            ? 'Build a warehouse to store your harvests.'
            : full
              ? 'Sell some goods or build another warehouse before harvesting or collecting eggs.'
              : 'Harvested crops and collected eggs land here. Sell them for cash at the base market price.'}
        </p>
      </section>

      {game.player.moneyCents < 0 && (
        <p className="inline-warning">
          <Icon name="info" size={15} />
          Your balance is below zero. Sell goods to recover.
        </p>
      )}

      <section className="inventory-section" aria-label="Chicken feed supply">
        <div className="section-heading">
          <h3>Coop supplies</h3>
          <span>{feedQuantity} in stock</span>
        </div>
        <article className="item-row supply-row">
          <span
            className="item-icon"
            style={{ color: '#5f4317', background: '#f3dfc3', boxShadow: 'inset 0 0 0 1px #c9956255' }}
          >
            <Icon name="feed" size={26} />
          </span>
          <div className="item-info">
            <div className="item-name-line">
              <h4>{ITEM_DEFS.chicken_feed.name}</h4>
              <span className="item-quantity">{feedQuantity} in stock</span>
            </div>
            <p>
              {formatMoney(feedSellPrice)} sell price · buy {feedBundleQuantity} for{' '}
              {formatMoney(feedBundleCost)}
            </p>
          </div>
          <div className="item-actions">
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={!canBuyFeed}
              onClick={() => controller.buyChickenFeed()}
            >
              {missingFeedMoney > 0
                ? `Need ${formatMoney(missingFeedMoney)} more`
                : feedSpaceShort > 0
                  ? `Need ${feedSpaceShort} storage`
                  : `Buy ${feedBundleQuantity} · ${formatMoney(feedBundleCost)}`}
            </button>
          </div>
        </article>
        <p className="supply-note">
          Buy feed here, then add it to a coop trough from the coop panel. The
          warehouse holds both feed and eggs.
        </p>
      </section>

      <section className="inventory-section" aria-label="Products for sale">
        <div className="section-heading">
          <h3>Farm goods</h3>
          <span>{formatMoney(
            farmGoods.reduce(
              (total, id) => total + getItemCount(game, id) * ITEM_DEFS[id].baseSellPriceCents,
              0,
            ),
          )} value</span>
        </div>

        <div className="item-list">
          {farmGoods.map((itemId) => {
            const def = ITEM_DEFS[itemId];
            const { accent, soft } = itemVisual(itemId);
            const quantity = getItemCount(game, itemId);
            const totalValue = quantity * def.baseSellPriceCents;
            const isEmpty = quantity <= 0;
            return (
              <article key={itemId} className={`item-row ${isEmpty ? 'is-empty' : ''}`}>
                <span
                  className="item-icon"
                  style={{ color: '#5e3f18', background: soft, boxShadow: `inset 0 0 0 1px ${accent}55` }}
                >
                  <Icon name={itemIcon(itemId)} size={26} />
                </span>
                <div className="item-info">
                  <div className="item-name-line">
                    <h4>{def.name}</h4>
                    <span className="item-quantity">
                      {quantity} in stock
                    </span>
                  </div>
                  <p>
                    {formatMoney(def.baseSellPriceCents)} each
                    {!isEmpty ? ` · ${formatMoney(totalValue)} total` : ''}
                  </p>
                </div>
                <div className="item-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    disabled={isEmpty}
                    onClick={() => controller.sellItem(itemId, 1)}
                  >
                    Sell 1
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-small"
                    disabled={isEmpty}
                    onClick={() => controller.sellAll(itemId)}
                  >
                    Sell all
                  </button>
                </div>
              </article>
            );
          })}
        </div>
        {used === 0 && (
          <div className="empty-state">
            <span className="empty-icon">
              <Icon name="harvest" size={26} />
            </span>
            <div>
              <strong>Your warehouse is empty</strong>
              <p>Plant a field or collect eggs from a coop to bring your first goods home.</p>
            </div>
          </div>
        )}
      </section>

      <section className="ledger-section" aria-label="Recent transactions">
        <div className="section-heading">
          <h3>Recent activity</h3>
          <span>{ledger.length > 0 ? `Last ${ledger.length} entries` : 'Quiet for now'}</span>
        </div>
        {ledger.length === 0 ? (
          <p className="empty-ledger">
            Every seed purchase, feed or hen purchase, sale, upgrade and construction
            cost will appear here.
          </p>
        ) : (
          <ul className="ledger-list">
            {ledger.map((entry) => {
              const positive = entry.amountCents > 0;
              return (
                <li key={entry.id} className="ledger-row">
                  <span className={`ledger-dot ${positive ? 'is-positive' : 'is-negative'}`} />
                  <div className="ledger-info">
                    <strong>{entry.label}</strong>
                    <span>
                      {new Date(entry.at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <span className={`ledger-amount ${positive ? 'is-positive' : ''}`}>
                    {positive ? '+' : ''}
                    {formatMoney(entry.amountCents)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </SidePanel>
  );
}
