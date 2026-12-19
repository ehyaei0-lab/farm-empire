import { BUILD_MENU, getBuildingDef } from '../game/config/buildings';
import { getCoopLevelDef } from '../game/config/chickens';
import { getRecipesForBuilding } from '../game/config/recipes';
import { formatMoney } from '../game/systems/economy';
import type { FarmStoreSnapshot } from '../game/core/types';
import type { GameController } from '../game/state/GameController';
import { Icon } from './Icon';
import { SidePanel } from './SidePanel';

interface BuildPanelProps {
  controller: GameController;
  snapshot: FarmStoreSnapshot;
  onClose: () => void;
}

export function BuildPanel({ controller, snapshot, onClose }: BuildPanelProps) {
  const { game } = snapshot;

  return (
    <SidePanel
      eyebrow="Construction"
      title="Build & expand"
      icon="build"
      onClose={onClose}
    >
      <p className="panel-lead">
        Shape the homestead one plot at a time. Every new field needs open ground
        and a little elbow grease.
      </p>

      <div className="build-list">
        {BUILD_MENU.map((type) => {
          const def = getBuildingDef(type);
          if (!def) return null;
          const locked = game.player.level < def.requiresLevel;
          const missing = Math.max(0, def.costCents - game.player.moneyCents);
          const disabled = locked || missing > 0;
          const iconName =
            type === 'field'
              ? 'field'
              : type === 'coop'
                ? 'barn'
                : type === 'feed_mill'
                  ? 'factory'
                  : 'warehouse';
          const accent =
            type === 'field'
              ? '#ffd47a'
              : type === 'coop'
                ? '#ffbe8f'
                : type === 'feed_mill'
                  ? '#f2c27f'
                  : '#9adbd3';
          const accentBg =
            type === 'field'
              ? 'rgba(255, 196, 84, 0.14)'
              : type === 'coop'
                ? 'rgba(224, 128, 82, 0.16)'
                : type === 'feed_mill'
                  ? 'rgba(197, 130, 78, 0.16)'
                  : 'rgba(92, 178, 174, 0.16)';
          const accentGlow =
            type === 'field'
              ? 'rgba(255, 209, 102, 0.25)'
              : type === 'coop'
                ? 'rgba(239, 138, 91, 0.24)'
                : type === 'feed_mill'
                  ? 'rgba(214, 151, 92, 0.24)'
                  : 'rgba(112, 189, 185, 0.25)';
          const recipes = type === 'feed_mill' ? getRecipesForBuilding('feed_mill') : [];
          return (
            <article
              key={type}
              className={`build-card ${disabled ? 'is-locked' : ''}`}
              style={{
                backgroundImage: `radial-gradient(circle at 92% 8%, ${accentGlow}, transparent 42%), linear-gradient(145deg, rgba(255, 248, 230, 0.12), rgba(255, 248, 230, 0.04))`,
              }}
            >
              <div className="build-card-top">
                <span
                  className="build-icon"
                  style={{
                    color: accent,
                    background: accentBg,
                  }}
                >
                  <Icon name={iconName} size={27} />
                </span>
                <div className="build-card-title">
                  <h3>{def.name}</h3>
                  <p>{def.description}</p>
                </div>
              </div>

              <div className="chip-row">
                <span className="info-chip">
                  <Icon name="field" size={14} />
                  {def.footprint.w} × {def.footprint.h} tiles
                </span>
                {type === 'coop' && (
                  <span className="info-chip">
                    <Icon name="egg" size={14} />
                    Houses {getCoopLevelDef(1).capacity} hens
                  </span>
                )}
                {type === 'feed_mill' && (
                  <span className="info-chip">
                    <Icon name="factory" size={14} />
                    {recipes.length} recipe{recipes.length === 1 ? '' : 's'} available
                  </span>
                )}
                {def.storageCapacity > 0 && (
                  <span className="info-chip">
                    <Icon name="crate" size={14} />
                    +{def.storageCapacity} storage
                  </span>
                )}
              </div>

              <div className="build-card-footer">
                <div>
                  <span className="cost-label">Construction cost</span>
                  <strong className="cost-value">{formatMoney(def.costCents)}</strong>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={disabled}
                  onClick={() => {
                    if (controller.beginBuild(type)) onClose();
                  }}
                >
                  {locked
                    ? `Unlocks at level ${def.requiresLevel}`
                    : missing > 0
                      ? `Need ${formatMoney(missing)} more`
                      : `Build ${def.name}`}
                </button>
              </div>
              {locked && (
                <p className="lock-note">
                  <Icon name="lock" size={14} />
                  Reach level {def.requiresLevel} to add this building to your farm.
                </p>
              )}
              {!locked && missing > 0 && (
                <p className="lock-note">
                  <Icon name="info" size={14} />
                  Harvest and sell crops, then come back when you have enough.
                </p>
              )}
            </article>
          );
        })}
      </div>

      <div className="panel-note">
        <Icon name="info" size={16} />
        <p>
          Fields are planted with corn or wheat. Each warehouse adds 120 storage.
          Chicken coops house hens, which need feed from the warehouse and lay eggs
          on a timed cycle. Feed mills turn corn into chicken feed through production
          queues. You can move or remove buildings later from their panel.
        </p>
      </div>
    </SidePanel>
  );
}
