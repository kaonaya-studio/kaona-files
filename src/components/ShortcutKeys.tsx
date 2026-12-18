import React from 'react';

/** A shortcut shown as one small key per part ("Ctrl", "Shift", "S"). */
export const ShortcutKeys: React.FC<{ value: string; className?: string }> = ({ value, className }) => (
  <kbd className={`k-keys ${className || ''}`.trim()}>
    {value
      .split(/\s*\+\s*|\s+/)
      .filter(Boolean)
      .map((part, i) => (
        <span key={i} className="k-key">
          {part}
        </span>
      ))}
  </kbd>
);
