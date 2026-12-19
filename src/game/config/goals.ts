import type { StatMetric } from '../core/types';

export interface GoalDef {
  id: string;
  title: string;
  description: string;
  metric: StatMetric;
  target: number;
  rewardCents: number;
  rewardXp: number;
}

/**
 * Starter farm goals. These are data-driven and reward automatically when
 * their target is reached. Later phases will expand missions and contracts on
 * top of the same goal tracking primitives.
 */
export const STARTER_GOALS: readonly GoalDef[] = [
  {
    id: 'first_seeds',
    title: 'Green Thumb',
    description: 'Plant 2 crops on your fields.',
    metric: 'cropsPlanted',
    target: 2,
    rewardCents: 3_000,
    rewardXp: 10,
  },
  {
    id: 'first_harvest',
    title: 'First Harvest',
    description: 'Harvest 2 crops and bring them home.',
    metric: 'cropsHarvested',
    target: 2,
    rewardCents: 5_000,
    rewardXp: 20,
  },
  {
    id: 'land_builder',
    title: 'Room to Grow',
    description: 'Build 1 new field, chicken coop or warehouse.',
    metric: 'buildingsBuilt',
    target: 1,
    rewardCents: 4_000,
    rewardXp: 15,
  },
  {
    id: 'market_day',
    title: 'Market Day',
    description: 'Earn $100 from selling your produce.',
    metric: 'salesCents',
    target: 10_000,
    rewardCents: 7_000,
    rewardXp: 25,
  },
];

export function getGoalDef(id: string): GoalDef | null {
  return STARTER_GOALS.find((goal) => goal.id === id) ?? null;
}
