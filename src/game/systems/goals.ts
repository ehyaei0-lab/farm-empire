import { STARTER_GOALS, type GoalDef } from '../config/goals';
import type { GameState } from '../core/types';
import { awardXp, credit } from './economy';

export interface GoalProgress {
  goal: GoalDef;
  current: number;
  target: number;
  progress: number;
  completed: boolean;
}

export interface GoalCompletionOutcome {
  state: GameState;
  completed: GoalDef[];
}

/** Read-only goal progress for the UI. */
export function getGoalProgress(state: GameState, goal: GoalDef): GoalProgress {
  const current = state.stats[goal.metric] ?? 0;
  const completed = state.completedGoalIds.includes(goal.id);
  return {
    goal,
    current,
    target: goal.target,
    progress: completed ? 1 : Math.max(0, Math.min(1, current / goal.target)),
    completed,
  };
}

export function getGoalsProgress(state: GameState): GoalProgress[] {
  return STARTER_GOALS.map((goal) => getGoalProgress(state, goal));
}

/**
 * Automatically award every starter goal whose target has been met.
 * Rewards are pure state transitions: no UI callbacks, no duplicate payouts
 * because completed ids are recorded in state before the next check.
 */
export function completeGoals(
  state: GameState,
  now: number = Date.now(),
): GoalCompletionOutcome {
  let working = state;
  const completed: GoalDef[] = [];

  for (const goal of STARTER_GOALS) {
    if (working.completedGoalIds.includes(goal.id)) continue;
    const current = working.stats[goal.metric] ?? 0;
    if (current < goal.target) continue;

    working = {
      ...working,
      completedGoalIds: [...working.completedGoalIds, goal.id],
    };
    if (goal.rewardCents > 0) {
      working = credit(
        working,
        goal.rewardCents,
        'goal_reward',
        `Goal complete: ${goal.title}`,
        now,
        goal.id,
      );
    }
    if (goal.rewardXp > 0) {
      working = awardXp(working, goal.rewardXp).state;
    }
    completed.push(goal);
  }

  return { state: working, completed };
}

export function getNextGoal(state: GameState): GoalProgress | null {
  const progress = getGoalsProgress(state);
  return progress.find((item) => !item.completed) ?? null;
}
