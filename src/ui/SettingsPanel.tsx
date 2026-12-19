import { formatMoney } from '../game/systems/economy';
import type { FarmStoreSnapshot } from '../game/core/types';
import type { GameController } from '../game/state/GameController';
import { Icon } from './Icon';
import { SidePanel } from './SidePanel';
import { formatLastSaved, useNow } from './hooks';

interface SettingsPanelProps {
  controller: GameController;
  snapshot: FarmStoreSnapshot;
  onClose: () => void;
}

export function SettingsPanel({ controller, snapshot, onClose }: SettingsPanelProps) {
  const now = useNow(1000);
  const { settings } = snapshot.game;
  const saving = snapshot.saveStatus === 'saving';
  const saveLabel = formatLastSaved(snapshot.lastSavedAt, now);

  const handleReset = async () => {
    const confirmed = window.confirm(
      'Reset your farm? This clears crops, buildings, money and all progress in this save.',
    );
    if (!confirmed) return;
    await controller.resetFarm();
    onClose();
  };

  return (
    <SidePanel
      eyebrow="Farm settings"
      title="Make it yours"
      icon="gear"
      onClose={onClose}
    >
      <section className="settings-card save-card">
        <div className="settings-card-head">
          <span className="settings-icon">
            <Icon name="save" size={20} />
          </span>
          <div>
            <h3>Your progress</h3>
            <p>{saveLabel}</p>
          </div>
          <span className={`save-badge save-${snapshot.saveStatus}`}>
            {snapshot.saveStatus === 'saved'
              ? 'Saved'
              : snapshot.saveStatus === 'saving'
                ? 'Saving…'
                : snapshot.saveStatus === 'error'
                  ? 'Save failed'
                  : 'Ready'}
          </span>
        </div>
        <p className="settings-note">
          Your farm saves automatically every 15 seconds and when you leave. You can
          also save right now before closing the browser.
        </p>
        {snapshot.saveStatus === 'error' && (
          <p className="inline-warning">
            <Icon name="info" size={15} />
            The last save did not finish. Check browser storage and try again.
          </p>
        )}
        <button
          type="button"
          className="btn btn-primary btn-wide"
          disabled={saving}
          onClick={() => void controller.persistNow()}
        >
          <Icon name={saving ? 'clock' : 'save'} size={18} />
          {saving ? 'Saving…' : 'Save now'}
        </button>
      </section>

      <section className="settings-card">
        <h3>View & ambience</h3>
        <div className="setting-row">
          <div className="setting-copy">
            <strong>Show build grid</strong>
            <p>Faint lines help you line up 2 × 2 buildings. The grid also appears while placing.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.showGrid}
            aria-label="Show build grid"
            className={`switch ${settings.showGrid ? 'is-on' : ''}`}
            onClick={() => controller.setSetting('showGrid', !settings.showGrid)}
          >
            <span />
          </button>
        </div>
        <div className="setting-row">
          <div className="setting-copy">
            <strong>Day & night ambience</strong>
            <p>A gentle tint follows your local time of day. Crops always grow from real timestamps.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.ambience}
            aria-label="Day and night ambience"
            className={`switch ${settings.ambience ? 'is-on' : ''}`}
            onClick={() => controller.setSetting('ambience', !settings.ambience)}
          >
            <span />
          </button>
        </div>
      </section>

      <section className="settings-card">
        <h3>Controls</h3>
        <ul className="controls-list">
          <li>
            <span className="key-hint">Drag</span>
            <span>Pan the camera. Mouse drag, one-finger swipe, or WASD / arrow keys.</span>
          </li>
          <li>
            <span className="key-hint">Wheel</span>
            <span>Zoom in and out. Pinch with two fingers on a touch screen.</span>
          </li>
          <li>
            <span className="key-hint">Click</span>
            <span>Select a field or building to open its panel.</span>
          </li>
          <li>
            <span className="key-hint">Right click</span>
            <span>Cancel placement or clear the current selection. Escape works too.</span>
          </li>
        </ul>
      </section>

      <section className="settings-card danger-card">
        <h3>Start over</h3>
        <p className="settings-note">
          This wipes the current save and creates a fresh homestead at level 1 with
          your starting money and two empty fields.
        </p>
        <button type="button" className="btn btn-danger btn-wide" onClick={() => void handleReset()}>
          <Icon name="trash" size={18} />
          Reset farm
        </button>
      </section>

      <p className="version-note">
        Farm Empire · Phase 1 foundation · {formatMoney(snapshot.game.player.moneyCents)} on hand
      </p>
    </SidePanel>
  );
}
