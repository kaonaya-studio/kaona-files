import React from 'react';
import { ShortcutKeys } from '../ShortcutKeys';
import type { LucideIcon } from 'lucide-react';

interface ShellNavItemProps {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  /** Folded sidebar: the label moves into a tooltip beside the icon. */
  rail: boolean;
  shortcut?: string;
  onClick: () => void;
  ariaCurrent?: boolean;
  /** Command id for the right-click "Add a shortcut" entry. */
  cmd?: string;
}

/** One sidebar entry: stroke icon, label, optional shortcut; the icon carries the app tint when active. */
export const ShellNavItem: React.FC<ShellNavItemProps> = ({
  icon: Icon,
  label,
  active = false,
  rail,
  shortcut,
  onClick,
  ariaCurrent,
  cmd,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`k-nav__i${active ? ' is-on' : ''}`}
    aria-current={ariaCurrent ? 'page' : undefined}
    data-k-cmd={cmd}
    aria-label={rail ? label : undefined}
    data-k-tip={rail ? label : undefined}
    data-k-tip-side={rail ? 'end' : undefined}
    data-k-tip-kbd={rail ? shortcut : undefined}
  >
    <Icon aria-hidden="true" />
    <span className="k-nav__l">{label}</span>
    {shortcut && <ShortcutKeys value={shortcut} className="k-nav__kbd" />}
  </button>
);

export const ShellNavGroup: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="k-nav__g" role="group" aria-label={label}>
    <div className="k-nav__t">{label}</div>
    {children}
  </div>
);
