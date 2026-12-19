/**
 * Experience thresholds. Index 0 is level 1. Add levels safely by appending;
 * existing saves continue to work because level is always derived from XP.
 */
export const LEVEL_XP_THRESHOLDS: readonly number[] = [
  0, // level 1
  50, // level 2
  150, // level 3
  300, // level 4
  500, // level 5
  750, // level 6
  1_100, // level 7
  1_500, // level 8
  2_000, // level 9
  2_600, // level 10
  3_300, // level 11
  4_100, // level 12
];

export const MAX_LEVEL = LEVEL_XP_THRESHOLDS.length;

export interface LevelInfo {
  level: number;
  xp: number;
  currentLevelXp: number;
  nextLevelXp: number | null;
  progress: number;
  xpToNext: number;
}

export function getLevelForXp(xp: number): number {
  const safeXp = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
  let level = 1;
  for (let i = 1; i < LEVEL_XP_THRESHOLDS.length; i += 1) {
    if (safeXp >= LEVEL_XP_THRESHOLDS[i]) level = i + 1;
    else break;
  }
  return level;
}

export function getLevelInfo(xp: number): LevelInfo {
  const safeXp = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
  const level = getLevelForXp(safeXp);
  const currentLevelXp = LEVEL_XP_THRESHOLDS[level - 1];
  const nextLevelXp = level < MAX_LEVEL ? LEVEL_XP_THRESHOLDS[level] : null;
  const span = nextLevelXp === null ? 0 : nextLevelXp - currentLevelXp;
  const progress =
    nextLevelXp === null ? 1 : Math.max(0, Math.min(1, (safeXp - currentLevelXp) / span));
  return {
    level,
    xp: safeXp,
    currentLevelXp,
    nextLevelXp,
    progress,
    xpToNext: nextLevelXp === null ? 0 : Math.max(0, nextLevelXp - safeXp),
  };
}
