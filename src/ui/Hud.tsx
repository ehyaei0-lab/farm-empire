import { getBuildingDef } from '../game/config/buildings';
import { STARTER_GOALS } from '../game/config/goals';
import { getLevelInfo } from '../game/config/progression';
import { formatMoney } from '../game/systems/economy';
import { getGoalProgress, getNextGoal } from '../game/systems/goals';
import { getStorageCapacity, getTotalStored } from '../game/systems/inventory';
import type { FarmStoreSnapshot, StatMetric } from '../game/core/types';
import type { GameController } from '../game/state/GameController';
import { t } from '../i18n';
import { Icon } from './Icon';
import { formatLastSaved, useNow } from './hooks';

export type PanelId = 'build' | 'inventory' | 'goals' | 'settings';

interface HudProps {
  controller: GameController;
  snapshot: FarmStoreSnapshot;
  activePanel: PanelId | null;
  onTogglePanel: (panel: PanelId) => void;
}

function formatGoalMetric(metric: StatMetric, value: number): string {
  return metric === 'salesCents' ? formatMoney(value) : String(value);
}

export function Hud({ controller, snapshot, activePanel, onTogglePanel }: HudProps) {
  const now = useNow(1000);
  const { game, mode } = snapshot;
  const levelInfo = getLevelInfo(game.player.xp);
  const used = getTotalStored(game);
  const capacity = getStorageCapacity(game);
  const nextGoal = getNextGoal(game);
  const completedGoals = game.completedGoalIds.length;

  const saveLabel =
    snapshot.saveStatus === 'saved'
      ? t('hud.saved', 'Saved')
      : snapshot.saveStatus === 'saving'
        ? t('hud.saving', 'Saving…')
        : snapshot.saveStatus === 'error'
          ? t('hud.saveFailed', 'Save failed')
          : t('hud.autoSave', 'Auto-save');
  const saveTitle = `${saveLabel} · ${formatLastSaved(snapshot.lastSavedAt, now)}`;
  const saveIcon =
    snapshot.saveStatus === 'saving'
      ? 'clock'
      : snapshot.saveStatus === 'error'
        ? 'info'
        : 'save';

  const placing = mode.kind === 'placing';
  const placingDef = placing ? getBuildingDef(mode.buildingType) : null;
  const placingIsMove = placing ? Boolean(mode.movingId) : false;

  const nextGoalProgress = nextGoal ? getGoalProgress(game, nextGoal.goal) : null;

  return (
    <div className="hud-layer">
      <header className="hud-top">
        <div className="brand-card">
          <span className="brand-mark">
            <Icon name="sprout" size={27} />
          </span>
          <div className="brand-copy">
            <div className="brand-title-line">
              <h1>Farm Empire</h1>
              <span className="brand-tag">Golden Valley</span>
            </div>
            <div className="level-line">
              <span className="level-pill">Level {levelInfo.level}</span>
              <div
                className="xp-track"
                role="progressbar"
                aria-label="Experience"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(levelInfo.progress * 100)}
              >
                <span style={{ width: `${Math.round(levelInfo.progress * 100)}%` }} />
              </div>
              <span className="xp-text">
                {levelInfo.nextLevelXp === null
                  ? 'Max level'
                  : `${levelInfo.xp} / ${levelInfo.nextLevelXp} XP`}
              </span>
            </div>
          </div>
        </div>

        <div className="hud-right">
          <div className="money-chip" title="Cash on hand">
            <span className="money-icon">
              <Icon name="coin" size={19} />
            </span>
            <div className="chip-copy">
              <span className="eyebrow">{t('hud.cash', 'Cash')}</span>
              <strong>{formatMoney(game.player.moneyCents)}</strong>
            </div>
          </div>

          <button
            type="button"
            className="storage-chip hide-sm"
            onClick={() => onTogglePanel('inventory')}
            aria-label={`Open warehouse, ${used} of ${capacity} storage used`}
            title="Open warehouse"
          >
            <span className="storage-chip-icon">
              <Icon name="warehouse" size={19} />
            </span>
            <div className="chip-copy">
              <span className="eyebrow">{t('hud.storage', 'Storage')}</span>
              <strong>
                {used} / {capacity}
              </strong>
            </div>
          </button>

          <div className={`save-indicator save-${snapshot.saveStatus}`} title={saveTitle}>
            <Icon name={saveIcon} size={17} />
            <span className="save-label">{saveLabel}</span>
          </div>

          <button
            type="button"
            className={`icon-button top-gear ${activePanel === 'settings' ? 'is-active' : ''}`}
            onClick={() => onTogglePanel('settings')}
            aria-label="Open settings"
            title="Settings"
          >
            <Icon name="gear" size={20} />
          </button>
        </div>
      </header>

      {nextGoal && nextGoalProgress && (
        <button
          type="button"
          className="next-goal"
          onClick={() => onTogglePanel('goals')}
          aria-label={`Next goal: ${nextGoal.goal.title}. Open farm goals`}
        >
          <span className="next-goal-icon">
            <Icon name="target" size={20} />
          </span>
          <span className="next-goal-copy">
            <span className="eyebrow">{t('hud.nextGoal', 'Next goal')}</span>
            <strong>{nextGoal.goal.title}</strong>
            <span className="next-goal-bar" aria-hidden="true">
              <span style={{ width: `${Math.round(nextGoalProgress.progress * 100)}%` }} />
            </span>
          </span>
          <span className="next-goal-numbers">
            {formatGoalMetric(nextGoal.goal.metric, Math.min(nextGoalProgress.current, nextGoalProgress.target))}
            {' / '}
            {formatGoalMetric(nextGoal.goal.metric, nextGoalProgress.target)}
          </span>
          <Icon name="chevronRight" size={16} />
        </button>
      )}

      {!nextGoal && (
        <button
          type="button"
          className="next-goal next-goal-complete"
          onClick={() => onTogglePanel('goals')}
          aria-label="All starter goals complete. Open farm goals"
        >
          <span className="next-goal-icon">
            <Icon name="sparkle" size={20} />
          </span>
          <span className="next-goal-copy">
            <span className="eyebrow">Starter goals</span>
            <strong>All {STARTER_GOALS.length} complete — nicely done!</strong>
          </span>
          <span className="next-goal-numbers">{completedGoals}/{STARTER_GOALS.length}</span>
          <Icon name="chevronRight" size={16} />
        </button>
      )}

      {placing && (
        <div className="place-hint" role="status">
          <span className="place-hint-icon">
            <Icon name={placingIsMove ? 'move' : 'build'} size={19} />
          </span>
          <div className="place-hint-copy">
            <strong>
              {placingIsMove ? `Moving ${placingDef?.name ?? 'building'}` : `Placing ${placingDef?.name ?? 'building'}`}
            </strong>
            <span>
              {placingIsMove
                ? 'Click a green 2 × 2 spot to move it. Right-click or Esc to cancel.'
                : `Click a green 2 × 2 spot. Cost ${formatMoney(placingDef?.costCents ?? 0)}. Right-click or Esc to cancel.`}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-small place-cancel"
            onClick={() => controller.cancelMode()}
          >
            Cancel
          </button>
        </div>
      )}

      <nav className="dock" aria-label="Farm controls">
        <button
          type="button"
          className={`dock-btn dock-primary ${activePanel === 'build' ? 'is-active' : ''}`}
          onClick={() => onTogglePanel('build')}
          aria-pressed={activePanel === 'build'}
        >
          <span className="dock-icon">
            <Icon name="build" size={21} />
          </span>
          <span>{t('nav.build', 'Build')}</span>
        </button>
        <button
          type="button"
          className={`dock-btn ${activePanel === 'inventory' ? 'is-active' : ''}`}
          onClick={() => onTogglePanel('inventory')}
          aria-pressed={activePanel === 'inventory'}
        >
          <span className="dock-icon">
            <Icon name="crate" size={21} />
            {used > 0 && <span className="dock-badge">{used > 99 ? '99+' : used}</span>}
          </span>
          <span>{t('nav.warehouse', 'Warehouse')}</span>
        </button>
        <button
          type="button"
          className={`dock-btn ${activePanel === 'goals' ? 'is-active' : ''}`}
          onClick={() => onTogglePanel('goals')}
          aria-pressed={activePanel === 'goals'}
        >
          <span className="dock-icon">
            <Icon name="goals" size={21} />
            {completedGoals > 0 && completedGoals < STARTER_GOALS.length && (
              <span className="dock-badge dock-badge-gold">{completedGoals}</span>
            )}
          </span>
          <span>{t('nav.goals', 'Goals')}</span>
        </button>
        <button
          type="button"
          className={`dock-btn ${activePanel === 'settings' ? 'is-active' : ''}`}
          onClick={() => onTogglePanel('settings')}
          aria-pressed={activePanel === 'settings'}
        >
          <span className="dock-icon">
            <Icon name="gear" size={21} />
          </span>
          <span>{t('nav.settings', 'Settings')}</span>
        </button>
      </nav>
    </div>
  );
}
