# Farm Empire

A browser-based isometric farming, production and city-building strategy game. The playable farming foundation, chicken coop/egg system and recipe-driven factory engine are built with **Phaser 3**, **React**, **TypeScript**, **Vite** and **IndexedDB**.

> **Status:** The farming foundation, chicken coop/egg animal system and recipe-driven factory engine with the feed mill are implemented. Cows, sheep, bakeries/restaurants, city management, seasons and multiplayer are designed for but not implemented yet. See [What is not built yet](#what-is-not-built-yet).

## Play it

Requirements: Node.js 20 or newer and npm.

```bash
npm install
npm run dev
```

Open the address Vite prints (normally `http://localhost:5173`).

Other commands:

```bash
npm run build      # type-check and build a production bundle
npm run preview    # serve the production bundle locally
npm test           # run the Vitest unit and integration tests
npm run test:watch # watch mode while developing
```

In FreeMilk, press **Run** on the project to publish the app to its preview link.

## How to play

You start with a homestead, two empty fields, a chicken coop, a warehouse, and **$350**.

1. Tap or click an empty field to open its panel.
2. Choose **Corn** or **Wheat**. The seed cost is paid immediately.
3. Crops grow from real timestamps. A golden harvest badge appears above a field when it is ready. Growth continues while the browser is closed.
4. Select the field and press **Harvest**. The crop goes into the warehouse.
5. Open **Warehouse** from the dock to sell crops at the base market price. The sale price is shown before you sell.
6. Open **Build** to purchase another field, a chicken coop, or a warehouse once you reach level 2. Placement shows a green or red 2 × 2 footprint.
7. Select the chicken coop. Buy a hen (or several) up to its housing capacity, then open **Warehouse** and buy chicken feed. Back in the coop panel, press **Fill trough** to move real feed from warehouse stock into the coop.
8. Hens lay eggs on a 45-second cycle while fed. Feed is consumed each cycle; a fed cycle adds eggs and restores health and happiness, while an unfed cycle adds no eggs and reduces both. Select the coop and press **Collect** to move eggs into the warehouse, where they can be sold. Offline cycles settle automatically when you reopen the game.
9. Upgrade a coop from level 1 to 2 to 3 to house more hens and hold more feed. A coop with hens, feed or eggs cannot be demolished.
10. Use **Move** from a selected field, coop or warehouse to relocate it, or **Demolish** to remove it for a 50% refund. Demolition of a warehouse is blocked if the remaining warehouses could not hold your stock.
11. Starter goals complete automatically and pay cash and XP. Reaching level 2 unlocks the second warehouse build option.
12. At level 2 you can build a **Feed Mill**. Select it to open factory management. Queue the **Mill Chicken Feed** recipe: 1 corn and $1 operating cost are consumed when queued, and after 30 seconds the batch delivers 8 chicken feed to the warehouse. Use the queue, pause/resume and auto-production controls to keep feed flowing. A finished batch waits safely if the warehouse is full.
13. Progress saves automatically every 15 seconds, shortly after each action, when the page is hidden, and through **Settings → Save now**. The save is mirrored to a backup slot. If the main save is unreadable, the backup is restored automatically.

### Controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Pan the map | Drag, or `WASD` / arrow keys | Drag with one finger |
| Zoom | Mouse wheel | Pinch with two fingers |
| Select a building or field | Click it | Tap it |
| Place or move a building | Click a green 2 × 2 footprint | Tap a green 2 × 2 footprint |
| Cancel placement / clear selection | Right-click or `Esc` | Cancel button on the placement bar |
| Recenter the camera | Open **Settings** and reset the farm; the camera also recenters after a reset | Same |

Touch and mouse both work. The map camera is bounded to the island, and zoom is clamped so the farm never gets lost.

## What is implemented

### World and rendering

- 30 × 30 isometric island using a 2:1 tile grid (128 × 64 tiles).
- Procedurally generated, hand-vectorised art at runtime. No external image files are required:
  - four grass variants, two animated-looking ocean tiles, pond tiles with lily pads, and a cobblestone lane;
  - a farmhouse, barn, chicken coop, warehouse and timber construction plot;
  - empty tilled soil plus **four visual growth stages** for corn and wheat;
  - round and pine trees with deterministic placement around the farm boundary;
  - a bobbing harvest badge for ready fields and an egg badge for coops with eggs to collect.
- Smooth drag/keyboard panning, wheel and pinch zoom, bounded camera.
- Grid overlay (toggle in Settings, automatically shown while placing).
- Footprint highlighting for selection and green/red placement previews.
- Subtle day/night ambience tint based on local time (toggleable). It is visual only; crop growth is always timestamp-based.
- React HUD and panels layered over Phaser: cash, level/XP, storage, save indicator, next goal, dock, toasts and placement bar.

### Farming

- Data-driven crops in `src/game/config/crops.ts`: **Corn** and **Wheat**.
- Each crop defines seed cost, growth duration, yield, sell price, required level, stage thresholds and future water flag.
- Plant, grow, harvest and sell loop with no free products:
  - seed cost is charged atomically when planting;
  - harvest is refused until the crop is ready;
  - harvest is refused if the warehouse cannot hold the yield;
  - harvesting clears the crop and adds the yield to inventory;
  - selling uses integer cents and updates stats and the ledger.
- Crops grow while the tab is closed. Reopening computes elapsed time from `plantedAt`; ten days away produces a ready field, not an instant reward without planting.
- Negative elapsed time and future timestamps are guarded so progress never becomes negative.

### Chickens and eggs

- A working chicken coop building with a data-driven flock state: hens, trough feed, pending eggs, health, happiness and a last-settled timestamp.
- Coops are buildable from **Build**, moveable, and upgradeable from level 1 to 3. Each upgrade raises hen housing (4 → 8 → 12) and trough capacity (8 → 16 → 24).
- Buy hens (up to capacity) for cash. Hens consume **chicken feed** from the coop trough each completed cycle; feed is bought into warehouse stock and moved into the trough with **Fill trough**, consuming real inventory.
- Every 45 seconds, each fed hen lays one egg. Fed cycles also restore health and happiness; unfed cycles produce no eggs and reduce both, including across offline time.
- Eggs collect into the coop's pending stock and can be collected into warehouse storage with capacity checks (partial collection leaves the rest safely in the coop). Eggs are a normal sellable item at the market.
- Offline production is batched from timestamps: closing the browser does not stop cycles, reopening settles them once, and repeated settlement at the same timestamp never duplicates eggs or consumes extra feed.
- The coop panel is the animal management UI: flock and housing, feed trough, pending eggs, care bars, laying-cycle progress, buy-hen, upgrade, feed, buy-feed, collect and move/demolish controls.
- An egg badge appears above a coop while it has eggs waiting. Occupied coops cannot be demolished; moving a coop preserves its flock, feed and pending eggs.

### Recipe-driven factories and the feed mill

- A generic recipe engine in `src/game/config/recipes.ts` and `src/game/systems/production.ts`. No production chain is hardcoded in the engine.
- Every recipe defines: unique id, name and description, required building type, input items and quantities, output products and quantities, duration, operating cost and unlock level. `validateRecipeDefinition` and `validateRecipeRegistry` check structure, references, duplicate lines, quantities, durations, costs and level requirements.
- The **Feed Mill** is a buildable level-2 factory. Its first recipe, **Mill Chicken Feed**, consumes 1 corn and $1 and produces 8 chicken feed after 30 seconds.
- Production queues: up to 4 batches. Inputs and operating cost are consumed atomically when a batch is queued; a failed queue attempt consumes nothing. Only the queue head runs; later batches start in order at the previous batch's completion timestamp.
- Completed batches deliver outputs to the warehouse. If there is not enough storage, the finished batch stays at the queue head and the queue waits; freeing space lets it deliver exactly once.
- Pause freezes the active batch's elapsed progress and queued batches; resume shifts completion by the paused duration. Auto-production repeats the selected recipe whenever the queue empties while inputs and money last.
- Offline settlement batches queued and automatic production from timestamps, including repeated auto-production cycles, and never duplicates outputs or charges when the same timestamp is settled again. Controller background ticks are only a derived update; timestamps remain authoritative.
- Factory management UI shows status, queue capacity, recipe inputs/outputs with warehouse stock, duration, operating cost, unlock level, queue with batch progress, pause/resume and auto-production. Factories with active or queued batches cannot be demolished; moving preserves factory state.
- Factory construction has runtime-generated art and a dedicated recipe/queue panel. Factory purchases are recorded in the ledger.

### Buildings and placement

- Grid-anchored 2 × 2 footprints.
- Ownership checks, terrain blocking (road, pond), map bounds and overlap checks against every existing building.
- Buildable fields, chicken coops, feed mills and warehouses; fixed homestead buildings (farmhouse, barn, construction plot).
- Move fields, coops, feed mills and warehouses, preserving crop, flock or factory state on a moved building.
- Demolish with 50% refund; fixed buildings cannot be removed; an occupied coop or a factory with queued batches cannot be removed; the last warehouse cannot be removed; storage capacity is checked before removing a warehouse.
- Initial map layout includes roads, a pond, trees, the farmhouse, barn, coop, warehouse, construction plot and two empty fields.

### Economy, inventory and progression

- All currency is **integer cents**; formatting only happens in the UI (`formatMoney`).
- Warehouse capacity is derived from warehouses, never stored twice.
- Selling, seed purchases, construction and refunds all record auditable ledger entries with stable ids.
- Ledger is capped to the most recent 200 entries.
- XP, levels and unlock requirements are centralized.
- Four starter goals auto-complete and auto-reward exactly once:
  - plant 2 crops;
  - harvest 2 crops;
  - build 1 field or warehouse;
  - earn $100 from sales.
- Farm records (planted, harvested, items sold, sales) are tracked and shown in the Goals panel.

### Persistence

- IndexedDB is the default backend, behind an abstract `PersistenceAdapter`.
- Two slots: `farm-empire.autosave` and `farm-empire.backup`.
- Versioned save envelope (`version: 3`) with ordered migration support; version 1 saves migrate through coop and factory schema steps, and version 2 saves gain empty factory slots.
- Strict structural validation and safe normalization:
  - rejects negative money/inventory and structurally invalid data;
  - rejects overlapping or out-of-bounds buildings;
  - rejects inventory above derived capacity;
  - rejects impossible coop states (too many hens, feed over trough capacity, care out of range);
  - rejects invalid factory queues (unknown recipes, wrong building type, queue over capacity, impossible job order or timestamps);
  - derives player level from XP;
  - clamps future crop, coop and factory timestamps and removes crops from non-fields;
  - filters malformed ledger entries.
- If the autosave is corrupt, the backup is loaded automatically.
- Storage failures never crash the game; the HUD reports save errors and the player can retry from Settings.
- Automatic saving (debounced after actions, periodic, on page hide/visibility change) and manual save from Settings.
- Reset farm uses a confirmation and starts a fresh save.

## Architecture

```
src/
  main.tsx                       Boot, load save, create controller, mount React
  App.tsx                        Mounts Phaser, panel orchestration, ambience overlay
  styles.css                     Responsive visual system and animation
  game/
    config/                      All balance, crops, items, buildings, chickens, recipes, goals, levels
      gameConfig.ts
      crops.ts
      items.ts
      buildings.ts
      chickens.ts                Coop levels, hen cycle, care, feed bundle
      recipes.ts                 Data-driven recipe definitions, queue config, validation
      goals.ts
      progression.ts
    core/
      types.ts                   Explicit game-state and snapshot contracts
      iso.ts                     Isometric projection, footprints, depth, island mask
      ids.ts                     Stable entity ids and world seed
    systems/                     Pure gameplay rules
      farming.ts                 Stage calculation, planting, harvesting
      economy.ts                 Integer currency, XP, ledger, buying and selling
      inventory.ts               Capacity, add/remove, totals
      buildings.ts               Placement, construction, moving, removal
      chickens.ts                Timestamp settlement, hens, feed, eggs, upgrades
      production.ts              Generic recipe queues, pause/resume, auto-production, settlement
      goals.ts                   Auto-completing goals and rewards
    persistence/                 Storage boundary and validation
      types.ts
      migrations.ts
      validation.ts
      indexedDb.ts               IndexedDB, localStorage fallback, memory adapter
      saveService.ts             Versioned save/load, backup recovery
    state/
      createInitialState.ts      Fresh farm layout and starting values
      GameController.ts          Authoritative orchestration, toasts, autosave
    phaser/
      art.ts                     Runtime canvas-generated textures
      IsoScene.ts                Rendering, camera, picking, placement preview
      createGame.ts              Phaser boot helper for React
  ui/                            React HUD, panels and icons
  i18n/                          Locale registry, English catalog and RTL hook
  test/                          Vitest setup and test helpers
```

### Architectural rules preserved

1. **Game logic never imports React or Phaser state objects.** Systems are pure TypeScript and operate on `GameState`.
2. **Rendering owns no authoritative state.** Phaser draws controller snapshots and sends intents back to `GameController`.
3. **UI owns no game state.** React reads snapshots through `useSyncExternalStore` and calls controller intents.
4. **Stable ids everywhere.** Buildings and transactions use unique ids, not array indexes.
5. **Explicit contracts.** `GameState`, `FarmStoreSnapshot`, `PersistenceAdapter` and `SaveEnvelope` are declared interfaces.
6. **Persistence is abstract.** Economy and production rules have no knowledge of IndexedDB or `localStorage`.
7. **Versioned saves with migrations.** See `src/game/persistence/migrations.ts`.
8. **Transactions are identifiable and auditable.** Ledger entries have ids, timestamps, kinds and signed integer-cent amounts.
9. **Multiplayer preparation is isolated.** No fake multiplayer is shown. The state shape, ids, controller boundary and persistence adapter are ready for a future server.

### How to extend

- **New crop:** add its id to `CropId`/`ItemId` in `types.ts`, add a definition in `crops.ts`, add an item in `items.ts`, and add its generated field textures to `art.ts`. The farming, inventory, economy and UI loops are data-driven.
- **New building:** add a type to `BuildingTypeId`, a definition to `buildings.ts`, art and a hit silhouette to `art.ts`, and an icon/texture mapping in the presentation layer. Add it to `BUILD_MENU` when it becomes buildable.
- **New recipe:** add a definition to `RECIPE_DEFS` in `config/recipes.ts` with inputs, outputs, duration, cost, building type and unlock level. The engine and UI discover it automatically; validate it with `validateRecipeDefinition`. No production chain needs engine changes.
- **Production recipes (generic engine):** model recipes in config as `{ id, buildingType, inputs: [{itemId, qty}], outputs: [{itemId, qty}], durationSeconds, operatingCostCents, requiredLevel }`. The production system consumes inputs and operating cost atomically, queues timestamped batches, holds finished batches when storage is full, supports pause/resume and auto-production, and settles offline exactly once. The existing integer-cent economy, ledger and inventory capacity checks are reused.
- **New goals:** add an entry to `STARTER_GOALS` using an existing stat metric. Completion, reward and duplicate protection are already handled.
- **New save version:** bump `CURRENT_SCHEMA_VERSION`, add a migration keyed by the previous version, and keep the old save shape tests passing through the new migration.

### Offline and hybrid-time rules

The authoritative clock is a wall-clock timestamp (`Date.now()`), not a timer. Crop growth uses `plantedAt` and `growthSeconds`; coop production uses `lastSettledAt`; factory queues use job `startedAt` / `completedAt` timestamps and batched settlement. No game reward is granted just because time passed while a background timer was paused. The controller's one-second production tick is only a derived UI/state update; closing and reopening settles from timestamps. Future systems should store start timestamps and completed timestamps, derive pending production from them, and settle queue items exactly once on load with explicit transaction ids. Negative elapsed time is clamped.

## Tests

The test suite is under `src/**/*.test.ts` and uses Vitest with `fake-indexeddb`.

Covered now:

- localization registry fallback and added Persian entries;

- isometric projection round trips, footprint hit tests and depth sorting;
- planting, growth stages, early-harvest refusal, offline growth, full-warehouse refusal and seed charging;
- inventory capacity, add/remove and negative-quantity safety;
- economy debit/credit/overdraft, selling, ledger cap, auditable ids, XP and level-up;
- goal completion, automatic one-time rewards and next-goal progress;
- building placement validation, construction cost, level locks, relocation, demolition refunds, fixed-building protection, last-warehouse protection and storage demolition guard;
- chicken coop lifecycle: buying hens up to capacity, trough feed transfer and capacity, fed/unfed cycles, health/happiness updates, batched offline production, partial collection with warehouse capacity, one-time settlement and no duplicate eggs, egg selling, coop upgrades, occupied-coop demolition protection, relocation with flock preserved, feed bundle purchases and controller restart settlement;
- recipe configuration validation, feed mill recipe discovery and defaults;
- production engine: atomic input/operating-cost consumption, queue capacity, invalid queue attempts without charges, timestamp-ordered queue completion, full-warehouse completion waiting, pause/resume progress shifting, auto-production from remaining inputs, duplicate settlement protection, factory demolition protection and controller queue/pause/resume/save/offline-reload flow;
- save validation and normalization, corrupt/overlapping/invalid saves, ledger filtering, coop and factory-state validation and version 1 → 2 → 3 migration ordering;
- `SaveService` round trip through memory and IndexedDB, backup fallback and missing-save handling;
- controller integration: select, plant, harvest, sell, coop and factory actions, manual save and reload.

Run them with:

```bash
npm test
```

Tests for customer orders, future factory chains beyond the feed mill, cows/sheep and future multiplayer are intentionally deferred to the phases that implement those systems. They are not mocked or claimed as complete here.

## What is not built yet

These are the next phases, designed for by the architecture but **not implemented** in this delivery:

- **Other animals:** cows, sheep, milk, wool, dairy and textile chains. Chickens, feeding, eggs and coop upgrades are implemented.
- **Additional industry:** more factories and recipes beyond the feed mill. The generic recipe engine, production queues, pause/resume, auto-production, offline settlement and the feed mill recipe are implemented.
- **Phase 4 — Business:** bakeries, restaurants, customer orders, trading, a fuller market.
- **Phase 6 — City management:** buildable roads, residential buildings, workers, population and city growth.
- **Phase 7 — Advanced gameplay:** daily tasks, production missions, customer contracts, achievements, dynamic economy, seasons and weather.
- **Phase 8 — Multiplayer preparation:** player identity, cloud persistence, server-validated transactions and social features. No fake multiplayer is present.

The barn and construction plot on the starting map remain informational buildings for future development and contain no fake action buttons. Chicken coops are fully interactive.

## Known limitations

- Only chickens are implemented among the animals. Cows, sheep and their production chains are still on the roadmap.
- Chicken coops use a flock-level model (hen count, shared trough and care values), not individually named hens. Hens cannot be sold or removed, so an occupied coop cannot be demolished.
- Blackout/offline chicken feed must already be in the coop trough. A trough that runs empty stops egg production and reduces health and happiness; it does not borrow feed automatically from the warehouse.
- The factory engine currently ships with one recipe (feed mill: corn → chicken feed). Queued batches cannot be cancelled or refunded; inputs and operating cost are consumed at queue time.
- If the warehouse is full when a factory batch finishes, that batch waits at the queue head until space is freed. Automatic production only continues while inputs and money remain.
- Growth durations (30–40 seconds), egg cycles (45 seconds) and starting money are tuned for a quick playable session, not long-term balancing. All values live in `src/game/config/` so they can be changed without touching the engine.
- Day/night is a visual ambience only; there are no seasons or weather yet.
- Selling is directly at the base market price from the warehouse; there is no dynamic supply/demand model yet.
- The farm art is generated at runtime with canvas vectors rather than authored sprites. This keeps the build self-contained and easy to replace with a professional asset pack later.
- The interface is English. The localization module already supports registering Persian strings, falling back to English for missing keys and switching document direction to RTL, but the full UI copy has not been translated yet.
- The game has no audio yet.
- Automatic saving is intentionally conservative: debounce, periodic save and page-hide save. Browser privacy modes that disable storage can still lose progress; the HUD reports when a save fails.
