import React from 'react';

export type WindowControlsStyle = 'win' | 'mac';

/**
 * Which controls to draw: macOS dots on a Mac, line buttons elsewhere. In development,
 * `?winctl=win` or `?winctl=mac` forces one style so the shell can be checked in a browser.
 */
export function resolveWindowControlsStyle(): WindowControlsStyle | null {
  if (typeof window === 'undefined') return null;
  if (import.meta.env.DEV) {
    const forced = new URLSearchParams(window.location.search).get('winctl');
    if (forced === 'win' || forced === 'mac') return forced;
  }
  if (!window.kaonaDesktop?.isDesktop) return null;
  return /Mac/i.test(navigator.platform || navigator.userAgent) ? 'mac' : 'win';
}

interface WindowControlsProps {
  style: WindowControlsStyle;
  isMaximized: boolean;
  labels: { minimize: string; maximize: string; restore: string; close: string };
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
}

/**
 * Windows: Minimize and Maximize stay faint until the group is hovered, Close gets a soft red.
 * macOS: three muted dots (green, yellow, red, Close in the corner) that take their full colour
 * and symbol on hover.
 */
export const WindowControls: React.FC<WindowControlsProps> = ({
  style,
  isMaximized,
  labels,
  onMinimize,
  onToggleMaximize,
  onClose,
}) => {
  if (style === 'mac') {
    return (
      <div className="k-wc k-wc--mac">
        <button type="button" className="k-wc__dot k-wc__dot--g" onClick={onToggleMaximize} aria-label={isMaximized ? labels.restore : labels.maximize}>
          <svg viewBox="0 0 8 8" aria-hidden="true">
            <path d="M2.2 5.8 5.8 2.2M2.6 2.2h3.2v3.2" />
          </svg>
        </button>
        <button type="button" className="k-wc__dot k-wc__dot--y" onClick={onMinimize} aria-label={labels.minimize}>
          <svg viewBox="0 0 8 8" aria-hidden="true">
            <path d="M1.8 4h4.4" />
          </svg>
        </button>
        <button type="button" className="k-wc__dot k-wc__dot--r" onClick={onClose} aria-label={labels.close}>
          <svg viewBox="0 0 8 8" aria-hidden="true">
            <path d="m2.2 2.2 3.6 3.6M5.8 2.2 2.2 5.8" />
          </svg>
        </button>
      </div>
    );
  }
  return (
    <div className="k-wc k-wc--win">
      <button type="button" className="k-wc__btn" onClick={onMinimize} aria-label={labels.minimize} data-k-tip={labels.minimize}>
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0.5 5h9" />
        </svg>
      </button>
      <button
        type="button"
        className="k-wc__btn"
        onClick={onToggleMaximize}
        aria-label={isMaximized ? labels.restore : labels.maximize}
        data-k-tip={isMaximized ? labels.restore : labels.maximize}
      >
        {isMaximized ? (
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <rect x="0.5" y="2.5" width="7" height="7" />
            <path d="M2.5 2.5v-2h7v7h-2" />
          </svg>
        ) : (
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <rect x="0.5" y="0.5" width="9" height="9" />
          </svg>
        )}
      </button>
      <button type="button" className="k-wc__btn k-wc__btn--close" onClick={onClose} aria-label={labels.close} data-k-tip={labels.close}>
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d="m0.5 0.5 9 9M9.5 0.5l-9 9" />
        </svg>
      </button>
    </div>
  );
};
