import Phaser from 'phaser';
import { BUILDING_DEFS } from '../config/buildings';
import { CROP_IDS } from '../config/crops';
import { HALF_TILE_H, HALF_TILE_W, TILE_H, TILE_W, hash2d } from '../core/iso';
import type { BuildingTypeId, CropId } from '../core/types';

/** Shared texture geometry for every 2x2 field or building. */
export const OBJECT_TEX_W = 320;
export const OBJECT_TEX_H = 320;
export const OBJECT_CENTER_X = 160;
export const OBJECT_CENTER_Y = 220;
export const OBJECT_ORIGIN_Y = OBJECT_CENTER_Y / OBJECT_TEX_H;
export const BUILDING_BASE_Y = OBJECT_CENTER_Y;

export const TREE_TEX_W = 144;
export const TREE_TEX_H = 184;
export const TREE_BASE_Y = 164;
export const TREE_ORIGIN_Y = TREE_BASE_Y / TREE_TEX_H;

export const READY_BADGE_SIZE = 58;

export const TEX = {
  grass: ['tex_grass_0', 'tex_grass_1', 'tex_grass_2', 'tex_grass_3'],
  water: ['tex_water_0', 'tex_water_1'],
  pond: ['tex_pond_0', 'tex_pond_1'],
  road: 'tex_road',
  fieldEmpty: 'field_empty',
  fieldCrop: (cropId: CropId, stage: 1 | 2 | 3 | 4) => `field_${cropId}_${stage}`,
  building: (type: BuildingTypeId) => `building_${type}`,
  trees: {
    round: ['tex_tree_round_0', 'tex_tree_round_1'],
    pine: ['tex_tree_pine_0', 'tex_tree_pine_1'],
  },
  readyBadge: 'ready_badge',
  eggBadge: 'egg_badge',
} as const;

export type CropStage = 1 | 2 | 3 | 4;

interface BuildingArtSpec {
  rx: number;
  ry: number;
  wallH: number;
  roofH: number;
}

/**
 * Geometry of each building silhouette. The art is drawn with its footprint
 * centre at (160, 220); these values drive walls, roofs and selection hit areas.
 */
export const BUILDING_ART: Record<BuildingTypeId, BuildingArtSpec> = {
  field: { rx: 88, ry: 44, wallH: 0, roofH: 0 },
  farmhouse: { rx: 82, ry: 41, wallH: 58, roofH: 60 },
  barn: { rx: 98, ry: 49, wallH: 58, roofH: 72 },
  warehouse: { rx: 98, ry: 49, wallH: 62, roofH: 70 },
  coop: { rx: 66, ry: 33, wallH: 36, roofH: 46 },
  feed_mill: { rx: 92, ry: 46, wallH: 62, roofH: 64 },
  construction: { rx: 88, ry: 44, wallH: 44, roofH: 0 },
};

export const BUILDING_HIT_AREAS: Record<BuildingTypeId, Array<{ x: number; y: number }>> = (() => {
  const areas = {} as Record<BuildingTypeId, Array<{ x: number; y: number }>>;
  for (const type of Object.keys(BUILDING_ART) as BuildingTypeId[]) {
    const spec = BUILDING_ART[type];
    const apexY = BUILDING_BASE_Y - spec.wallH - spec.roofH;
    const topY = type === 'construction' ? apexY - 6 : apexY - 8;
    const sideX = spec.rx + 14;
    areas[type] = [
      { x: OBJECT_CENTER_X, y: topY },
      { x: OBJECT_CENTER_X + sideX, y: BUILDING_BASE_Y - spec.wallH - 8 },
      { x: OBJECT_CENTER_X + sideX, y: BUILDING_BASE_Y - 2 },
      { x: OBJECT_CENTER_X, y: BUILDING_BASE_Y + spec.ry + 10 },
      { x: OBJECT_CENTER_X - sideX, y: BUILDING_BASE_Y - 2 },
      { x: OBJECT_CENTER_X - sideX, y: BUILDING_BASE_Y - spec.wallH - 8 },
    ];
  }
  return areas;
})();

// ---------------------------------------------------------------------------
// Small vector helpers
// ---------------------------------------------------------------------------

type Point = { x: number; y: number };

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpPoint(a: Point, b: Point, t: number): Point {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

function poly(ctx: CanvasRenderingContext2D, points: Array<[number, number]> | Point[]): void {
  ctx.beginPath();
  points.forEach((point, index) => {
    const x = Array.isArray(point) ? point[0] : point.x;
    const y = Array.isArray(point) ? point[1] : point.y;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

function fillPoly(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  fill: string | CanvasGradient,
): void {
  poly(ctx, points);
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokePoly(ctx: CanvasRenderingContext2D, points: Point[], color: string, width = 2): void {
  poly(ctx, points);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function diamondPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function shadowEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha: number,
): void {
  ctx.save();
  const gradient = ctx.createRadialGradient(cx, cy, 1, cx, cy, Math.max(rx, ry));
  gradient.addColorStop(0, `rgba(14, 30, 17, ${alpha})`);
  gradient.addColorStop(0.72, `rgba(14, 30, 17, ${alpha * 0.65})`);
  gradient.addColorStop(1, 'rgba(14, 30, 17, 0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function canvasTexture(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): void {
  if (scene.textures.exists(key)) return;
  const texture = scene.textures.createCanvas(key, width, height);
  if (!texture) return;
  const ctx = texture.context;
  ctx.clearRect(0, 0, width, height);
  draw(ctx);
  texture.refresh();
}

// ---------------------------------------------------------------------------
// Ground tiles
// ---------------------------------------------------------------------------

function drawGrassTile(ctx: CanvasRenderingContext2D, variant: number): void {
  const cx = TILE_W / 2;
  const cy = TILE_H / 2;
  const palettes = [
    ['#8acb62', '#69b253', '#4d9444'],
    ['#82c45b', '#62ab4e', '#478d41'],
    ['#8fcd68', '#6eb657', '#509647'],
    ['#85c75f', '#65ae51', '#4a9142'],
  ];
  const [light, mid, dark] = palettes[variant % palettes.length];
  const gradient = ctx.createLinearGradient(0, 0, 0, TILE_H);
  gradient.addColorStop(0, light);
  gradient.addColorStop(0.55, mid);
  gradient.addColorStop(1, dark);

  // Slight oversize prevents anti-aliased seams between neighbouring tiles.
  diamondPath(ctx, cx, cy, HALF_TILE_W + 1.2, HALF_TILE_H + 1.2);
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.save();
  diamondPath(ctx, cx, cy, HALF_TILE_W + 0.5, HALF_TILE_H + 0.5);
  ctx.clip();

  // Sunlit top-left edge.
  const glow = ctx.createLinearGradient(0, 0, TILE_W, TILE_H);
  glow.addColorStop(0, 'rgba(255, 250, 200, 0.16)');
  glow.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
  glow.addColorStop(1, 'rgba(20, 50, 20, 0.12)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, TILE_W, TILE_H);

  // Grass blades and tiny clover speckles.
  for (let i = 0; i < 46; i += 1) {
    const h1 = hash2d(i, variant * 11 + 3, 91);
    const h2 = hash2d(i, variant * 17 + 5, 173);
    const px = 12 + h1 * (TILE_W - 24);
    const py = 8 + h2 * (TILE_H - 14);
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(34, 86, 36, 0.38)' : 'rgba(190, 235, 135, 0.28)';
    ctx.lineWidth = i % 4 === 0 ? 1.8 : 1.2;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + (i % 2 === 0 ? -2 : 2), py - 4);
    ctx.stroke();
  }

  if (variant === 3) {
    // A small patch of wildflowers on the fourth variant.
    for (let i = 0; i < 5; i += 1) {
      const px = 24 + hash2d(i, 7, 301) * 78;
      const py = 16 + hash2d(i, 9, 307) * 28;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 246, 190, 0.9)' : 'rgba(255, 214, 232, 0.92)';
      ctx.beginPath();
      ctx.arc(px, py, 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 180, 62, 0.95)';
      ctx.beginPath();
      ctx.arc(px, py, 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  diamondPath(ctx, cx, cy, HALF_TILE_W + 0.5, HALF_TILE_H + 0.5);
  ctx.strokeStyle = 'rgba(32, 72, 36, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawWaterTile(ctx: CanvasRenderingContext2D, variant: number): void {
  const cx = TILE_W / 2;
  const cy = TILE_H / 2;
  const gradient = ctx.createLinearGradient(0, 0, 0, TILE_H);
  if (variant === 0) {
    gradient.addColorStop(0, '#4fb8c4');
    gradient.addColorStop(0.55, '#2b93a6');
    gradient.addColorStop(1, '#1e7188');
  } else {
    gradient.addColorStop(0, '#47b0bd');
    gradient.addColorStop(0.55, '#278ca0');
    gradient.addColorStop(1, '#1a6b81');
  }
  diamondPath(ctx, cx, cy, HALF_TILE_W + 1.2, HALF_TILE_H + 1.2);
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.save();
  diamondPath(ctx, cx, cy, HALF_TILE_W + 0.5, HALF_TILE_H + 0.5);
  ctx.clip();
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i += 1) {
    const y = 18 + i * 10 + variant * 3;
    const x = 28 + ((i + variant) % 2) * 30;
    ctx.strokeStyle = 'rgba(218, 252, 250, 0.34)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 12, y - 4, x + 24, y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + 34, y + 6);
    ctx.quadraticCurveTo(x + 42, y + 3, x + 50, y + 6);
    ctx.stroke();
  }
  for (let i = 0; i < 5; i += 1) {
    const px = 20 + hash2d(i, variant + 5, 401) * 88;
    const py = 12 + hash2d(i, variant + 9, 409) * 38;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.beginPath();
    ctx.arc(px, py, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPondTile(ctx: CanvasRenderingContext2D, variant: number): void {
  const cx = TILE_W / 2;
  const cy = TILE_H / 2;
  const gradient = ctx.createLinearGradient(0, 0, 0, TILE_H);
  gradient.addColorStop(0, '#3a9e96');
  gradient.addColorStop(0.6, '#237b7c');
  gradient.addColorStop(1, '#185f6b');
  diamondPath(ctx, cx, cy, HALF_TILE_W + 1.2, HALF_TILE_H + 1.2);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.save();
  diamondPath(ctx, cx, cy, HALF_TILE_W + 0.5, HALF_TILE_H + 0.5);
  ctx.clip();
  ctx.strokeStyle = 'rgba(194, 246, 232, 0.28)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i += 1) {
    const y = 16 + i * 12 + variant * 4;
    ctx.beginPath();
    ctx.moveTo(24, y);
    ctx.quadraticCurveTo(42, y - 5, 60, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(66, y + 5);
    ctx.quadraticCurveTo(82, y, 98, y + 5);
    ctx.stroke();
  }
  // Lily pads.
  const pads: Array<[number, number, number]> = variant === 0
    ? [[44, 30, 9], [80, 40, 7]]
    : [[70, 24, 8], [40, 42, 6]];
  for (const [px, py, r] of pads) {
    ctx.fillStyle = 'rgba(38, 111, 66, 0.95)';
    ctx.beginPath();
    ctx.ellipse(px, py, r + 2, r * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(112, 184, 92, 0.95)';
    ctx.beginPath();
    ctx.ellipse(px - 1, py - 1, r, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (variant === 0) {
    ctx.fillStyle = 'rgba(255, 226, 147, 0.95)';
    ctx.beginPath();
    ctx.arc(80, 39, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 164, 170, 0.95)';
    ctx.beginPath();
    ctx.arc(44, 29, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawRoadTile(ctx: CanvasRenderingContext2D): void {
  const cx = TILE_W / 2;
  const cy = TILE_H / 2;
  const base = ctx.createLinearGradient(0, 0, 0, TILE_H);
  base.addColorStop(0, '#b7a98d');
  base.addColorStop(0.55, '#94866d');
  base.addColorStop(1, '#746755');
  diamondPath(ctx, cx, cy, HALF_TILE_W + 1.2, HALF_TILE_H + 1.2);
  ctx.fillStyle = base;
  ctx.fill();
  ctx.save();
  diamondPath(ctx, cx, cy, HALF_TILE_W + 0.5, HALF_TILE_H + 0.5);
  ctx.clip();
  const stones = [
    ['#c9baa0', '#9c8c72'],
    ['#b9aa8f', '#8b7b63'],
    ['#d1c2a7', '#a59479'],
    ['#a9997f', '#7f705a'],
  ];
  let index = 0;
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 5; col += 1) {
      const px = 8 + col * 25 + (row % 2 === 0 ? 0 : 11);
      const py = 12 + row * 11;
      const [top, bottom] = stones[index % stones.length];
      index += 1;
      const w = 22 + ((row * 7 + col * 3) % 5);
      const h = 8 + ((row + col * 2) % 3);
      ctx.fillStyle = 'rgba(52, 43, 32, 0.36)';
      roundedRectPath(ctx, px + 1, py + 2, w, h, 4);
      ctx.fill();
      const g = ctx.createLinearGradient(0, py, 0, py + h);
      g.addColorStop(0, top);
      g.addColorStop(1, bottom);
      roundedRectPath(ctx, px, py, w, h, 4);
      ctx.fillStyle = g;
      ctx.fill();
    }
  }
  // Worn dirt fringe and edge shading.
  ctx.strokeStyle = 'rgba(255, 242, 204, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, 2);
  ctx.lineTo(cx + HALF_TILE_W - 2, cy);
  ctx.stroke();
  ctx.restore();
  diamondPath(ctx, cx, cy, HALF_TILE_W + 0.5, HALF_TILE_H + 0.5);
  ctx.strokeStyle = 'rgba(64, 51, 36, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Fields and crops
// ---------------------------------------------------------------------------

function drawFieldSoil(ctx: CanvasRenderingContext2D): void {
  const cx = OBJECT_CENTER_X;
  const cy = OBJECT_CENTER_Y;
  const rx = 121;
  const ry = 60.5;

  // Soft outer lip.
  diamondPath(ctx, cx, cy + 2, rx + 4, ry + 3);
  ctx.fillStyle = 'rgba(28, 38, 24, 0.26)';
  ctx.fill();

  diamondPath(ctx, cx, cy, rx, ry);
  const rim = ctx.createLinearGradient(0, cy - ry, 0, cy + ry);
  rim.addColorStop(0, '#b37b46');
  rim.addColorStop(1, '#7c4f2a');
  ctx.fillStyle = rim;
  ctx.fill();

  diamondPath(ctx, cx, cy, rx - 6, ry - 3.2);
  const soil = ctx.createLinearGradient(0, cy - ry, 0, cy + ry);
  soil.addColorStop(0, '#96683f');
  soil.addColorStop(0.55, '#7e532f');
  soil.addColorStop(1, '#674122');
  ctx.fillStyle = soil;
  ctx.fill();

  ctx.save();
  diamondPath(ctx, cx, cy, rx - 7.5, ry - 4);
  ctx.clip();
  // Furrows follow the isometric x-axis. Clipping keeps them inside the soil.
  for (let offset = -150; offset <= 150; offset += 13) {
    const y0 = cy + offset - 64;
    ctx.strokeStyle = 'rgba(46, 28, 13, 0.36)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 140, y0);
    ctx.lineTo(cx + 140, y0 + 140);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(213, 166, 104, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 140, y0 + 4);
    ctx.lineTo(cx + 140, y0 + 144);
    ctx.stroke();
  }
  // Damp patches and tiny pebbles.
  for (let i = 0; i < 18; i += 1) {
    const px = cx - 95 + hash2d(i, 13, 501) * 190;
    const py = cy - 38 + hash2d(i, 17, 509) * 76;
    ctx.fillStyle = 'rgba(48, 30, 14, 0.15)';
    ctx.beginPath();
    ctx.ellipse(px, py, 12 + (i % 3) * 4, 5 + (i % 2) * 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  strokePoly(
    ctx,
    [
      { x: cx, y: cy - ry },
      { x: cx + rx, y: cy },
      { x: cx, y: cy + ry },
      { x: cx - rx, y: cy },
    ],
    'rgba(255, 223, 166, 0.18)',
    2,
  );
}

function plantPosition(
  du: number,
  dv: number,
  jitterX: number,
  jitterY: number,
): { x: number; y: number } {
  return {
    x: OBJECT_CENTER_X + (du - dv) * HALF_TILE_W + jitterX,
    y: OBJECT_CENTER_Y + (du + dv) * HALF_TILE_H + jitterY,
  };
}

function drawCornPlant(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  stage: CropStage,
  seed: number,
): void {
  const scale = [0, 0.42, 0.66, 0.86, 1][stage] as number;
  const height = 26 * scale;
  const sway = (hash2d(seed, stage, 601) - 0.5) * 3 * scale;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(18, 34, 14, 0.24)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 6.5 * scale, 2.8 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  const stemTop = { x: sway, y: -height };
  const stem = ctx.createLinearGradient(0, 0, 0, -height);
  stem.addColorStop(0, stage >= 4 ? '#668b37' : '#467d35');
  stem.addColorStop(1, stage >= 4 ? '#97a74c' : '#7ab64f');
  ctx.strokeStyle = stem;
  ctx.lineWidth = Math.max(1.4, 2.6 * scale);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-sway * 0.5, -height * 0.5, stemTop.x, stemTop.y);
  ctx.stroke();

  const leafColor = stage >= 4 ? '#6f9b42' : '#68ae4c';
  const leafHighlight = stage >= 4 ? '#b9c765' : '#95d56d';
  const leafCount = stage === 1 ? 2 : stage === 2 ? 3 : 4;
  for (let i = 0; i < leafCount; i += 1) {
    const t = 0.22 + (i / leafCount) * 0.62;
    const dir = i % 2 === 0 ? -1 : 1;
    const baseX = lerp(0, stemTop.x, t);
    const baseY = lerp(0, stemTop.y, t);
    const leafLen = (10 + i * 2.2) * scale;
    const tipX = baseX + dir * leafLen;
    const tipY = baseY - leafLen * 0.45;
    ctx.fillStyle = i === 0 ? leafHighlight : leafColor;
    ctx.beginPath();
    ctx.moveTo(baseX, baseY);
    ctx.quadraticCurveTo(baseX + dir * leafLen * 0.55, baseY - leafLen * 0.62, tipX, tipY);
    ctx.quadraticCurveTo(baseX + dir * leafLen * 0.32, baseY - leafLen * 0.12, baseX, baseY + 2.2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(35, 78, 28, 0.35)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(baseX, baseY + 1);
    ctx.quadraticCurveTo(baseX + dir * leafLen * 0.5, baseY - leafLen * 0.45, tipX, tipY);
    ctx.stroke();
  }

  if (stage >= 3) {
    // Tassel at the top.
    ctx.strokeStyle = stage >= 4 ? '#e7cf7a' : '#d9d88a';
    ctx.lineWidth = 1.4;
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(stemTop.x, stemTop.y + 3);
      ctx.lineTo(stemTop.x + i * 4.5, stemTop.y - 6);
      ctx.stroke();
    }
  }
  if (stage >= 4) {
    // Golden cobs nestled in green husks.
    for (const side of [-1, 1]) {
      const cobX = sway + side * 4.6;
      const cobY = -height * 0.52 + (side === -1 ? 0 : 4);
      ctx.save();
      ctx.translate(cobX, cobY);
      ctx.rotate(side * 0.32);
      ctx.fillStyle = '#5f963f';
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.8, 8.2, 0, 0, Math.PI * 2);
      ctx.fill();
      const cob = ctx.createLinearGradient(-3, -5, 4, 5);
      cob.addColorStop(0, '#ffdf75');
      cob.addColorStop(0.5, '#f7c23f');
      cob.addColorStop(1, '#d99a1f');
      ctx.fillStyle = cob;
      ctx.beginPath();
      ctx.ellipse(0, 0, 2.5, 6.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 242, 168, 0.8)';
      for (let g = -1; g <= 1; g += 1) {
        ctx.beginPath();
        ctx.arc(0, g * 2.6, 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawWheatPlant(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  stage: CropStage,
  seed: number,
): void {
  const scale = [0, 0.36, 0.56, 0.8, 1][stage] as number;
  const height = 25 * scale;
  const blades = stage === 1 ? 3 : 6;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(18, 34, 14, 0.22)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 7 * scale, 2.7 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  const stalkColor = stage >= 4 ? '#c9ab48' : stage === 3 ? '#9eae4d' : '#5d9b43';
  const headColor = stage >= 4 ? '#f1cf62' : '#b8c65d';
  for (let i = 0; i < blades; i += 1) {
    const t = (i / Math.max(1, blades - 1)) * 2 - 1;
    const sway = t * 6.5 * scale + (hash2d(seed, i, 701) - 0.5) * 2;
    const bladeHeight = height * (0.82 + hash2d(seed, i, 709) * 0.2);
    const topX = sway;
    const topY = -bladeHeight;
    ctx.strokeStyle = i % 2 === 0 ? stalkColor : stage >= 4 ? '#b59639' : '#4f8d3a';
    ctx.lineWidth = Math.max(1.1, 1.9 * scale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(t * 2.5, 0);
    ctx.quadraticCurveTo(sway * 0.45, -bladeHeight * 0.5, topX, topY);
    ctx.stroke();

    if (stage >= 3) {
      // Grain head: a short clustered ear with tiny kernels.
      const headLength = stage >= 4 ? 9 : 5.5;
      ctx.strokeStyle = headColor;
      ctx.lineWidth = stage >= 4 ? 3.4 : 2.4;
      ctx.beginPath();
      ctx.moveTo(topX, topY + headLength);
      ctx.lineTo(topX + t * 0.8, topY - 1);
      ctx.stroke();
      if (stage >= 4) {
        ctx.fillStyle = '#ffe694';
        for (let g = 0; g < 5; g += 1) {
          const gy = topY + headLength - g * 2.2;
          ctx.beginPath();
          ctx.arc(topX + (g % 2 === 0 ? -1.2 : 1.2), gy, 1.05, 0, Math.PI * 2);
          ctx.fill();
        }
        // Fine awns catch the sunlight.
        ctx.strokeStyle = 'rgba(255, 235, 154, 0.7)';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(topX, topY - 1);
        ctx.lineTo(topX - 2, topY - 5);
        ctx.moveTo(topX, topY - 1);
        ctx.lineTo(topX + 2.4, topY - 4.2);
        ctx.stroke();
      }
    } else if (stage === 2) {
      ctx.strokeStyle = 'rgba(166, 210, 95, 0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(topX, topY + 1);
      ctx.lineTo(topX - 2.5, topY - 4);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawFieldTexture(
  ctx: CanvasRenderingContext2D,
  cropId: CropId | null,
  stage: CropStage | 0,
): void {
  drawFieldSoil(ctx);
  if (!cropId || stage === 0) return;

  const seeds: Array<{ du: number; dv: number; x: number; y: number; seed: number }> = [];
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 5; col += 1) {
      const du = -0.78 + col * 0.39;
      const dv = -0.78 + row * 0.39;
      const seed = col * 13 + row * 29 + (cropId === 'corn' ? 100 : 200);
      const jitterX = (hash2d(seed, 3, 801) - 0.5) * 5;
      const jitterY = (hash2d(seed, 7, 809) - 0.5) * 3;
      const pos = plantPosition(du, dv, jitterX, jitterY);
      seeds.push({ du, dv, ...pos, seed });
    }
  }
  // Painter's order: plants further back are drawn first.
  seeds.sort((a, b) => a.y - b.y);

  for (const plant of seeds) {
    if (cropId === 'corn') {
      drawCornPlant(ctx, plant.x, plant.y, stage, plant.seed);
    } else {
      drawWheatPlant(ctx, plant.x, plant.y, stage, plant.seed);
    }
  }

  if (stage === 4) {
    // Warm harvest shimmer over the whole field.
    const glow = ctx.createRadialGradient(
      OBJECT_CENTER_X,
      OBJECT_CENTER_Y - 10,
      8,
      OBJECT_CENTER_X,
      OBJECT_CENTER_Y - 10,
      110,
    );
    glow.addColorStop(0, 'rgba(255, 235, 140, 0.2)');
    glow.addColorStop(0.6, 'rgba(255, 224, 110, 0.07)');
    glow.addColorStop(1, 'rgba(255, 224, 110, 0)');
    ctx.save();
    diamondPath(ctx, OBJECT_CENTER_X, OBJECT_CENTER_Y, 112, 55);
    ctx.clip();
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, OBJECT_TEX_W, OBJECT_TEX_H);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Building art helpers
// ---------------------------------------------------------------------------

interface WallFrame {
  L: Point;
  B: Point;
  R: Point;
  Lu: Point;
  Bu: Point;
  Ru: Point;
  spec: BuildingArtSpec;
}

function wallPoint(a: Point, b: Point, aUp: Point, bUp: Point, u: number, v: number): Point {
  const bottom = lerpPoint(a, b, u);
  const top = lerpPoint(aUp, bUp, u);
  return lerpPoint(bottom, top, v);
}

function wallQuad(
  ctx: CanvasRenderingContext2D,
  a: Point,
  b: Point,
  aUp: Point,
  bUp: Point,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  fill: string | CanvasGradient,
  stroke?: string,
  lineWidth = 2,
): void {
  const points: Point[] = [
    wallPoint(a, b, aUp, bUp, u0, v0),
    wallPoint(a, b, aUp, bUp, u1, v0),
    wallPoint(a, b, aUp, bUp, u1, v1),
    wallPoint(a, b, aUp, bUp, u0, v1),
  ];
  fillPoly(ctx, points, fill);
  if (stroke) strokePoly(ctx, points, stroke, lineWidth);
}

function wallLine(
  ctx: CanvasRenderingContext2D,
  a: Point,
  b: Point,
  aUp: Point,
  bUp: Point,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  color: string,
  width = 1.5,
): void {
  const p0 = wallPoint(a, b, aUp, bUp, u0, v0);
  const p1 = wallPoint(a, b, aUp, bUp, u1, v1);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.stroke();
}

function drawWallShell(
  ctx: CanvasRenderingContext2D,
  spec: BuildingArtSpec,
  palette: {
    leftTop: string;
    leftBottom: string;
    rightTop: string;
    rightBottom: string;
    trim: string;
    foundation?: string;
  },
): WallFrame {
  const cx = OBJECT_CENTER_X;
  const by = BUILDING_BASE_Y;
  const { rx, ry, wallH } = spec;
  const L = { x: cx - rx, y: by };
  const B = { x: cx, y: by + ry };
  const R = { x: cx + rx, y: by };
  const Lu = { x: cx - rx, y: by - wallH };
  const Bu = { x: cx, y: by + ry - wallH };
  const Ru = { x: cx + rx, y: by - wallH };

  // Stone footing and soft ground shadow.
  shadowEllipse(ctx, cx, by + 12, rx * 1.35, ry * 1.15, 0.3);
  diamondPath(ctx, cx, by + 5, rx + 12, ry + 6);
  ctx.fillStyle = palette.foundation ?? 'rgba(74, 61, 45, 0.8)';
  ctx.fill();

  // Left wall (shaded) and right wall (lit).
  const leftGradient = ctx.createLinearGradient(cx - rx, by - wallH, cx, by);
  leftGradient.addColorStop(0, palette.leftTop);
  leftGradient.addColorStop(1, palette.leftBottom);
  fillPoly(ctx, [L, B, Bu, Lu], leftGradient);

  const rightGradient = ctx.createLinearGradient(cx, by - wallH, cx + rx, by);
  rightGradient.addColorStop(0, palette.rightTop);
  rightGradient.addColorStop(1, palette.rightBottom);
  fillPoly(ctx, [B, R, Ru, Bu], rightGradient);

  // Soft ambient shading at the wall base.
  const baseShade = ctx.createLinearGradient(0, by - wallH * 0.2, 0, by + ry);
  baseShade.addColorStop(0, 'rgba(20, 24, 15, 0)');
  baseShade.addColorStop(1, 'rgba(20, 24, 15, 0.24)');
  fillPoly(ctx, [L, B, Bu, Lu], baseShade);
  fillPoly(ctx, [B, R, Ru, Bu], baseShade);

  // Corner trim and top edge.
  ctx.strokeStyle = palette.trim;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(L.x, L.y);
  ctx.lineTo(B.x, B.y);
  ctx.lineTo(R.x, R.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(Lu.x, Lu.y);
  ctx.lineTo(Bu.x, Bu.y);
  ctx.lineTo(Ru.x, Ru.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(B.x, B.y);
  ctx.lineTo(Bu.x, Bu.y);
  ctx.stroke();

  return { L, B, R, Lu, Bu, Ru, spec };
}

function drawWindow(
  ctx: CanvasRenderingContext2D,
  frame: WallFrame,
  wall: 'left' | 'right',
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  trimColor: string,
): void {
  const { L, B, R, Lu, Bu, Ru } = frame;
  const [a, b, aUp, bUp] = wall === 'left' ? [L, B, Lu, Bu] : [B, R, Bu, Ru];
  const glass = ctx.createLinearGradient(0, 0, 0, TILE_H * 2);
  glass.addColorStop(0, '#b6e4ee');
  glass.addColorStop(0.5, '#78bfd7');
  glass.addColorStop(1, '#4a90ad');
  wallQuad(ctx, a, b, aUp, bUp, u0, u1, v0, v1, glass, trimColor, 3);
  // Mullions and a small diagonal reflection.
  wallLine(ctx, a, b, aUp, bUp, (u0 + u1) / 2, v0, (u0 + u1) / 2, v1, trimColor, 1.8);
  wallLine(ctx, a, b, aUp, bUp, u0, (v0 + v1) / 2, u1, (v0 + v1) / 2, trimColor, 1.8);
  wallLine(ctx, a, b, aUp, bUp, u0 + (u1 - u0) * 0.17, v0 + (v1 - v0) * 0.78, u0 + (u1 - u0) * 0.42, v1 - (v1 - v0) * 0.16, 'rgba(255, 255, 255, 0.42)', 1.5);
}

function drawDoor(
  ctx: CanvasRenderingContext2D,
  frame: WallFrame,
  wall: 'left' | 'right',
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  doorColor: string,
  trimColor: string,
): void {
  const { L, B, R, Lu, Bu, Ru } = frame;
  const [a, b, aUp, bUp] = wall === 'left' ? [L, B, Lu, Bu] : [B, R, Bu, Ru];
  const gradient = ctx.createLinearGradient(0, 0, 0, OBJECT_TEX_H);
  gradient.addColorStop(0, doorColor);
  gradient.addColorStop(1, 'rgba(40, 26, 16, 0.95)');
  wallQuad(ctx, a, b, aUp, bUp, u0, u1, v0, v1, gradient, trimColor, 3);
  // Recessed panel and handle.
  wallQuad(
    ctx,
    a,
    b,
    aUp,
    bUp,
    u0 + (u1 - u0) * 0.17,
    u1 - (u1 - u0) * 0.17,
    v0 + (v1 - v0) * 0.14,
    v1 - (v1 - v0) * 0.14,
    'rgba(0, 0, 0, 0.12)',
    'rgba(255, 255, 255, 0.12)',
    1,
  );
  const handle = wallPoint(a, b, aUp, bUp, u0 + (u1 - u0) * 0.76, v0 + (v1 - v0) * 0.48);
  ctx.fillStyle = '#ffd88a';
  ctx.beginPath();
  ctx.arc(handle.x, handle.y, 2.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawRoof(
  ctx: CanvasRenderingContext2D,
  spec: BuildingArtSpec,
  colors: { left: string; right: string; ridge: string; trim: string },
  ornament?: (apex: Point) => void,
): void {
  const cx = OBJECT_CENTER_X;
  const by = BUILDING_BASE_Y;
  const eaveCenterY = by - spec.wallH;
  const eaveRx = spec.rx + 13;
  const eaveRy = spec.ry + 6;
  const apex: Point = { x: cx, y: by - spec.wallH - spec.roofH };
  const eaveL: Point = { x: cx - eaveRx, y: eaveCenterY };
  const eaveB: Point = { x: cx, y: eaveCenterY + eaveRy };
  const eaveR: Point = { x: cx + eaveRx, y: eaveCenterY };

  // Backing silhouette creates a crisp dark roof edge.
  fillPoly(ctx, [apex, eaveL, eaveB, eaveR], 'rgba(27, 24, 20, 0.95)');

  const leftGradient = ctx.createLinearGradient(cx, apex.y, cx - eaveRx, eaveCenterY);
  leftGradient.addColorStop(0, colors.ridge);
  leftGradient.addColorStop(0.45, colors.left);
  leftGradient.addColorStop(1, colors.left);
  fillPoly(ctx, [apex, eaveL, eaveB], leftGradient);

  const rightGradient = ctx.createLinearGradient(cx, apex.y, cx + eaveRx, eaveCenterY);
  rightGradient.addColorStop(0, colors.ridge);
  rightGradient.addColorStop(0.35, colors.right);
  rightGradient.addColorStop(1, colors.right);
  fillPoly(ctx, [apex, eaveB, eaveR], rightGradient);

  // Shingle rows catch the light on both slopes.
  for (const t of [0.24, 0.44, 0.64, 0.82]) {
    const leftA = lerpPoint(apex, eaveL, t);
    const leftB = lerpPoint(apex, eaveB, t);
    const rightB = lerpPoint(apex, eaveB, t);
    const rightC = lerpPoint(apex, eaveR, t);
    ctx.strokeStyle = 'rgba(28, 22, 18, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(leftA.x, leftA.y);
    ctx.lineTo(leftB.x, leftB.y);
    ctx.lineTo(rightC.x, rightC.y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 240, 210, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(leftA.x, leftA.y + 3);
    ctx.lineTo(leftB.x, leftB.y + 3);
    ctx.lineTo(rightC.x, rightC.y + 3);
    ctx.stroke();
  }

  // Sunlit ridge and eave trim.
  ctx.strokeStyle = colors.ridge;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(apex.x, apex.y + 2);
  ctx.lineTo(eaveB.x, eaveB.y);
  ctx.stroke();
  ctx.strokeStyle = colors.trim;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(eaveL.x, eaveL.y);
  ctx.lineTo(eaveB.x, eaveB.y);
  ctx.lineTo(eaveR.x, eaveR.y);
  ctx.stroke();

  if (ornament) ornament(apex);
}

function drawCrate(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  palette: [string, string, string],
): void {
  const w = size;
  const h = size * 0.55;
  const left = { x: cx - w, y: cy };
  const bottom = { x: cx, y: cy + h };
  const right = { x: cx + w, y: cy };
  const top = { x: cx, y: cy - h };
  const up = size * 0.55;
  fillPoly(ctx, [left, bottom, { x: bottom.x, y: bottom.y - up }, { x: left.x, y: left.y - up }], palette[1]);
  fillPoly(ctx, [bottom, right, { x: right.x, y: right.y - up }, { x: bottom.x, y: bottom.y - up }], palette[2]);
  fillPoly(ctx, [top, right, { x: right.x, y: right.y - up }, { x: top.x, y: top.y - up }], palette[0]);
  fillPoly(
    ctx,
    [
      { x: left.x, y: left.y - up },
      { x: bottom.x, y: bottom.y - up },
      { x: right.x, y: right.y - up },
      { x: top.x, y: top.y - up },
    ],
    palette[0],
  );
  strokePoly(
    ctx,
    [
      { x: left.x, y: left.y - up },
      { x: bottom.x, y: bottom.y - up },
      { x: right.x, y: right.y - up },
      { x: top.x, y: top.y - up },
    ],
    'rgba(255, 236, 190, 0.35)',
    1.4,
  );
  // Cross slats.
  ctx.strokeStyle = 'rgba(74, 46, 24, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(lerp(left.x, bottom.x, 0.5), lerp(left.y, bottom.y, 0.5) - up * 0.45);
  ctx.lineTo(lerp(right.x, top.x, 0.5), lerp(right.y, top.y, 0.5) - up * 0.45);
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Individual buildings
// ---------------------------------------------------------------------------

function drawFarmhouse(ctx: CanvasRenderingContext2D): void {
  const spec = BUILDING_ART.farmhouse;
  const frame = drawWallShell(ctx, spec, {
    leftTop: '#ead7b6',
    leftBottom: '#c9b18d',
    rightTop: '#fff0d2',
    rightBottom: '#e0c9a5',
    trim: '#8f5b37',
    foundation: '#6f5d48',
  });
  const { L, B, R, Lu, Bu, Ru } = frame;

  // Timber framing.
  wallLine(ctx, L, B, Lu, Bu, 0.1, 0, 0.1, 1, 'rgba(118, 76, 43, 0.75)', 3);
  wallLine(ctx, B, R, Bu, Ru, 0.92, 0, 0.92, 1, 'rgba(118, 76, 43, 0.65)', 3);
  wallLine(ctx, L, B, Lu, Bu, 0, 0.93, 1, 0.93, 'rgba(118, 76, 43, 0.7)', 3);
  wallLine(ctx, B, R, Bu, Ru, 0, 0.93, 1, 0.93, 'rgba(118, 76, 43, 0.6)', 3);

  drawWindow(ctx, frame, 'left', 0.25, 0.56, 0.38, 0.68, '#8f5b37');
  drawWindow(ctx, frame, 'right', 0.69, 0.9, 0.4, 0.7, '#8f5b37');
  // Flower box under the sunny window.
  wallQuad(ctx, B, R, Bu, Ru, 0.68, 0.91, 0.31, 0.38, '#7d5a3c', '#5e3e26', 1.5);
  for (let i = 0; i < 4; i += 1) {
    const p = wallPoint(B, R, Bu, Ru, 0.71 + i * 0.055, 0.41);
    ctx.fillStyle = i % 2 === 0 ? '#ff9a9a' : '#ffd56b';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5e9b48';
    ctx.beginPath();
    ctx.ellipse(p.x + 2, p.y + 2.5, 3.2, 1.4, -0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  drawDoor(ctx, frame, 'right', 0.32, 0.56, 0, 0.56, '#7f4d2c', '#5f3a21');

  // Porch step.
  fillPoly(
    ctx,
    [
      { x: 176, y: 239 },
      { x: 209, y: 249 },
      { x: 204, y: 262 },
      { x: 169, y: 251 },
    ],
    'rgba(120, 91, 58, 0.95)',
  );

  drawRoof(
    ctx,
    spec,
    { left: '#b44d38', right: '#dc6a4c', ridge: '#f0946d', trim: '#7a3326' },
    (apex) => {
      // Small finial on the roof peak.
      ctx.strokeStyle = '#7a3326';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(apex.x, apex.y + 4);
      ctx.lineTo(apex.x, apex.y - 10);
      ctx.stroke();
      ctx.fillStyle = '#ffd67a';
      ctx.beginPath();
      ctx.arc(apex.x, apex.y - 11, 3.2, 0, Math.PI * 2);
      ctx.fill();
      // Brick chimney rising from the right roof slope.
      const chimneyX = apex.x + 42;
      const chimneyY = apex.y + 50;
      fillPoly(
        ctx,
        [
          { x: chimneyX - 10, y: chimneyY },
          { x: chimneyX + 10, y: chimneyY },
          { x: chimneyX + 10, y: chimneyY - 30 },
          { x: chimneyX - 10, y: chimneyY - 30 },
        ],
        '#9e5f44',
      );
      fillPoly(
        ctx,
        [
          { x: chimneyX - 10, y: chimneyY - 30 },
          { x: chimneyX + 10, y: chimneyY - 30 },
          { x: chimneyX + 4, y: chimneyY - 38 },
          { x: chimneyX - 8, y: chimneyY - 38 },
        ],
        '#c17b5a',
      );
      roundedRectPath(ctx, chimneyX - 12, chimneyY - 42, 24, 7, 3);
      ctx.fillStyle = '#6f4334';
      ctx.fill();
      // A puff of cozy smoke.
      ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
      ctx.beginPath();
      ctx.arc(chimneyX + 2, chimneyY - 52, 5, 0, Math.PI * 2);
      ctx.arc(chimneyX + 9, chimneyY - 60, 6.5, 0, Math.PI * 2);
      ctx.fill();
    },
  );
}

function drawBarn(ctx: CanvasRenderingContext2D): void {
  const spec = BUILDING_ART.barn;
  const frame = drawWallShell(ctx, spec, {
    leftTop: '#b23c32',
    leftBottom: '#8c2d28',
    rightTop: '#cf4d3d',
    rightBottom: '#a5382e',
    trim: '#f6e9cd',
    foundation: '#665b4a',
  });
  const { L, B, R, Lu, Bu, Ru } = frame;

  // Painted plank lines.
  for (const t of [0.22, 0.44, 0.66, 0.86]) {
    wallLine(ctx, L, B, Lu, Bu, 0, t, 1, t, 'rgba(76, 25, 22, 0.28)', 1.8);
    wallLine(ctx, B, R, Bu, Ru, 0, t, 1, t, 'rgba(76, 25, 22, 0.24)', 1.8);
  }
  // White corner posts.
  wallLine(ctx, L, B, Lu, Bu, 0.06, 0, 0.06, 1, '#f6e9cd', 4);
  wallLine(ctx, B, R, Bu, Ru, 0.94, 0, 0.94, 1, '#f6e9cd', 4);

  // Big double doors with the classic white X.
  const doorU0 = 0.2;
  const doorU1 = 0.7;
  const doorV1 = 0.64;
  wallQuad(ctx, B, R, Bu, Ru, doorU0, doorU1, 0, doorV1, '#74261f', '#f6e9cd', 3.5);
  wallLine(ctx, B, R, Bu, Ru, doorU0, 0, doorU1, doorV1, '#f6e9cd', 3.5);
  wallLine(ctx, B, R, Bu, Ru, doorU0, doorV1, doorU1, 0, '#f6e9cd', 3.5);
  wallLine(ctx, B, R, Bu, Ru, (doorU0 + doorU1) / 2, 0, (doorU0 + doorU1) / 2, doorV1, '#f6e9cd', 2.5);

  // Hayloft window above the door.
  drawWindow(ctx, frame, 'right', 0.36, 0.54, 0.75, 0.96, '#f6e9cd');

  // Side window and a little hay bale.
  drawWindow(ctx, frame, 'left', 0.34, 0.58, 0.45, 0.73, '#f6e9cd');
  roundedRectPath(ctx, 58, 238, 34, 18, 5);
  ctx.fillStyle = '#d8ad55';
  ctx.fill();
  ctx.strokeStyle = '#9d7630';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 241, 183, 0.6)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.moveTo(65 + i * 7, 240);
    ctx.lineTo(69 + i * 7, 254);
    ctx.stroke();
  }

  drawRoof(
    ctx,
    spec,
    { left: '#4f5b6c', right: '#75859a', ridge: '#9eafc1', trim: '#36404d' },
    (apex) => {
      // Cupola with a tiny weather vane.
      const cw = 22;
      const ch = 23;
      fillPoly(
        ctx,
        [
          { x: apex.x - cw, y: apex.y + 7 },
          { x: apex.x + cw, y: apex.y + 7 },
          { x: apex.x + cw, y: apex.y - ch + 7 },
          { x: apex.x - cw, y: apex.y - ch + 7 },
        ],
        '#a4322d',
      );
      fillPoly(
        ctx,
        [
          { x: apex.x - cw - 5, y: apex.y - ch + 7 },
          { x: apex.x + cw + 5, y: apex.y - ch + 7 },
          { x: apex.x, y: apex.y - ch - 16 },
        ],
        '#5c6d82',
      );
      ctx.strokeStyle = '#f1e6cd';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(apex.x, apex.y - ch - 16);
      ctx.lineTo(apex.x, apex.y - ch - 33);
      ctx.stroke();
      ctx.fillStyle = '#ffd67a';
      ctx.beginPath();
      ctx.moveTo(apex.x, apex.y - ch - 33);
      ctx.lineTo(apex.x + 11, apex.y - ch - 28);
      ctx.lineTo(apex.x, apex.y - ch - 23);
      ctx.closePath();
      ctx.fill();
    },
  );
}

function drawWarehouse(ctx: CanvasRenderingContext2D): void {
  const spec = BUILDING_ART.warehouse;
  const frame = drawWallShell(ctx, spec, {
    leftTop: '#cb9254',
    leftBottom: '#a2703a',
    rightTop: '#e7b26d',
    rightBottom: '#bb874c',
    trim: '#6f4729',
    foundation: '#655845',
  });
  const { L, B, R, Lu, Bu, Ru } = frame;

  // Horizontal timber siding.
  for (const t of [0.2, 0.4, 0.6, 0.8]) {
    wallLine(ctx, L, B, Lu, Bu, 0, t, 1, t, 'rgba(88, 55, 29, 0.28)', 1.6);
    wallLine(ctx, B, R, Bu, Ru, 0, t, 1, t, 'rgba(88, 55, 29, 0.24)', 1.6);
  }
  // Big sliding cargo door.
  const doorU0 = 0.2;
  const doorU1 = 0.76;
  const doorV1 = 0.7;
  wallQuad(ctx, B, R, Bu, Ru, doorU0, doorU1, 0, doorV1, '#5c442c', '#edc07d', 3.5);
  for (let i = 1; i <= 4; i += 1) {
    const u = lerp(doorU0, doorU1, i / 5);
    wallLine(ctx, B, R, Bu, Ru, u, 0.04, u, doorV1 - 0.04, 'rgba(28, 20, 13, 0.34)', 2);
  }
  wallLine(ctx, B, R, Bu, Ru, doorU0, 0.86, doorU1, 0.86, '#edc07d', 3);

  // Side loading window and a small glowing lamp.
  drawWindow(ctx, frame, 'left', 0.3, 0.56, 0.46, 0.72, '#6f4729');
  const lamp = wallPoint(L, B, Lu, Bu, 0.78, 0.78);
  ctx.fillStyle = 'rgba(255, 226, 143, 0.28)';
  ctx.beginPath();
  ctx.arc(lamp.x, lamp.y, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath();
  ctx.arc(lamp.x, lamp.y, 3.4, 0, Math.PI * 2);
  ctx.fill();

  // Wooden crates stacked by the loading door.
  drawCrate(ctx, 102, 270, 17, ['#e6b575', '#b98348', '#cf995a']);
  drawCrate(ctx, 82, 260, 14, ['#d8a463', '#a8743d', '#c18b50']);
  drawCrate(ctx, 100, 258, 12, ['#f0c588', '#c38d51', '#d9a365']);

  drawRoof(
    ctx,
    spec,
    { left: '#346270', right: '#4f8796', ridge: '#7fb3bf', trim: '#223f49' },
    (apex) => {
      // Roof vent with a warm glint.
      roundedRectPath(ctx, apex.x - 16, apex.y + 36, 32, 14, 5);
      ctx.fillStyle = '#274c59';
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 214, 122, 0.8)';
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        ctx.arc(apex.x - 8 + i * 8, apex.y + 43, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#88c2ce';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(apex.x, apex.y + 4);
      ctx.lineTo(apex.x, apex.y - 7);
      ctx.stroke();
    },
  );
}

function drawCoop(ctx: CanvasRenderingContext2D): void {
  const spec = BUILDING_ART.coop;
  const frame = drawWallShell(ctx, spec, {
    leftTop: '#d39a60',
    leftBottom: '#aa7541',
    rightTop: '#edb77a',
    rightBottom: '#c48d52',
    trim: '#7a4b2b',
    foundation: '#69563f',
  });
  const { L, B, R, Lu, Bu, Ru } = frame;

  // Wire-mesh window on the shaded wall.
  const a = L;
  const b = B;
  wallQuad(ctx, a, b, Lu, Bu, 0.24, 0.58, 0.4, 0.74, '#4d3a26', '#f1d09a', 2.8);
  wallLine(ctx, a, b, Lu, Bu, 0.41, 0.4, 0.41, 0.74, 'rgba(243, 215, 170, 0.7)', 1.4);
  for (let i = 1; i <= 3; i += 1) {
    wallLine(ctx, a, b, Lu, Bu, 0.24, 0.4 + i * 0.085, 0.58, 0.4 + i * 0.085, 'rgba(243, 215, 170, 0.58)', 1.2);
  }
  drawDoor(ctx, frame, 'right', 0.32, 0.54, 0.02, 0.62, '#6d4428', '#4a2c19');
  // Chicken ramp.
  fillPoly(
    ctx,
    [
      { x: 182, y: 242 },
      { x: 202, y: 249 },
      { x: 227, y: 261 },
      { x: 208, y: 254 },
    ],
    '#c3955f',
  );
  ctx.strokeStyle = 'rgba(92, 58, 31, 0.6)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.moveTo(190 + i * 8, 247 + i * 4.8);
    ctx.lineTo(200 + i * 8, 251 + i * 4.8);
    ctx.stroke();
  }

  // Tiny hens pecking around the coop.
  const chicks: Array<[number, number, number, number]> = [
    [82, 264, 5.2, 4.3],
    [96, 273, 4.6, 3.9],
    [242, 258, 5.0, 4.2],
  ];
  for (const [x, y, rx, ry] of chicks) {
    ctx.fillStyle = 'rgba(38, 30, 18, 0.22)';
    ctx.beginPath();
    ctx.ellipse(x, y + 4, rx + 1.5, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff0bc';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd15c';
    ctx.beginPath();
    ctx.arc(x + rx * 0.7, y - ry * 0.78, ry * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff9b4a';
    ctx.beginPath();
    ctx.moveTo(x + rx * 1.4, y - ry * 0.72);
    ctx.lineTo(x + rx * 1.78, y - ry * 0.55);
    ctx.lineTo(x + rx * 1.35, y - ry * 0.38);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#3c2a1e';
    ctx.beginPath();
    ctx.arc(x + rx * 0.86, y - ry * 0.92, 0.95, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e5685d';
    ctx.beginPath();
    ctx.arc(x + rx * 0.66, y - ry * 1.28, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  drawRoof(
    ctx,
    spec,
    { left: '#b98a42', right: '#e5bc6a', ridge: '#f8dc95', trim: '#7f5d2e' },
    (apex) => {
      // Straw bundle and a little heart-shaped weather vane.
      ctx.strokeStyle = '#6a4a28';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(apex.x, apex.y + 2);
      ctx.lineTo(apex.x, apex.y - 9);
      ctx.stroke();
      ctx.fillStyle = '#fff0be';
      ctx.beginPath();
      ctx.arc(apex.x, apex.y - 13, 4, 0, Math.PI * 2);
      ctx.fill();
    },
  );
}

function drawConstruction(ctx: CanvasRenderingContext2D): void {
  const spec = BUILDING_ART.construction;
  const cx = OBJECT_CENTER_X;
  const by = BUILDING_BASE_Y;
  const { rx, ry, wallH } = spec;

  shadowEllipse(ctx, cx, by + 10, rx * 1.35, ry * 1.1, 0.26);
  // Dirt pad and stone foundation.
  diamondPath(ctx, cx, by + 2, rx + 10, ry + 5);
  ctx.fillStyle = '#94703f';
  ctx.fill();
  diamondPath(ctx, cx, by + 1, rx + 2, ry + 1);
  ctx.fillStyle = '#7f5a31';
  ctx.fill();
  diamondPath(ctx, cx, by - 2, rx - 8, ry - 4);
  ctx.fillStyle = '#b08a54';
  ctx.fill();

  // Post positions around the inset base diamond.
  const inset = 0.78;
  const base = {
    L: { x: cx - rx * inset, y: by },
    B: { x: cx, y: by + ry * inset },
    R: { x: cx + rx * inset, y: by },
    T: { x: cx, y: by - ry * inset },
  };
  const top = {
    L: { x: base.L.x, y: base.L.y - wallH },
    B: { x: base.B.x, y: base.B.y - wallH },
    R: { x: base.R.x, y: base.R.y - wallH },
    T: { x: base.T.x, y: base.T.y - wallH },
  };

  const drawPost = (p: Point, topPoint: Point): void => {
    fillPoly(
      ctx,
      [
        { x: p.x - 5, y: p.y - 2 },
        { x: p.x, y: p.y + 2 },
        { x: p.x, y: topPoint.y },
        { x: p.x - 5, y: topPoint.y + 3 },
      ],
      '#8a5b31',
    );
    fillPoly(
      ctx,
      [
        { x: p.x, y: p.y + 2 },
        { x: p.x + 5, y: p.y - 2 },
        { x: p.x + 5, y: topPoint.y + 3 },
        { x: p.x, y: topPoint.y },
      ],
      '#b98045',
    );
    ctx.fillStyle = '#d59b59';
    diamondPath(ctx, p.x, topPoint.y + 1, 6, 3);
    ctx.fill();
  };

  // Back posts first, then the front pair.
  drawPost(base.T, top.T);
  drawPost(base.L, top.L);
  drawPost(base.R, top.R);
  drawPost(base.B, top.B);

  // Top beams.
  ctx.strokeStyle = '#764b28';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(top.T.x, top.T.y);
  ctx.lineTo(top.L.x, top.L.y);
  ctx.lineTo(top.B.x, top.B.y);
  ctx.lineTo(top.R.x, top.R.y);
  ctx.lineTo(top.T.x, top.T.y);
  ctx.stroke();
  ctx.strokeStyle = '#c18a4d';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(top.T.x, top.T.y - 2);
  ctx.lineTo(top.L.x, top.L.y - 2);
  ctx.lineTo(top.B.x, top.B.y - 2);
  ctx.lineTo(top.R.x, top.R.y - 2);
  ctx.stroke();
  // Cross brace.
  ctx.strokeStyle = '#916036';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(top.L.x, top.L.y);
  ctx.lineTo(top.B.x, top.B.y + 30);
  ctx.stroke();

  // Stacked lumber.
  for (let i = 0; i < 3; i += 1) {
    const x = 72 + i * 5;
    const y = 266 - i * 6;
    roundedRectPath(ctx, x, y, 46, 8, 3);
    ctx.fillStyle = i % 2 === 0 ? '#d4a262' : '#c08c50';
    ctx.fill();
    ctx.strokeStyle = 'rgba(92, 58, 31, 0.5)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  // Stone pile and a bucket.
  for (let i = 0; i < 4; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#a8a093' : '#8e877b';
    ctx.beginPath();
    ctx.ellipse(234 + (i % 2) * 14, 263 - i * 4, 10, 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#6d8791';
  roundedRectPath(ctx, 126, 260, 15, 16, 3);
  ctx.fill();
  ctx.strokeStyle = '#e8d6a8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(133.5, 260, 7, Math.PI, Math.PI * 2);
  ctx.stroke();
}

function drawFeedMill(ctx: CanvasRenderingContext2D): void {
  const spec = BUILDING_ART.feed_mill;
  const frame = drawWallShell(ctx, spec, {
    leftTop: '#dfceb0',
    leftBottom: '#bca583',
    rightTop: '#f5e7cc',
    rightBottom: '#d8c19f',
    trim: '#6f4b2d',
    foundation: '#665a49',
  });
  const { L, B, R, Lu, Bu, Ru } = frame;

  // Industrial timber banding and plank lines.
  for (const t of [0.24, 0.48, 0.72]) {
    wallLine(ctx, L, B, Lu, Bu, 0, t, 1, t, 'rgba(92, 63, 36, 0.26)', 1.8);
    wallLine(ctx, B, R, Bu, Ru, 0, t, 1, t, 'rgba(92, 63, 36, 0.22)', 1.8);
  }
  wallLine(ctx, L, B, Lu, Bu, 0.07, 0, 0.07, 1, '#6f4b2d', 3.5);
  wallLine(ctx, B, R, Bu, Ru, 0.93, 0, 0.93, 1, '#6f4b2d', 3.5);

  // Loading door with a grain chute above it.
  wallQuad(ctx, B, R, Bu, Ru, 0.22, 0.7, 0, 0.58, '#5c442f', '#edd0a0', 3.2);
  wallLine(ctx, B, R, Bu, Ru, 0.46, 0, 0.46, 0.58, '#edd0a0', 2.4);
  wallQuad(ctx, B, R, Bu, Ru, 0.32, 0.6, 0.63, 0.78, '#80603f', '#e7c58f', 2.4);
  wallLine(ctx, B, R, Bu, Ru, 0.46, 0.63, 0.46, 0.78, '#e7c58f', 1.8);

  // Side window with a pale working glow.
  drawWindow(ctx, frame, 'left', 0.28, 0.54, 0.44, 0.7, '#6f4b2d');

  // Stacked grain sacks outside the mill.
  const sacks: Array<[number, number, number, number]> = [
    [75, 264, 23, 13],
    [99, 269, 21, 12],
    [86, 252, 20, 11],
    [221, 264, 20, 11],
  ];
  for (const [x, y, w, h] of sacks) {
    ctx.fillStyle = 'rgba(30, 24, 16, 0.2)';
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h + 2, w / 2 + 1, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    roundedRectPath(ctx, x, y, w, h, 5);
    const sack = ctx.createLinearGradient(0, y, 0, y + h);
    sack.addColorStop(0, '#f0deb9');
    sack.addColorStop(1, '#c9ad81');
    ctx.fillStyle = sack;
    ctx.fill();
    ctx.strokeStyle = 'rgba(104, 75, 44, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(112, 80, 46, 0.5)';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.35, y + 2);
    ctx.lineTo(x + w * 0.6, y + h - 2);
    ctx.stroke();
  }

  drawRoof(
    ctx,
    spec,
    { left: '#3e5c68', right: '#5d8491', ridge: '#97bbc4', trim: '#223d47' },
    (apex) => {
      // Brick smokestack with a cap and a warm smoke plume.
      const stackX = apex.x + 46;
      const stackY = apex.y + 62;
      fillPoly(
        ctx,
        [
          { x: stackX - 11, y: stackY },
          { x: stackX + 11, y: stackY },
          { x: stackX + 11, y: stackY - 50 },
          { x: stackX - 11, y: stackY - 50 },
        ],
        '#8f5a43',
      );
      fillPoly(
        ctx,
        [
          { x: stackX - 11, y: stackY - 50 },
          { x: stackX + 11, y: stackY - 50 },
          { x: stackX + 5, y: stackY - 58 },
          { x: stackX - 7, y: stackY - 58 },
        ],
        '#bd7c5d',
      );
      roundedRectPath(ctx, stackX - 14, stackY - 64, 28, 7, 3);
      ctx.fillStyle = '#613e34';
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.beginPath();
      ctx.arc(stackX + 3, stackY - 75, 6, 0, Math.PI * 2);
      ctx.arc(stackX + 12, stackY - 84, 7.5, 0, Math.PI * 2);
      ctx.fill();
      // Small hopper vent on the roof.
      fillPoly(
        ctx,
        [
          { x: apex.x - 20, y: apex.y + 34 },
          { x: apex.x + 8, y: apex.y + 34 },
          { x: apex.x + 1, y: apex.y + 48 },
          { x: apex.x - 24, y: apex.y + 48 },
        ],
        '#456b78',
      );
      strokePoly(
        ctx,
        [
          { x: apex.x - 20, y: apex.y + 34 },
          { x: apex.x + 8, y: apex.y + 34 },
          { x: apex.x + 1, y: apex.y + 48 },
          { x: apex.x - 24, y: apex.y + 48 },
        ],
        '#1f3943',
        2,
      );
    },
  );
}

// ---------------------------------------------------------------------------
// Trees and ready badge
// ---------------------------------------------------------------------------

function drawRoundTree(ctx: CanvasRenderingContext2D, variant: number): void {
  const cx = TREE_TEX_W / 2;
  const baseY = TREE_BASE_Y;
  shadowEllipse(ctx, cx, baseY + 2, 42, 15, 0.32);

  // Curving trunk.
  const trunk = ctx.createLinearGradient(cx - 8, 0, cx + 8, 0);
  trunk.addColorStop(0, '#5e3d25');
  trunk.addColorStop(0.5, '#8e5a34');
  trunk.addColorStop(1, '#6b4529');
  ctx.strokeStyle = trunk;
  ctx.lineCap = 'round';
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(cx - 3, baseY);
  ctx.quadraticCurveTo(cx - 9, baseY - 35, cx + 2, baseY - 62);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 214, 156, 0.2)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 6, baseY - 4);
  ctx.quadraticCurveTo(cx - 11, baseY - 34, cx, baseY - 58);
  ctx.stroke();
  // Roots.
  ctx.strokeStyle = '#684327';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(cx - 3, baseY);
  ctx.lineTo(cx - 18, baseY + 3);
  ctx.moveTo(cx - 2, baseY);
  ctx.lineTo(cx + 13, baseY + 4);
  ctx.stroke();

  // Leafy crown made from layered clusters.
  const clusters: Array<[number, number, number, string]> = variant === 0
    ? [
        [cx - 26, baseY - 78, 31, '#2f6d3a'],
        [cx + 27, baseY - 76, 30, '#2c6637'],
        [cx, baseY - 66, 36, '#35753f'],
        [cx - 12, baseY - 98, 27, '#3e8447'],
        [cx + 15, baseY - 100, 25, '#418a4a'],
        [cx, baseY - 114, 24, '#5b9f52'],
        [cx - 8, baseY - 102, 12, '#7dbb61'],
      ]
    : [
        [cx - 28, baseY - 72, 30, '#35693c'],
        [cx + 25, baseY - 82, 32, '#2e6338'],
        [cx, baseY - 74, 38, '#3b7741'],
        [cx - 16, baseY - 100, 26, '#4a8b4b'],
        [cx + 12, baseY - 104, 28, '#4b904d'],
        [cx + 2, baseY - 118, 22, '#6aa957'],
        [cx + 12, baseY - 108, 10, '#8cc76c'],
      ];
  for (const [x, y, r, color] of clusters) {
    const gradient = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, 2, x, y, r);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'rgba(22, 56, 29, 0.9)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Dappled leaf highlights.
  for (let i = 0; i < 20; i += 1) {
    const px = cx - 42 + hash2d(i, variant + 3, 901) * 84;
    const py = baseY - 130 + hash2d(i, variant + 5, 907) * 68;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(178, 227, 123, 0.42)' : 'rgba(28, 73, 37, 0.3)';
    ctx.beginPath();
    ctx.ellipse(px, py, 5 + (i % 3) * 2, 3, (i % 5) * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (variant === 1) {
    // A few rosy apples peeking through the leaves.
    for (const [ax, ay] of [[cx - 22, baseY - 86], [cx + 18, baseY - 92], [cx + 4, baseY - 72]] as Array<[number, number]>) {
      ctx.fillStyle = '#e86555';
      ctx.beginPath();
      ctx.arc(ax, ay, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 212, 174, 0.8)';
      ctx.beginPath();
      ctx.arc(ax - 1.3, ay - 1.3, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawPineTree(ctx: CanvasRenderingContext2D, variant: number): void {
  const cx = TREE_TEX_W / 2;
  const baseY = TREE_BASE_Y;
  shadowEllipse(ctx, cx, baseY + 2, 35, 12, 0.3);
  ctx.strokeStyle = '#5a3d28';
  ctx.lineCap = 'round';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(cx, baseY);
  ctx.lineTo(cx + (variant === 0 ? 2 : -2), baseY - 50);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 220, 168, 0.2)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 2, baseY - 5);
  ctx.lineTo(cx + (variant === 0 ? 0 : -4), baseY - 45);
  ctx.stroke();

  const layers: Array<{ y: number; half: number; height: number; color: string }> = [
    { y: baseY - 32, half: 35, height: 37, color: '#2e623d' },
    { y: baseY - 58, half: 29, height: 34, color: '#336c42' },
    { y: baseY - 82, half: 23, height: 32, color: '#397746' },
    { y: baseY - 104, half: 16, height: 30, color: '#458953' },
  ];
  for (const layer of layers) {
    const gradient = ctx.createLinearGradient(cx - layer.half, 0, cx + layer.half, 0);
    gradient.addColorStop(0, '#255436');
    gradient.addColorStop(0.55, layer.color);
    gradient.addColorStop(1, '#4c9259');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(cx + (variant === 0 ? 2 : -2), layer.y - layer.height);
    ctx.lineTo(cx + layer.half, layer.y);
    ctx.quadraticCurveTo(cx, layer.y + 12, cx - layer.half, layer.y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(172, 223, 149, 0.3)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx + (variant === 0 ? 2 : -2), layer.y - layer.height + 4);
    ctx.lineTo(cx - layer.half + 7, layer.y - 2);
    ctx.stroke();
  }
  for (let i = 0; i < 10; i += 1) {
    const px = cx - 24 + hash2d(i, variant + 7, 1001) * 48;
    const py = baseY - 110 + hash2d(i, variant + 11, 1009) * 65;
    ctx.fillStyle = 'rgba(181, 228, 150, 0.26)';
    ctx.beginPath();
    ctx.arc(px, py, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawReadyBadge(ctx: CanvasRenderingContext2D): void {
  const size = READY_BADGE_SIZE;
  const cx = size / 2;
  const cy = size / 2 - 3;
  // Soft golden halo.
  const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, size / 2);
  halo.addColorStop(0, 'rgba(255, 224, 116, 0.72)');
  halo.addColorStop(0.65, 'rgba(255, 200, 74, 0.22)');
  halo.addColorStop(1, 'rgba(255, 200, 74, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.fill();

  // Speech bubble tail.
  ctx.fillStyle = '#fff5d6';
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy + 19);
  ctx.lineTo(cx, cy + 29);
  ctx.lineTo(cx + 8, cy + 19);
  ctx.closePath();
  ctx.fill();

  const bubble = ctx.createLinearGradient(0, cy - 21, 0, cy + 21);
  bubble.addColorStop(0, '#ffe98e');
  bubble.addColorStop(0.55, '#ffce4d');
  bubble.addColorStop(1, '#e8a527');
  ctx.fillStyle = bubble;
  ctx.beginPath();
  ctx.arc(cx, cy, 21, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fff5d6';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(142, 89, 18, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, 17.5, 0, Math.PI * 2);
  ctx.stroke();

  // A cheerful harvest star in the middle.
  ctx.fillStyle = '#fffdf2';
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? 11 : 4.8;
    const px = cx + Math.cos(angle) * radius;
    const py = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(168, 112, 24, 0.5)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function drawEggBadge(ctx: CanvasRenderingContext2D): void {
  const size = READY_BADGE_SIZE;
  const cx = size / 2;
  const cy = size / 2 - 3;

  const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, size / 2);
  halo.addColorStop(0, 'rgba(255, 228, 150, 0.7)');
  halo.addColorStop(0.65, 'rgba(255, 204, 92, 0.22)');
  halo.addColorStop(1, 'rgba(255, 204, 92, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.fill();

  // Bubble tail.
  ctx.fillStyle = '#fff5dc';
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy + 19);
  ctx.lineTo(cx, cy + 29);
  ctx.lineTo(cx + 8, cy + 19);
  ctx.closePath();
  ctx.fill();

  const bubble = ctx.createLinearGradient(0, cy - 21, 0, cy + 21);
  bubble.addColorStop(0, '#fff1bd');
  bubble.addColorStop(0.55, '#ffd77a');
  bubble.addColorStop(1, '#e9ae3d');
  ctx.fillStyle = bubble;
  ctx.beginPath();
  ctx.arc(cx, cy, 21, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fff5dc';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(142, 89, 18, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, 17.5, 0, Math.PI * 2);
  ctx.stroke();

  // Creamy egg in the middle.
  ctx.fillStyle = 'rgba(124, 82, 30, 0.22)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 3.5, 10.5, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();
  const egg = ctx.createLinearGradient(0, cy - 14, 0, cy + 14);
  egg.addColorStop(0, '#fffdf5');
  egg.addColorStop(0.62, '#fff1d8');
  egg.addColorStop(1, '#e7bf8c');
  ctx.fillStyle = egg;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 14);
  ctx.bezierCurveTo(cx + 9, cy - 14, cx + 14, cy - 4, cx + 13, cy + 3);
  ctx.bezierCurveTo(cx + 12, cy + 10, cx + 6, cy + 14, cx, cy + 14);
  ctx.bezierCurveTo(cx - 6, cy + 14, cx - 12, cy + 10, cx - 13, cy + 3);
  ctx.bezierCurveTo(cx - 14, cy - 4, cx - 9, cy - 14, cx, cy - 14);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(134, 87, 35, 0.45)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx - 3.5, cy - 1.5, 7, Math.PI * 0.85, Math.PI * 1.35);
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Texture generation entry point
// ---------------------------------------------------------------------------

export function generateAllTextures(scene: Phaser.Scene): void {
  TEX.grass.forEach((key, index) => {
    canvasTexture(scene, key, TILE_W, TILE_H, (ctx) => drawGrassTile(ctx, index));
  });
  TEX.water.forEach((key, index) => {
    canvasTexture(scene, key, TILE_W, TILE_H, (ctx) => drawWaterTile(ctx, index));
  });
  TEX.pond.forEach((key, index) => {
    canvasTexture(scene, key, TILE_W, TILE_H, (ctx) => drawPondTile(ctx, index));
  });
  canvasTexture(scene, TEX.road, TILE_W, TILE_H, drawRoadTile);

  canvasTexture(scene, TEX.fieldEmpty, OBJECT_TEX_W, OBJECT_TEX_H, (ctx) => {
    drawFieldTexture(ctx, null, 0);
  });
  for (const cropId of CROP_IDS) {
    for (const stage of [1, 2, 3, 4] as CropStage[]) {
      canvasTexture(scene, TEX.fieldCrop(cropId, stage), OBJECT_TEX_W, OBJECT_TEX_H, (ctx) => {
        drawFieldTexture(ctx, cropId, stage);
      });
    }
  }

  canvasTexture(scene, TEX.building('farmhouse'), OBJECT_TEX_W, OBJECT_TEX_H, drawFarmhouse);
  canvasTexture(scene, TEX.building('barn'), OBJECT_TEX_W, OBJECT_TEX_H, drawBarn);
  canvasTexture(scene, TEX.building('warehouse'), OBJECT_TEX_W, OBJECT_TEX_H, drawWarehouse);
  canvasTexture(scene, TEX.building('feed_mill'), OBJECT_TEX_W, OBJECT_TEX_H, drawFeedMill);
  canvasTexture(scene, TEX.building('coop'), OBJECT_TEX_W, OBJECT_TEX_H, drawCoop);
  canvasTexture(scene, TEX.building('construction'), OBJECT_TEX_W, OBJECT_TEX_H, drawConstruction);

  TEX.trees.round.forEach((key, index) => {
    canvasTexture(scene, key, TREE_TEX_W, TREE_TEX_H, (ctx) => drawRoundTree(ctx, index));
  });
  TEX.trees.pine.forEach((key, index) => {
    canvasTexture(scene, key, TREE_TEX_W, TREE_TEX_H, (ctx) => drawPineTree(ctx, index));
  });

  canvasTexture(scene, TEX.readyBadge, READY_BADGE_SIZE, READY_BADGE_SIZE, drawReadyBadge);
  canvasTexture(scene, TEX.eggBadge, READY_BADGE_SIZE, READY_BADGE_SIZE, drawEggBadge);
}

/** Pick the right field texture for an empty or growing field. */
export function getFieldTextureKey(
  cropId: CropId | null | undefined,
  stage: CropStage | 0,
): string {
  if (!cropId || stage === 0) return TEX.fieldEmpty;
  return TEX.fieldCrop(cropId, stage);
}

/** Ensure every building type has a generated texture; helpful for tests. */
export function getBuildingTextureKey(type: BuildingTypeId): string {
  if (Object.prototype.hasOwnProperty.call(BUILDING_DEFS, type)) return TEX.building(type);
  return TEX.building('farmhouse');
}
