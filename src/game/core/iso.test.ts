import { describe, expect, it } from 'vitest';
import {
  buildingDepth,
  footprintCenter,
  footprintTiles,
  gridToWorld,
  pointInFootprint,
  tileDepth,
  worldToGrid,
  worldToGridFloat,
} from './iso';

describe('isometric projection', () => {
  it('round-trips grid coordinates through world space', () => {
    for (const [x, y] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [7, 12],
      [29, 29],
    ]) {
      const world = gridToWorld(x, y);
      expect(worldToGrid(world.x, world.y)).toEqual({ x, y });
      const fractional = worldToGridFloat(world.x, world.y);
      expect(fractional.x).toBeCloseTo(x, 8);
      expect(fractional.y).toBeCloseTo(y, 8);
    }
  });

  it('centres a multi-tile footprint between its covered tiles', () => {
    const center = footprintCenter(10, 16, 2, 2);
    const expected = gridToWorld(10.5, 16.5);
    expect(center.x).toBeCloseTo(expected.x, 8);
    expect(center.y).toBeCloseTo(expected.y, 8);
  });

  it('hits tiles within the diamond footprint and misses neighbours', () => {
    expect(pointInFootprint(0, 0, 10, 16, 2, 2)).toBe(false);
    for (const tile of footprintTiles(10, 16, 2, 2)) {
      const world = gridToWorld(tile.x, tile.y);
      expect(pointInFootprint(world.x, world.y, 10, 16, 2, 2)).toBe(true);
    }
    const neighbour = gridToWorld(2, 2);
    expect(pointInFootprint(neighbour.x, neighbour.y, 10, 16, 2, 2)).toBe(false);
    expect(footprintTiles(10, 16, 2, 2)).toHaveLength(4);
  });

  it('sorts multi-tile buildings after all covered tiles', () => {
    const building = buildingDepth(5, 5, 2, 2);
    expect(building).toBeGreaterThan(tileDepth(6, 6));
    expect(building).toBeGreaterThan(tileDepth(5, 5));
  });
});
