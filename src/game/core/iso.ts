import type { GridPoint, Rect, WorldPoint } from './types';

/** 2:1 isometric projection constants. */
export const TILE_W = 128;
export const TILE_H = 64;
export const HALF_TILE_W = TILE_W / 2;
export const HALF_TILE_H = TILE_H / 2;

/** Logical map size in tiles. */
export const GRID_W = 30;
export const GRID_H = 30;

/**
 * The grid is translated into positive world space so that camera bounds and
 * hit-testing never need to deal with negative coordinates.
 */
export const ORIGIN_X = 1950;
export const ORIGIN_Y = 260;

export const WORLD_BOUNDS: Rect = {
  x: -40,
  y: 0,
  w: 4000,
  h: 2300,
};

/** Center of a single grid tile in world/screen space. */
export function gridToWorld(x: number, y: number): WorldPoint {
  return {
    x: ORIGIN_X + (x - y) * HALF_TILE_W,
    y: ORIGIN_Y + (x + y) * HALF_TILE_H,
  };
}

/**
 * Convert a world point to fractional grid coordinates.
 * Tiles are centered on integer grid coordinates.
 */
export function worldToGridFloat(wx: number, wy: number): GridPoint {
  const dx = (wx - ORIGIN_X) / HALF_TILE_W;
  const dy = (wy - ORIGIN_Y) / HALF_TILE_H;
  return {
    x: (dx + dy) / 2,
    y: (dy - dx) / 2,
  };
}

/** Nearest grid tile under a world point. */
export function worldToGrid(wx: number, wy: number): GridPoint {
  const f = worldToGridFloat(wx, wy);
  return { x: Math.round(f.x), y: Math.round(f.y) };
}

/** World-space center of a rectangular footprint starting at (x, y). */
export function footprintCenter(x: number, y: number, w: number, h: number): WorldPoint {
  return gridToWorld(x + (w - 1) / 2, y + (h - 1) / 2);
}

/** Tile coordinates covered by a footprint. */
export function footprintTiles(x: number, y: number, w: number, h: number): GridPoint[] {
  const tiles: GridPoint[] = [];
  for (let ty = y; ty < y + h; ty += 1) {
    for (let tx = x; tx < x + w; tx += 1) {
      tiles.push({ x: tx, y: ty });
    }
  }
  return tiles;
}

/** Draw depth for a ground-level tile. */
export function tileDepth(x: number, y: number): number {
  return x + y;
}

/**
 * Draw depth for a multi-tile object. Using the furthest (maximum) cell sum
 * keeps buildings in front of the tiles they cover and consistent with objects
 * standing on nearby cells.
 */
export function buildingDepth(x: number, y: number, w: number, h: number): number {
  return x + y + w + h - 2 + 0.5;
}

/** The four corners of a footprint diamond, in draw order. */
export function footprintPolygon(x: number, y: number, w: number, h: number): WorldPoint[] {
  const c = footprintCenter(x, y, w, h);
  const rx = w * HALF_TILE_W;
  const ry = h * HALF_TILE_H;
  return [
    { x: c.x, y: c.y - ry },
    { x: c.x + rx, y: c.y },
    { x: c.x, y: c.y + ry },
    { x: c.x - rx, y: c.y },
  ];
}

/** Point-in-diamond test used for field selection and placement previews. */
export function pointInFootprint(
  wx: number,
  wy: number,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  const c = footprintCenter(x, y, w, h);
  const dx = Math.abs(wx - c.x);
  const dy = Math.abs(wy - c.y);
  return dx / (w * HALF_TILE_W) + dy / (h * HALF_TILE_H) <= 1.06;
}

export function clampTileX(x: number): number {
  return Math.max(0, Math.min(GRID_W - 1, x));
}

export function clampTileY(y: number): number {
  return Math.max(0, Math.min(GRID_H - 1, y));
}

// ---------------------------------------------------------------------------
// Island silhouette and deterministic scenery helpers
// ---------------------------------------------------------------------------

/**
 * Softly rounded island mask. Water tiles surround the playable interior and add
 * depth to the map edge. The farm land always sits comfortably inside.
 */
export function isIslandLand(x: number, y: number): boolean {
  const nx = (x - (GRID_W - 1) / 2) / 15.6;
  const ny = (y - (GRID_H - 1) / 2) / 15.6;
  return nx * nx + ny * ny <= 1;
}

export function isWaterTile(x: number, y: number): boolean {
  return !isIslandLand(x, y);
}

/** Small deterministic PRNG for repeatable scenery; scenery is never saved. */
export function hash2d(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
