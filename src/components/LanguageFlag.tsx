import React from 'react';
import type { AppLanguageCode } from '../i18n/translations';

// Small flags drawn as inline SVG (30 × 20), so they render the same on every system
// (flag emoji show as two letters on Windows). Shapes are simplified on purpose.
const FLAGS: Record<AppLanguageCode, React.ReactNode> = {
  en: (
    <>
      <rect width="30" height="20" fill="#1f3c88" />
      <path d="M0 0L30 20M30 0L0 20" stroke="#fff" strokeWidth="4" />
      <path d="M0 0L30 20M30 0L0 20" stroke="#c8102e" strokeWidth="1.6" />
      <path d="M15 0V20M0 10H30" stroke="#fff" strokeWidth="6" />
      <path d="M15 0V20M0 10H30" stroke="#c8102e" strokeWidth="3.4" />
    </>
  ),
  fr: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect width="10" height="20" fill="#1f3c88" />
      <rect x="20" width="10" height="20" fill="#d62839" />
    </>
  ),
  es: (
    <>
      <rect width="30" height="20" fill="#c60b1e" />
      <rect y="5" width="30" height="10" fill="#ffc400" />
    </>
  ),
  de: (
    <>
      <rect width="30" height="20" fill="#dd0000" />
      <rect width="30" height="6.7" fill="#111" />
      <rect y="13.3" width="30" height="6.7" fill="#ffce00" />
    </>
  ),
  it: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect width="10" height="20" fill="#009246" />
      <rect x="20" width="10" height="20" fill="#ce2b37" />
    </>
  ),
  pt: (
    <>
      <rect width="30" height="20" fill="#d62828" />
      <rect width="12" height="20" fill="#046a38" />
      <circle cx="12" cy="10" r="4" fill="#ffd400" />
      <circle cx="12" cy="10" r="2" fill="#d62828" />
    </>
  ),
  nl: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect width="30" height="6.7" fill="#ae1c28" />
      <rect y="13.3" width="30" height="6.7" fill="#21468b" />
    </>
  ),
  pl: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect y="10" width="30" height="10" fill="#dc143c" />
    </>
  ),
  tr: (
    <>
      <rect width="30" height="20" fill="#e30a17" />
      <circle cx="11.5" cy="10" r="5" fill="#fff" />
      <circle cx="13" cy="10" r="4" fill="#e30a17" />
      <circle cx="18" cy="10" r="1.8" fill="#fff" />
    </>
  ),
  ru: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect y="6.7" width="30" height="6.7" fill="#0039a6" />
      <rect y="13.3" width="30" height="6.7" fill="#d52b1e" />
    </>
  ),
  ar: (
    <>
      <rect width="30" height="20" fill="#0a6b3a" />
      <rect x="6" y="12.5" width="18" height="1.6" rx="0.8" fill="#fff" />
      <rect x="8" y="6" width="14" height="2.4" rx="1.2" fill="#fff" />
    </>
  ),
  sv: (
    <>
      <rect width="30" height="20" fill="#006aa7" />
      <rect x="9" width="4" height="20" fill="#fecc00" />
      <rect y="8" width="30" height="4" fill="#fecc00" />
    </>
  ),
  ja: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <circle cx="15" cy="10" r="5" fill="#bc002d" />
    </>
  ),
  ko: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <path d="M10.5 10a4.5 4.5 0 0 1 9 0z" fill="#cd2e3a" />
      <path d="M10.5 10a4.5 4.5 0 0 0 9 0z" fill="#0047a0" />
      <path d="M3 3.5h4M3 5.5h4M23 14.5h4M23 16.5h4M23 3.5l4 2M3 14.5l4 2" stroke="#111" strokeWidth="1.1" />
    </>
  ),
  zh: (
    <>
      <rect width="30" height="20" fill="#de2910" />
      <circle cx="6" cy="6" r="2.6" fill="#ffde00" />
      <circle cx="11" cy="3" r="0.9" fill="#ffde00" />
      <circle cx="13" cy="6" r="0.9" fill="#ffde00" />
      <circle cx="13" cy="9.5" r="0.9" fill="#ffde00" />
      <circle cx="11" cy="12" r="0.9" fill="#ffde00" />
    </>
  ),
};

export const LanguageFlag: React.FC<{ code: AppLanguageCode; className?: string }> = ({ code, className }) => (
  <svg
    viewBox="0 0 30 20"
    width="28"
    height="19"
    className={className}
    aria-hidden="true"
    focusable="false"
    style={{ borderRadius: 3, boxShadow: '0 0 0 1px rgba(128,128,128,0.35)', flex: 'none', display: 'block' }}
  >
    {FLAGS[code]}
  </svg>
);
