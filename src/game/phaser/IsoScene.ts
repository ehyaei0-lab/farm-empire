import Phaser from 'phaser';
import {
  POND_TILES,
  ROAD_TILES,
  getBuildingDef,
} from '../config/buildings';
import { createCoopState } from '../config/chickens';
import { GAME_CONFIG } from '../config/gameConfig';
import {
  BUILDING_HIT_AREAS,
  OBJECT_CENTER_X,
  OBJECT_CENTER_Y,
  OBJECT_ORIGIN_Y,
  OBJECT_TEX_H,
  OBJECT_TEX_W,
  READY_BADGE_SIZE,
  TEX,
  TREE_BASE_Y,
  TREE_ORIGIN_Y,
  TREE_TEX_H,
  TREE_TEX_W,
  generateAllTextures,
  getFieldTextureKey,
} from './art';
import {
  GRID_H,
  GRID_W,
  HALF_TILE_H,
  HALF_TILE_W,
  TILE_H,
  TILE_W,
  WORLD_BOUNDS,
  buildingDepth,
  footprintCenter,
  footprintPolygon,
  gridToWorld,
  hash2d,
  isIslandLand,
  isWaterTile,
  pointInFootprint,
  tileDepth,
  worldToGrid,
} from '../core/iso';
import type {
  FarmStoreSnapshot,
  GameState,
  GridPoint,
  InteractionMode,
  PlacedBuilding,
} from '../core/types';
import { GameController } from '../state/GameController';
import { canPlaceBuilding } from '../systems/buildings';
import { settleCoopState } from '../systems/chickens';
import { getCropProgress } from '../systems/farming';

interface BuildingView {
  image: Phaser.GameObjects.Image;
  badge: Phaser.GameObjects.Image | null;
  badgeTexture: string | null;
  badgeHomeX: number;
  badgeHomeY: number;
  textureKey: string;
}

interface DragInfo {
  pointerId: number;
  startX: number;
  startY: number;
  startScrollX: number;
  startScrollY: number;
  moved: boolean;
}

const ROAD_SET = new Set<string>(ROAD_TILES.map((tile) => `${tile.x},${tile.y}`));
const POND_SET = new Set<string>(POND_TILES.map((tile) => `${tile.x},${tile.y}`));

const GRID_DEPTH = 3200;
const SELECTION_DEPTH = 3400;
const PREVIEW_DEPTH = 3500;
const GHOST_DEPTH = 3600;
const BADGE_DEPTH = 3000;

/**
 * Phaser rendering and input layer.
 *
 * This scene never owns or mutates game state. It draws from controller
 * snapshots, renders derived crop growth from timestamps and forwards player
 * intents (place, move, select, cancel) back to the controller.
 */
export class IsoScene extends Phaser.Scene {
  private readonly controller: GameController;
  private unsubscribe: (() => void) | null = null;
  private lastSnapshot: FarmStoreSnapshot | null = null;

  private readonly buildingViews = new Map<string, BuildingView>();
  private gridGraphics!: Phaser.GameObjects.Graphics;
  private selectionGraphics!: Phaser.GameObjects.Graphics;
  private previewGraphics!: Phaser.GameObjects.Graphics;
  private ghostImage!: Phaser.GameObjects.Image;

  private hoverTile: GridPoint | null = null;
  private dragInfo: DragInfo | null = null;
  private pinching = false;
  private pinchLastDistance: number | null = null;
  private gestureHadPinch = false;
  private fieldRefreshAccumulator = 0;

  private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
  private keyW?: Phaser.Input.Keyboard.Key;
  private keyA?: Phaser.Input.Keyboard.Key;
  private keyS?: Phaser.Input.Keyboard.Key;
  private keyD?: Phaser.Input.Keyboard.Key;

  constructor(controller: GameController) {
    super({ key: 'FarmEmpireIsoScene' });
    this.controller = controller;
  }

  create(): void {
    generateAllTextures(this);

    const cam = this.cameras.main;
    cam.setBackgroundColor('#1c5260');
    cam.setBounds(WORLD_BOUNDS.x, WORLD_BOUNDS.y, WORLD_BOUNDS.w, WORLD_BOUNDS.h);

    this.createTiles();
    this.createTrees();

    this.gridGraphics = this.add.graphics().setDepth(GRID_DEPTH);
    this.selectionGraphics = this.add.graphics().setDepth(SELECTION_DEPTH);
    this.previewGraphics = this.add.graphics().setDepth(PREVIEW_DEPTH);
    this.ghostImage = this.add
      .image(0, 0, TEX.fieldEmpty)
      .setOrigin(0.5, OBJECT_ORIGIN_Y)
      .setDepth(GHOST_DEPTH)
      .setVisible(false);

    this.setupInput();
    this.setupCameraControls();

    this.unsubscribe = this.controller.subscribe(() => this.onStoreChange());
    this.onStoreChange();

    this.game.canvas.addEventListener('contextmenu', this.preventContextMenu);
    this.scale.on('resize', this.handleResize, this);
    this.events.once('shutdown', this.onShutdown, this);

    this.resetCameraView();
    this.game.canvas.style.cursor = 'grab';
  }

  // -------------------------------------------------------------------------
  // World construction
  // -------------------------------------------------------------------------

  private createTiles(): void {
    for (let y = 0; y < GRID_H; y += 1) {
      for (let x = 0; x < GRID_W; x += 1) {
        const world = gridToWorld(x, y);
        const key = `${x},${y}`;
        const noise = hash2d(x, y, 17);
        let textureKey: string;
        let depth = tileDepth(x, y);

        if (isWaterTile(x, y)) {
          textureKey = TEX.water[noise < 0.5 ? 0 : 1];
        } else if (POND_SET.has(key)) {
          textureKey = TEX.pond[noise < 0.5 ? 0 : 1];
        } else if (ROAD_SET.has(key)) {
          textureKey = TEX.road;
          depth += 0.12;
        } else {
          textureKey = TEX.grass[Math.min(3, Math.floor(hash2d(x, y, 23) * 4))];
        }

        this.add
          .image(world.x, world.y, textureKey)
          .setOrigin(0.5, 0.5)
          .setDepth(depth);
      }
    }
  }

  private createTrees(): void {
    // Trees are deterministic scenery outside the farm boundary. They are never
    // saved, so the map stays light and scenery can evolve without migrations.
    const seed = 911 + (this.controller.getSnapshot().game.worldSeed % 100000);
    for (let y = 0; y < GRID_H; y += 1) {
      for (let x = 0; x < GRID_W; x += 1) {
        if (!isIslandLand(x, y)) continue;
        const key = `${x},${y}`;
        if (POND_SET.has(key) || ROAD_SET.has(key)) continue;
        if (this.isOwnedCell(x, y)) continue;
        const noise = hash2d(x, y, seed);
        if (noise < 0.865) continue;
        // Leave a small breathing strip around the farm boundary.
        if (this.isAdjacentToOwned(x, y)) continue;

        const variant = hash2d(x, y, seed + 31);
        let textureKey: string;
        let scale: number;
        if (variant < 0.5) {
          textureKey = TEX.trees.round[variant < 0.25 ? 0 : 1];
          scale = 0.78 + hash2d(x, y, seed + 41) * 0.38;
        } else {
          textureKey = TEX.trees.pine[variant < 0.75 ? 0 : 1];
          scale = 0.82 + hash2d(x, y, seed + 43) * 0.34;
        }
        const world = gridToWorld(x, y);
        const jitterX = (hash2d(x, y, seed + 51) - 0.5) * 18;
        const jitterY = (hash2d(x, y, seed + 53) - 0.5) * 10;
        this.add
          .image(world.x + jitterX, world.y + 3 + jitterY, textureKey)
          .setOrigin(0.5, TREE_ORIGIN_Y)
          .setScale(scale)
          .setDepth(tileDepth(x, y) + 0.34);
      }
    }
  }

  private isOwnedCell(x: number, y: number): boolean {
    return this.controller
      .getSnapshot()
      .game.ownedRects.some(
        (rect) => x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h,
      );
  }

  private isAdjacentToOwned(x: number, y: number): boolean {
    const rects = this.controller.getSnapshot().game.ownedRects;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as Array<[number, number]>) {
      const nx = x + dx;
      const ny = y + dy;
      if (rects.some((rect) => nx >= rect.x && nx < rect.x + rect.w && ny >= rect.y && ny < rect.y + rect.h)) {
        return true;
      }
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // Store synchronisation
  // -------------------------------------------------------------------------

  private onStoreChange(): void {
    const snapshot = this.controller.getSnapshot();
    const previous = this.lastSnapshot;
    this.lastSnapshot = snapshot;

    const gameChanged = !previous || previous.game !== snapshot.game;
    const modeChanged = !previous || previous.mode !== snapshot.mode;
    const selectionChanged = !previous || previous.selectedBuildingId !== snapshot.selectedBuildingId;
    const gridSettingChanged = !previous || previous.game.settings.showGrid !== snapshot.game.settings.showGrid;
    const focusChanged = !previous || previous.cameraFocusNonce !== snapshot.cameraFocusNonce;

    if (focusChanged) this.resetCameraView();
    if (modeChanged) {
      this.hoverTile = null;
      this.gestureHadPinch = false;
      this.dragInfo = null;
      this.pinching = false;
      this.pinchLastDistance = null;
    }
    if (gameChanged) {
      this.syncWorld(snapshot.game);
    }
    if (gameChanged || modeChanged) {
      this.applyMovingVisibility(snapshot.game, snapshot.mode);
    }
    if (gameChanged || modeChanged || selectionChanged || gridSettingChanged) {
      this.drawGrid(snapshot);
      this.drawSelection(snapshot);
      this.updatePlacementPreview(snapshot);
    }
    this.updateCursor(snapshot);
  }

  private syncWorld(state: GameState): void {
    const liveIds = new Set(state.buildings.map((building) => building.id));
    for (const [id, view] of this.buildingViews) {
      if (!liveIds.has(id)) {
        if (view.badge) {
          this.tweens.killTweensOf(view.badge);
          view.badge.destroy();
        }
        view.image.destroy();
        this.buildingViews.delete(id);
      }
    }

    const now = Date.now();
    for (const building of state.buildings) {
      const def = getBuildingDef(building.type);
      if (!def) continue;
      const center = footprintCenter(building.x, building.y, def.footprint.w, def.footprint.h);
      let view = this.buildingViews.get(building.id);
      if (!view) {
        const initialKey =
          building.type === 'field'
            ? getFieldTextureKey(building.crop?.cropId, getCropProgress(building.crop, now)?.stage ?? 0)
            : TEX.building(building.type);
        const image = this.add
          .image(center.x, center.y, initialKey)
          .setOrigin(0.5, OBJECT_ORIGIN_Y);
        view = {
          image,
          badge: null,
          badgeTexture: null,
          badgeHomeX: 0,
          badgeHomeY: 0,
          textureKey: initialKey,
        };
        this.buildingViews.set(building.id, view);
      }

      view.image.setPosition(center.x, center.y);
      view.image.setDepth(buildingDepth(building.x, building.y, def.footprint.w, def.footprint.h));

      if (building.type === 'field') {
        this.refreshFieldView(building, view, now);
      } else {
        const key = TEX.building(building.type);
        if (view.textureKey !== key) {
          view.image.setTexture(key);
          view.textureKey = key;
        }
        if (building.type === 'coop') {
          this.refreshCoopView(building, view, now);
        } else {
          this.syncBadge(view, false, center.x, center.y, false);
        }
      }
    }
  }

  private refreshFieldView(building: PlacedBuilding, view: BuildingView, now: number): void {
    const progress = getCropProgress(building.crop, now);
    const stage = progress?.stage ?? 0;
    const key = getFieldTextureKey(building.crop?.cropId, stage);
    if (view.textureKey !== key) {
      view.image.setTexture(key);
      view.textureKey = key;
    }
    const mode = this.controller.getSnapshot().mode;
    const moving = mode.kind === 'placing' && mode.movingId === building.id;
    this.syncBadge(view, Boolean(progress?.ready), view.image.x, view.image.y, moving);
  }

  private refreshCoopView(building: PlacedBuilding, view: BuildingView, now: number): void {
    const coop = settleCoopState(
      building.chickenCoop ?? createCoopState(now),
      now,
    );
    const mode = this.controller.getSnapshot().mode;
    const moving = mode.kind === 'placing' && mode.movingId === building.id;
    this.syncBadge(
      view,
      coop.pendingEggs > 0,
      view.image.x,
      view.image.y,
      moving,
      TEX.eggBadge,
    );
  }

  private syncBadge(
    view: BuildingView,
    ready: boolean,
    baseX: number,
    baseY: number,
    moving: boolean,
    textureKey: string = TEX.readyBadge,
  ): void {
    if (!ready) {
      if (view.badge) {
        this.tweens.killTweensOf(view.badge);
        view.badge.destroy();
        view.badge = null;
        view.badgeTexture = null;
      }
      return;
    }

    const homeY = baseY - 92;
    if (!view.badge) {
      const badge = this.add
        .image(baseX, homeY, textureKey)
        .setOrigin(0.5, 0.85)
        .setDepth(BADGE_DEPTH);
      this.tweens.add({
        targets: badge,
        y: homeY - 8,
        duration: 680,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
      view.badge = badge;
      view.badgeTexture = textureKey;
      view.badgeHomeX = baseX;
      view.badgeHomeY = homeY;
    } else {
      const badge = view.badge;
      if (view.badgeTexture !== textureKey) {
        badge.setTexture(textureKey);
        view.badgeTexture = textureKey;
      }
      if (view.badgeHomeX !== baseX || view.badgeHomeY !== homeY) {
        this.tweens.killTweensOf(badge);
        badge.setPosition(baseX, homeY);
        this.tweens.add({
          targets: badge,
          y: homeY - 8,
          duration: 680,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
        view.badgeHomeX = baseX;
        view.badgeHomeY = homeY;
      }
    }
    view.badge?.setVisible(!moving);
  }

  private applyMovingVisibility(state: GameState, mode: InteractionMode): void {
    const movingId = mode.kind === 'placing' ? mode.movingId : null;
    for (const building of state.buildings) {
      const view = this.buildingViews.get(building.id);
      if (!view) continue;
      const isMoving = movingId === building.id;
      view.image.setVisible(!isMoving);
      if (view.badge) view.badge.setVisible(!isMoving);
    }
  }

  // -------------------------------------------------------------------------
  // Overlays: grid, selection, placement ghost
  // -------------------------------------------------------------------------

  private drawGrid(snapshot: FarmStoreSnapshot): void {
    const graphics = this.gridGraphics;
    graphics.clear();
    const placing = snapshot.mode.kind === 'placing';
    if (!snapshot.game.settings.showGrid && !placing) return;

    for (let y = 0; y < GRID_H; y += 1) {
      for (let x = 0; x < GRID_W; x += 1) {
        if (!isIslandLand(x, y)) continue;
        const owned = this.isOwnedInState(snapshot.game, x, y);
        const world = gridToWorld(x, y);
        graphics.lineStyle(1.3, 0xffffff, owned ? 0.22 : 0.075);
        graphics.beginPath();
        graphics.moveTo(world.x, world.y - HALF_TILE_H);
        graphics.lineTo(world.x + HALF_TILE_W, world.y);
        graphics.lineTo(world.x, world.y + HALF_TILE_H);
        graphics.lineTo(world.x - HALF_TILE_W, world.y);
        graphics.closePath();
        graphics.strokePath();
      }
    }
  }

  private isOwnedInState(state: GameState, x: number, y: number): boolean {
    return state.ownedRects.some(
      (rect) => x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h,
    );
  }

  private drawSelection(snapshot: FarmStoreSnapshot): void {
    const graphics = this.selectionGraphics;
    graphics.clear();
    if (snapshot.mode.kind !== 'idle' || !snapshot.selectedBuildingId) return;
    const building = snapshot.game.buildings.find(
      (item) => item.id === snapshot.selectedBuildingId,
    );
    if (!building) return;
    const def = getBuildingDef(building.type);
    if (!def) return;
    const points = footprintPolygon(building.x, building.y, def.footprint.w, def.footprint.h);
    graphics.fillStyle(0xffd166, 0.16);
    graphics.fillPoints(points, true, true);
    graphics.lineStyle(3, 0xffdc7a, 0.95);
    graphics.strokePoints(points, true, true);
    // Subtle inner tile markers.
    for (let ty = building.y; ty < building.y + def.footprint.h; ty += 1) {
      for (let tx = building.x; tx < building.x + def.footprint.w; tx += 1) {
        const world = gridToWorld(tx, ty);
        graphics.lineStyle(1.2, 0xfff1c1, 0.42);
        graphics.beginPath();
        graphics.moveTo(world.x, world.y - HALF_TILE_H + 3);
        graphics.lineTo(world.x + HALF_TILE_W - 3, world.y);
        graphics.lineTo(world.x, world.y + HALF_TILE_H - 3);
        graphics.lineTo(world.x - HALF_TILE_W + 3, world.y);
        graphics.closePath();
        graphics.strokePath();
      }
    }
  }

  private updatePlacementPreview(snapshot: FarmStoreSnapshot): void {
    const graphics = this.previewGraphics;
    graphics.clear();
    if (snapshot.mode.kind !== 'placing' || !this.hoverTile) {
      this.ghostImage.setVisible(false);
      return;
    }

    const anchor = this.hoverTile;
    const mode = snapshot.mode;
    const def = getBuildingDef(mode.buildingType);
    if (!def) {
      this.ghostImage.setVisible(false);
      return;
    }

    let valid = canPlaceBuilding(
      snapshot.game,
      mode.buildingType,
      anchor.x,
      anchor.y,
      mode.movingId,
    ).ok;
    if (!mode.movingId) {
      valid =
        valid &&
        snapshot.game.player.moneyCents >= def.costCents &&
        snapshot.game.player.level >= def.requiresLevel;
    }

    const points = footprintPolygon(anchor.x, anchor.y, def.footprint.w, def.footprint.h);
    const color = valid ? 0x7dff9c : 0xff7b7b;
    graphics.fillStyle(color, 0.24);
    graphics.fillPoints(points, true, true);
    graphics.lineStyle(3, color, 0.95);
    graphics.strokePoints(points, true, true);
    // Outline each covered tile so the 2x2 footprint is unmistakable.
    for (let ty = anchor.y; ty < anchor.y + def.footprint.h; ty += 1) {
      for (let tx = anchor.x; tx < anchor.x + def.footprint.w; tx += 1) {
        const world = gridToWorld(tx, ty);
        graphics.lineStyle(1.2, valid ? 0xd8ffe4 : 0xffe0dc, 0.5);
        graphics.beginPath();
        graphics.moveTo(world.x, world.y - HALF_TILE_H + 3);
        graphics.lineTo(world.x + HALF_TILE_W - 3, world.y);
        graphics.lineTo(world.x, world.y + HALF_TILE_H - 3);
        graphics.lineTo(world.x - HALF_TILE_W + 3, world.y);
        graphics.closePath();
        graphics.strokePath();
      }
    }

    const center = footprintCenter(anchor.x, anchor.y, def.footprint.w, def.footprint.h);
    const ghostKey =
      mode.buildingType === 'field' ? TEX.fieldEmpty : TEX.building(mode.buildingType);
    if (this.ghostImage.texture.key !== ghostKey) this.ghostImage.setTexture(ghostKey);
    this.ghostImage
      .setPosition(center.x, center.y)
      .setTint(valid ? 0xa8ffb0 : 0xff9f92)
      .setAlpha(0.8)
      .setVisible(true);
  }

  private updateCursor(snapshot: FarmStoreSnapshot): void {
    if (!this.game?.canvas) return;
    if (snapshot.mode.kind === 'placing') {
      this.game.canvas.style.cursor = 'crosshair';
    } else if (this.dragInfo?.moved) {
      this.game.canvas.style.cursor = 'grabbing';
    } else {
      this.game.canvas.style.cursor = 'grab';
    }
  }

  // -------------------------------------------------------------------------
  // Camera
  // -------------------------------------------------------------------------

  private setupCameraControls(): void {
    const cam = this.cameras.main;
    cam.setZoom(this.getDefaultZoom());
    cam.centerOn(gridToWorld(13, 13).x, gridToWorld(13, 13).y);
    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      this.keyW = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W);
      this.keyA = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A);
      this.keyS = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S);
      this.keyD = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);
      this.input.keyboard.on('keydown-ESC', this.handleEscape, this);
    }
  }

  private handleEscape(): void {
    this.controller.cancelMode();
    this.controller.selectBuilding(null);
  }

  private getDefaultZoom(): number {
    const mobile = this.scale.width < 760 || this.scale.height < 560;
    return Phaser.Math.Clamp(
      mobile
        ? GAME_CONFIG.camera.defaultZoomMobile
        : GAME_CONFIG.camera.defaultZoomDesktop,
      GAME_CONFIG.camera.minZoom,
      GAME_CONFIG.camera.maxZoom,
    );
  }

  private resetCameraView(): void {
    const cam = this.cameras.main;
    const target = gridToWorld(13, 13);
    cam.setZoom(this.getDefaultZoom());
    cam.centerOn(target.x, target.y);
    this.hoverTile = null;
    if (this.lastSnapshot) {
      this.updatePlacementPreview(this.lastSnapshot);
      this.updateCursor(this.lastSnapshot);
    }
  }

  private zoomByFactor(factor: number): void {
    const cam = this.cameras.main;
    const nextZoom = Phaser.Math.Clamp(
      cam.zoom * factor,
      GAME_CONFIG.camera.minZoom,
      GAME_CONFIG.camera.maxZoom,
    );
    if (Math.abs(nextZoom - cam.zoom) < 0.0001) return;
    const center = cam.getWorldPoint(cam.width / 2, cam.height / 2);
    cam.setZoom(nextZoom);
    cam.centerOn(center.x, center.y);
    if (this.lastSnapshot) this.updateCursor(this.lastSnapshot);
  }

  private handleResize(): void {
    const cam = this.cameras.main;
    cam.setBounds(WORLD_BOUNDS.x, WORLD_BOUNDS.y, WORLD_BOUNDS.w, WORLD_BOUNDS.h);
  }

  // -------------------------------------------------------------------------
  // Input: pan, zoom, tap/click, pinch
  // -------------------------------------------------------------------------

  private setupInput(): void {
    this.input.addPointer(1);
    this.input.on('pointerdown', this.handlePointerDown, this);
    this.input.on('pointermove', this.handlePointerMove, this);
    this.input.on('pointerup', this.handlePointerUp, this);
    this.input.on('pointerupoutside', this.handlePointerUp, this);
    this.input.on('wheel', this.handleWheel, this);
  }

  private readonly preventContextMenu = (event: Event): void => {
    event.preventDefault();
  };

  private getActiveTouchCount(): number {
    let count = 0;
    if (this.input.pointer1?.isDown) count += 1;
    if (this.input.pointer2?.isDown) count += 1;
    return count;
  }

  private getPinchDistance(): number {
    const p1 = this.input.pointer1;
    const p2 = this.input.pointer2;
    if (!p1 || !p2 || !p1.isDown || !p2.isDown) return 0;
    return Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
  }

  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    if (pointer.rightButtonDown()) {
      this.controller.cancelMode();
      this.controller.selectBuilding(null);
      return;
    }

    if (this.getActiveTouchCount() >= 2) {
      this.pinching = true;
      this.gestureHadPinch = true;
      this.pinchLastDistance = this.getPinchDistance();
      this.dragInfo = null;
      return;
    }

    if (!this.pinching && !this.dragInfo && this.getActiveTouchCount() <= 1) {
      // A fresh single-pointer gesture begins; clear any previous pinch flag.
      this.gestureHadPinch = false;
    }

    if (!this.dragInfo) {
      const cam = this.cameras.main;
      this.dragInfo = {
        pointerId: pointer.id,
        startX: pointer.x,
        startY: pointer.y,
        startScrollX: cam.scrollX,
        startScrollY: cam.scrollY,
        moved: false,
      };
    }
  }

  private handlePointerMove(pointer: Phaser.Input.Pointer): void {
    // Pinch zoom with two touch pointers.
    if (this.pinching || this.getActiveTouchCount() >= 2) {
      const distance = this.getPinchDistance();
      if (distance > 0 && this.pinchLastDistance && this.pinchLastDistance > 0) {
        const factor = Phaser.Math.Clamp(distance / this.pinchLastDistance, 0.86, 1.16);
        this.pinching = true;
        this.pinchLastDistance = distance;
        this.zoomByFactor(factor);
      }
      return;
    }

    if (this.dragInfo && this.dragInfo.pointerId === pointer.id && pointer.isDown) {
      const cam = this.cameras.main;
      const dx = pointer.x - this.dragInfo.startX;
      const dy = pointer.y - this.dragInfo.startY;
      if (!this.dragInfo.moved && Math.hypot(dx, dy) > GAME_CONFIG.camera.dragThresholdPx) {
        this.dragInfo.moved = true;
        if (this.lastSnapshot) this.updateCursor(this.lastSnapshot);
      }
      if (this.dragInfo.moved) {
        cam.scrollX = this.dragInfo.startScrollX - dx / cam.zoom;
        cam.scrollY = this.dragInfo.startScrollY - dy / cam.zoom;
      }
    }

    const snapshot = this.controller.getSnapshot();
    if (snapshot.mode.kind === 'placing') {
      this.hoverTile = worldToGrid(pointer.worldX, pointer.worldY);
      this.updatePlacementPreview(snapshot);
    }
  }

  private handlePointerUp(pointer: Phaser.Input.Pointer): void {
    if (this.pinching) {
      const remaining = this.getActiveTouchCount();
      this.pinching = false;
      this.pinchLastDistance = null;
      if (remaining === 1) {
        // Continue as a drag with the remaining finger, marked as moved so it
        // does not turn into an accidental placement when lifted.
        const other = this.input.pointer1?.isDown ? this.input.pointer1 : this.input.pointer2;
        if (other) {
          const cam = this.cameras.main;
          this.dragInfo = {
            pointerId: other.id,
            startX: other.x,
            startY: other.y,
            startScrollX: cam.scrollX,
            startScrollY: cam.scrollY,
            moved: true,
          };
        }
      } else {
        this.dragInfo = null;
      }
      return;
    }

    if (!this.dragInfo || this.dragInfo.pointerId !== pointer.id) return;
    const info = this.dragInfo;
    const wasTap = !info.moved && !this.gestureHadPinch && !pointer.rightButtonDown();
    this.dragInfo = null;
    if (this.lastSnapshot) this.updateCursor(this.lastSnapshot);
    if (wasTap) this.handleClick(pointer);
  }

  private handleWheel(
    _pointer: Phaser.Input.Pointer,
    _currentlyOver: Phaser.GameObjects.GameObject[],
    _deltaX: number,
    deltaY: number,
  ): void {
    const factor = Phaser.Math.Clamp(
      1 - deltaY * GAME_CONFIG.camera.wheelZoomStep,
      0.82,
      1.22,
    );
    this.zoomByFactor(factor);
  }

  private handleClick(pointer: Phaser.Input.Pointer): void {
    const snapshot = this.controller.getSnapshot();
    if (snapshot.mode.kind === 'placing') {
      const tile = worldToGrid(pointer.worldX, pointer.worldY);
      this.controller.tryPlaceAt(tile.x, tile.y);
      return;
    }
    const building = this.pickBuildingAt(snapshot.game, pointer.worldX, pointer.worldY);
    this.controller.selectBuilding(building ? building.id : null);
  }

  private pickBuildingAt(state: GameState, worldX: number, worldY: number): PlacedBuilding | null {
    const candidates = [...state.buildings].sort((a, b) => {
      const defA = getBuildingDef(a.type);
      const defB = getBuildingDef(b.type);
      const depthA = defA ? buildingDepth(a.x, a.y, defA.footprint.w, defA.footprint.h) : 0;
      const depthB = defB ? buildingDepth(b.x, b.y, defB.footprint.w, defB.footprint.h) : 0;
      return depthB - depthA;
    });

    for (const building of candidates) {
      const def = getBuildingDef(building.type);
      if (!def) continue;
      if (building.type === 'field') {
        if (
          pointInFootprint(
            worldX,
            worldY,
            building.x,
            building.y,
            def.footprint.w,
            def.footprint.h,
          )
        ) {
          return building;
        }
        continue;
      }
      const center = footprintCenter(building.x, building.y, def.footprint.w, def.footprint.h);
      const textureX = worldX - center.x + OBJECT_CENTER_X;
      const textureY = worldY - center.y + OBJECT_CENTER_Y;
      const polygon = new Phaser.Geom.Polygon(BUILDING_HIT_AREAS[building.type]);
      if (Phaser.Geom.Polygon.Contains(polygon, textureX, textureY)) return building;
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Frame update
  // -------------------------------------------------------------------------

  update(_time: number, delta: number): void {
    const snapshot = this.controller.getSnapshot();
    if (!snapshot) return;

    // Keyboard panning. Delta is clamped so a background tab returning does not
    // jump the camera across the world.
    const safeDelta = Math.min(delta, 80);
    const cam = this.cameras.main;
    let dx = 0;
    let dy = 0;
    const left = this.cursors?.left.isDown || this.keyA?.isDown;
    const right = this.cursors?.right.isDown || this.keyD?.isDown;
    const up = this.cursors?.up.isDown || this.keyW?.isDown;
    const down = this.cursors?.down.isDown || this.keyS?.isDown;
    if (left) dx -= 1;
    if (right) dx += 1;
    if (up) dy -= 1;
    if (down) dy += 1;
    if (dx !== 0 || dy !== 0) {
      const speed =
        (GAME_CONFIG.camera.keyboardPanSpeed * safeDelta) / 1000 / cam.zoom;
      cam.scrollX += dx * speed;
      cam.scrollY += dy * speed;
      if (this.dragInfo) this.dragInfo = null;
    }

    this.fieldRefreshAccumulator += safeDelta;
    if (this.fieldRefreshAccumulator >= 180) {
      this.fieldRefreshAccumulator = 0;
      const now = Date.now();
      for (const building of snapshot.game.buildings) {
        const view = this.buildingViews.get(building.id);
        if (!view) continue;
        if (building.type === 'field') this.refreshFieldView(building, view, now);
        else if (building.type === 'coop') this.refreshCoopView(building, view, now);
      }

      // Keep ready/egg badges readable at every zoom level while still
      // attached to their buildings in world space.
      const badgeScale = Phaser.Math.Clamp(0.9 / cam.zoom, 0.5, 2.4);
      for (const view of this.buildingViews.values()) {
        if (view.badge) view.badge.setScale(badgeScale);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Cleanup
  // -------------------------------------------------------------------------

  private onShutdown(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.input.keyboard?.off('keydown-ESC', this.handleEscape, this);
    this.game.canvas.removeEventListener('contextmenu', this.preventContextMenu);
    this.scale.off('resize', this.handleResize, this);
    for (const view of this.buildingViews.values()) {
      if (view.badge) {
        this.tweens.killTweensOf(view.badge);
        view.badge.destroy();
      }
      view.image.destroy();
    }
    this.buildingViews.clear();
  }
}
