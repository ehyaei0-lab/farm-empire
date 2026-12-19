import { createCoopState } from '../systems/chickens';
import type { SaveEnvelope } from './types';

export const CURRENT_SCHEMA_VERSION = 3;

export type Migration = (state: unknown) => unknown;

/**
 * Migrations are keyed by the version they migrate FROM.
 * To add schema version 4: set CURRENT_SCHEMA_VERSION = 4 and add
 * MIGRATIONS[3] = (oldState) => ({ ...oldState, version: 4, newField: ... }).
 */
export const MIGRATIONS: Record<number, Migration> = {
  1: (oldState) => {
    if (!isRecord(oldState)) return oldState;
    const createdAt =
      typeof oldState.createdAt === 'number' &&
      Number.isFinite(oldState.createdAt) &&
      oldState.createdAt >= 0
        ? Math.floor(oldState.createdAt)
        : Date.now();
    const buildings = Array.isArray(oldState.buildings)
      ? oldState.buildings.map((building) => {
          if (!isRecord(building)) return building;
          if (building.type === 'coop') {
            return { ...building, chickenCoop: createCoopState(createdAt) };
          }
          return { ...building, chickenCoop: null };
        })
      : oldState.buildings;
    return { ...oldState, version: 2, buildings };
  },
  2: (oldState) => {
    if (!isRecord(oldState)) return oldState;
    const buildings = Array.isArray(oldState.buildings)
      ? oldState.buildings.map((building) => {
          if (!isRecord(building)) return building;
          return { ...building, factory: building.factory ?? null };
        })
      : oldState.buildings;
    return { ...oldState, version: 3, buildings };
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface MigrateOptions {
  targetVersion?: number;
  migrations?: Record<number, Migration>;
}

/**
 * Validate an envelope's version and run every registered migration in order.
 * Unknown future versions or missing migration steps are rejected rather than
 * guessed at. This keeps old saves safe across upgrades.
 */
export function migrateEnvelope(
  raw: unknown,
  options: MigrateOptions = {},
): SaveEnvelope | null {
  if (!isRecord(raw)) return null;
  const targetVersion = options.targetVersion ?? CURRENT_SCHEMA_VERSION;
  const migrations = options.migrations ?? MIGRATIONS;

  const version = raw.version;
  if (
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    version < 1 ||
    !Number.isInteger(targetVersion) ||
    targetVersion < 1
  ) {
    return null;
  }
  if (version > targetVersion) return null;

  let state = raw.state;
  for (let current = version; current < targetVersion; current += 1) {
    const migrate = migrations[current];
    if (!migrate) return null;
    try {
      state = migrate(state);
    } catch {
      return null;
    }
  }

  const savedAt =
    typeof raw.savedAt === 'number' && Number.isFinite(raw.savedAt) && raw.savedAt >= 0
      ? Math.floor(raw.savedAt)
      : 0;

  return { version: targetVersion, savedAt, state };
}
