import { describe, expect, it } from 'vitest';
import { STARTER_GOALS } from '../config/goals';
import { completeGoals, getGoalsProgress, getNextGoal } from './goals';
import { makeTestState } from '../../test/helpers';

describe('starter goals and rewards', () => {
  it('awards a goal exactly once when its target is met', () => {
    const initial = makeTestState();
    const stateWithProgress = {
      ...initial,
      stats: { ...initial.stats, cropsPlanted: 2 },
    };
    const outcome = completeGoals(stateWithProgress, initial.createdAt);
    expect(outcome.completed.map((goal) => goal.id)).toEqual(['first_seeds']);
    const goal = STARTER_GOALS.find((entry) => entry.id === 'first_seeds')!;
    expect(outcome.state.completedGoalIds).toContain('first_seeds');
    expect(outcome.state.player.moneyCents).toBe(
      initial.player.moneyCents + goal.rewardCents,
    );
    expect(outcome.state.player.xp).toBe(initial.player.xp + goal.rewardXp);
    expect(outcome.state.ledger.at(-1)?.kind).toBe('goal_reward');
    expect(outcome.state.ledger.at(-1)?.refId).toBe('first_seeds');

    const repeated = completeGoals(outcome.state, initial.createdAt);
    expect(repeated.completed).toHaveLength(0);
    expect(repeated.state.player.moneyCents).toBe(outcome.state.player.moneyCents);
    expect(repeated.state.player.xp).toBe(outcome.state.player.xp);
  });

  it('completes all starter goals, rewards and levels without duplication', () => {
    const initial = makeTestState();
    const ready = {
      ...initial,
      stats: {
        cropsPlanted: 2,
        cropsHarvested: 2,
        buildingsBuilt: 1,
        salesCents: 10_000,
        itemsSold: 20,
        buildingsRemoved: 0,
      },
    };
    const outcome = completeGoals(ready, initial.createdAt);
    expect(outcome.completed).toHaveLength(STARTER_GOALS.length);
    expect(outcome.state.completedGoalIds).toHaveLength(STARTER_GOALS.length);
    const moneyReward = STARTER_GOALS.reduce((sum, goal) => sum + goal.rewardCents, 0);
    const xpReward = STARTER_GOALS.reduce((sum, goal) => sum + goal.rewardXp, 0);
    expect(outcome.state.player.moneyCents).toBe(
      initial.player.moneyCents + moneyReward,
    );
    expect(outcome.state.player.xp).toBe(initial.player.xp + xpReward);
    expect(outcome.state.player.level).toBe(2);
    expect(getNextGoal(outcome.state)).toBeNull();
    expect(getGoalsProgress(outcome.state).every((item) => item.completed)).toBe(true);

    const again = completeGoals(outcome.state, initial.createdAt);
    expect(again.completed).toHaveLength(0);
    expect(again.state.player.moneyCents).toBe(outcome.state.player.moneyCents);
  });

  it('reports the next incomplete goal with capped progress', () => {
    const initial = makeTestState();
    const first = getNextGoal(initial);
    expect(first?.goal.id).toBe('first_seeds');
    expect(first?.current).toBe(0);
    expect(getGoalsProgress(initial)).toHaveLength(STARTER_GOALS.length);

    const overTarget = {
      ...initial,
      stats: { ...initial.stats, cropsPlanted: 99 },
    };
    const firstProgress = getGoalsProgress(overTarget).find(
      (item) => item.goal.id === 'first_seeds',
    );
    expect(firstProgress?.progress).toBe(1);
    expect(firstProgress?.completed).toBe(false);
  });
});
