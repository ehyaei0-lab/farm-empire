import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

interface SidePanelProps {
  eyebrow?: string;
  title: string;
  icon: IconName;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  tone?: 'default' | 'harvest';
}

/** Shared glass panel used for management, selection and settings. */
export function SidePanel({
  eyebrow,
  title,
  icon,
  onClose,
  children,
  footer,
  tone = 'default',
}: SidePanelProps) {
  return (
    <aside
      className={`side-panel ${tone === 'harvest' ? 'side-panel-harvest' : ''}`}
      role="dialog"
      aria-label={title}
      aria-modal="false"
    >
      <div className="panel-sheen" aria-hidden="true" />
      <header className="panel-header">
        <div className="panel-title-group">
          <span className="panel-icon">
            <Icon name={icon} size={22} />
          </span>
          <div>
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            <h2>{title}</h2>
          </div>
        </div>
        <button
          type="button"
          className="icon-button panel-close"
          onClick={onClose}
          aria-label={`Close ${title}`}
        >
          <Icon name="close" size={19} />
        </button>
      </header>
      <div className="panel-scroll">{children}</div>
      {footer && <footer className="panel-footer">{footer}</footer>}
    </aside>
  );
}
