/**
 * Central balance and tuning configuration.
 * No gameplay system should contain arbitrary hardcoded economy or timing values.
 */

export const GAME_CONFIG = {
  /** Logical grid and world generation. */
  grid: {
    width: 30,
    height: 30,
    tileWidth: 128,
    tileHeight: 64,
  },

  /** Starting economy; all money is integer cents. */
  economy: {
    startingMoneyCents: 35_000, // $350.00
    startingLevel: 1,
    startingXp: 0,
    sellPriceVarianceBps: 0, // reserved for a future dynamic market
  },

  /** XP rewards; progression thresholds live in progression.ts. */
  xp: {
    plantCrop: 3,
    harvestCrop: 12,
    constructBuilding: 6,
    levelUp: 0,
  },

  /** Persistence and audit settings. */
  persistence: {
    schemaVersion: 3,
    autosaveIntervalMs: 15_000,
    autosaveDebounceMs: 500,
    maxLedgerEntries: 200,
    maxStoredToasts: 4,
  },

  /** Camera and input tuning. */
  camera: {
    minZoom: 0.38,
    maxZoom: 1.9,
    defaultZoomDesktop: 0.92,
    defaultZoomMobile: 0.6,
    keyboardPanSpeed: 720,
    wheelZoomStep: 0.0011,
    pinchZoomSpeed: 0.004,
    dragThresholdPx: 7,
  },

  /** Visual overview settings. */
  vision: {
    dayNightOverlayOpacity: 0.2,
  },

  /** Shared hybrid-time settings; crops and chickens derive progress from timestamps. */
  time: {
    gameSpeed: 1,
    offlineGrowthEnabled: true,
    maxOfflineMs: 1000 * 60 * 60 * 24 * 30,
  },
} as const;

export type GameConfig = typeof GAME_CONFIG;
