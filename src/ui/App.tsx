import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPhaserGame, type PhaserHandle } from '../game/phaser/createGame';
import type { GameController } from '../game/state/GameController';
import { BuildPanel } from './BuildPanel';
import { GoalsPanel } from './GoalsPanel';
import { Hud, type PanelId } from './Hud';
import { InventoryPanel } from './InventoryPanel';
import { SelectionPanel } from './SelectionPanel';
import { SettingsPanel } from './SettingsPanel';
import { Toasts } from './Toasts';
import { useDayPhase } from './hooks';

interface AppProps {
  controller: GameController;
}

export function App({ controller }: AppProps) {
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const [activePanel, setActivePanel] = useState<PanelId | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaserRef = useRef<PhaserHandle | null>(null);
  const dayPhase = useDayPhase(snapshot.game.settings.ambience);

  // Phaser lives inside React's lifecycle but never owns game state.
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const handle = createPhaserGame(mount, controller);
    phaserRef.current = handle;
    return () => {
      phaserRef.current = null;
      handle.destroy();
    };
  }, [controller]);

  // Opening a panel cleans up any active placement/selection so map clicks
  // cannot accidentally build behind a management panel.
  useEffect(() => {
    if (snapshot.mode.kind !== 'idle' && activePanel !== null) {
      setActivePanel(null);
    }
  }, [snapshot.mode.kind, activePanel]);

  // While a management panel is open, map clicks may still hit buildings behind
  // it. Clear any such selection so closing the panel never reveals a surprise.
  useEffect(() => {
    if (activePanel !== null && snapshot.selectedBuildingId !== null) {
      controller.selectBuilding(null);
    }
  }, [activePanel, snapshot.selectedBuildingId, controller]);

  // Escape closes an open management panel (map Escape handling stays in Phaser).
  useEffect(() => {
    if (activePanel === null) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActivePanel(null);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [activePanel]);

  const togglePanel = (panel: PanelId) => {
    const next = activePanel === panel ? null : panel;
    if (next !== null) {
      controller.cancelMode();
      controller.selectBuilding(null);
    }
    setActivePanel(next);
  };

  const closePanel = () => setActivePanel(null);

  const selectedBuilding = snapshot.selectedBuildingId
    ? snapshot.game.buildings.find((building) => building.id === snapshot.selectedBuildingId) ?? null
    : null;

  let panelContent: ReactNode = null;
  if (activePanel === 'build') {
    panelContent = <BuildPanel controller={controller} snapshot={snapshot} onClose={closePanel} />;
  } else if (activePanel === 'inventory') {
    panelContent = (
      <InventoryPanel controller={controller} snapshot={snapshot} onClose={closePanel} />
    );
  } else if (activePanel === 'goals') {
    panelContent = <GoalsPanel controller={controller} snapshot={snapshot} onClose={closePanel} />;
  } else if (activePanel === 'settings') {
    panelContent = (
      <SettingsPanel controller={controller} snapshot={snapshot} onClose={closePanel} />
    );
  } else if (selectedBuilding) {
    panelContent = (
      <SelectionPanel
        key={selectedBuilding.id}
        controller={controller}
        snapshot={snapshot}
        building={selectedBuilding}
        onClose={() => controller.selectBuilding(null)}
        onOpenInventory={() => {
          controller.selectBuilding(null);
          setActivePanel('inventory');
        }}
      />
    );
  }

  return (
    <div className="app-root">
      <div
        ref={mountRef}
        className="game-mount"
        role="application"
        aria-label="Farm Empire isometric farm map"
      />
      <div
        className={`day-night day-night-${dayPhase}`}
        aria-hidden="true"
        style={{ opacity: snapshot.game.settings.ambience ? 1 : 0 }}
      />
      <div className="vignette" aria-hidden="true" />

      <Hud
        controller={controller}
        snapshot={snapshot}
        activePanel={activePanel}
        onTogglePanel={togglePanel}
      />

      {panelContent && <div className="panel-layer">{panelContent}</div>}

      <Toasts controller={controller} snapshot={snapshot} />
    </div>
  );
}
