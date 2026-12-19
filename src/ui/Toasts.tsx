import type { FarmStoreSnapshot } from '../game/core/types';
import type { GameController } from '../game/state/GameController';
import { Icon } from './Icon';

interface ToastsProps {
  controller: GameController;
  snapshot: FarmStoreSnapshot;
}

/** Transient in-game notifications, always dismissible and screen-reader safe. */
export function Toasts({ controller, snapshot }: ToastsProps) {
  if (snapshot.toasts.length === 0) return null;
  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {snapshot.toasts.map((toast) => {
        const icon =
          toast.tone === 'success'
            ? 'check'
            : toast.tone === 'error'
              ? 'info'
              : 'info';
        return (
          <div key={toast.id} className={`toast toast-${toast.tone}`} role="status">
            <span className="toast-icon">
              <Icon name={icon} size={17} />
            </span>
            <span className="toast-message">{toast.message}</span>
            <button
              type="button"
              className="toast-close"
              onClick={() => controller.dismissToast(toast.id)}
              aria-label="Dismiss notification"
            >
              <Icon name="close" size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
