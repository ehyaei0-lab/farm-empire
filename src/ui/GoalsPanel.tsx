import { STARTER_GOALS } from '../game/config/goals';
import { getCropDef } from '../game/config/crops';
import { formatMoney } from '../game/systems/economy';
import { getGoalsProgress } from '../game/systems/goals';
import type { FarmStoreSnapshot, StatMetric } from '../game/core/types';
import type { GameController } from '../game/state/GameController';
import { Icon, type IconName } from './Icon';
import { SidePanel } from './SidePanel';

interface GoalsPanelProps {
  controller: GameController;
  snapshot: FarmStoreSnapshot;
  onClose: () => void;
}

function formatMetric(metric: StatMetric, value: number): string {
  return metric === 'salesCents' ? formatMoney(value) : String(value);
}

const goalIcons: Record<string, IconName> = {
  first_seeds: 'sprout',
  first_harvest: 'harvest',
  land_builder: 'build',
  market_day: 'coin',
};

export function GoalsPanel({ snapshot, onClose }: GoalsPanelProps) {
  const { game } = snapshot;
  const progress = getGoalsProgress(game);
  const completedCount = progress.filter((item) => item.completed).length;
  const crops = getCropDef('corn');
  const wheat = getCropDef('wheat');

  return (
    <SidePanel
      eyebrow="Farm goals"
      title="Growing ambitions"
      icon="goals"
      onClose={onClose}
    >
      <div className="goals-summary">
        <span className="goal-medal">
          <Icon name="target" size={25} />
        </span>
        <div>
          <p className="eyebrow">Starter goals</p>
          <strong>
            {completedCount} of {STARTER_GOALS.length} complete
          </strong>
        </div>
        <span className="goal-count">
          {Math.round((completedCount / STARTER_GOALS.length) * 100)}%
        </span>
      </div>

      <div className="goal-list">
        {progress.map(({ goal, current, target, progress: ratio, completed }) => {
          const icon = goalIcons[goal.id] ?? 'target';
          return (
            <article key={goal.id} className={`goal-card ${completed ? 'is-complete' : ''}`}>
              <div className="goal-card-head">
                <span className="goal-icon">
                  <Icon name={completed ? 'check' : icon} size={21} />
                </span>
                <div className="goal-title">
                  <h3>{goal.title}</h3>
                  <p>{goal.description}</p>
                </div>
                {completed && <span className="done-pill">Done</span>}
              </div>
              <div className="goal-progress-row">
                <div
                  className="goal-bar"
                  role="progressbar"
                  aria-label={goal.title}
                  aria-valuemin={0}
                  aria-valuemax={target}
                  aria-valuenow={Math.min(current, target)}
                >
                  <span style={{ width: `${Math.round(ratio * 100)}%` }} />
                </div>
                <span className="goal-numbers">
                  {formatMetric(goal.metric, Math.min(current, target))} / {formatMetric(goal.metric, target)}
                </span>
              </div>
              <div className="goal-rewards">
                <span className="reward-chip">
                  <Icon name="coin" size={14} />
                  {formatMoney(goal.rewardCents)}
                </span>
                <span className="reward-chip">
                  <Icon name="sparkle" size={14} />
                  {goal.rewardXp} XP
                </span>
                <span className="goal-auto">Auto-rewarded when reached</span>
              </div>
            </article>
          );
        })}
      </div>

      <section className="records-section" aria-label="Farm statistics">
        <div className="section-heading">
          <h3>Farm records</h3>
          <span>This save</span>
        </div>
        <div className="records-grid">
          <div className="record-card">
            <span className="record-icon record-icon-green">
              <Icon name="sprout" size={19} />
            </span>
            <strong>{game.stats.cropsPlanted}</strong>
            <span>Crops planted</span>
          </div>
          <div className="record-card">
            <span className="record-icon record-icon-gold">
              <Icon name="harvest" size={19} />
            </span>
            <strong>{game.stats.cropsHarvested}</strong>
            <span>Crops harvested</span>
          </div>
          <div className="record-card">
            <span className="record-icon record-icon-teal">
              <Icon name="crate" size={19} />
            </span>
            <strong>{game.stats.itemsSold}</strong>
            <span>Items sold</span>
          </div>
          <div className="record-card">
            <span className="record-icon record-icon-cream">
              <Icon name="coin" size={19} />
            </span>
            <strong>{formatMoney(game.stats.salesCents)}</strong>
            <span>Sales earned</span>
          </div>
        </div>
        <p className="records-note">
          {crops && wheat
            ? 'Corn is a slower, higher-yield crop. Wheat matures faster for steadier cash flow. Alternate fields to keep the warehouse moving.'
            : 'Keep planting and harvesting to grow your farm.'}
        </p>
      </section>
    </SidePanel>
  );
}
