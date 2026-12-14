import React from 'react';
import { Compass, Home, LayoutGrid, Minimize2, Settings } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { mobileString, type MobileStringKey } from '../../i18n/mobileStrings';

export type MobileHomeTab = 'home' | 'tools' | 'explore' | 'compress';

interface MobileTabBarProps {
  active: MobileHomeTab;
  onSelect: (tab: MobileHomeTab) => void;
  /** Settings open as a sheet over the current tab; the item shows as active while it is open. */
  settingsOpen: boolean;
  onOpenSettings: () => void;
}

const ITEMS: Array<{ id: MobileHomeTab | 'settings'; label: MobileStringKey; Icon: typeof Home }> = [
  { id: 'home', label: 'tabHome', Icon: Home },
  { id: 'tools', label: 'tabTools', Icon: LayoutGrid },
  { id: 'explore', label: 'tabExplore', Icon: Compass },
  { id: 'compress', label: 'tabCompress', Icon: Minimize2 },
  { id: 'settings', label: 'tabSettings', Icon: Settings },
];

/**
 * Floating pill tab bar of the phone home (as in Kaona Flow on iPhone): five entries, Explore in
 * the middle. It lives below the modals (z-120) and the Sources explorer (z-1000), which cover it.
 */
export const MobileTabBar: React.FC<MobileTabBarProps> = ({ active, onSelect, settingsOpen, onOpenSettings }) => {
  const { language } = useI18n();

  return (
    <nav
      aria-label={mobileString(language, 'navLabel')}
      className="k-tabpill md:hidden"
      style={{ bottom: 'calc(max(10px, var(--k-safe-bottom, 0px)) + 2px)' }}
    >
      {ITEMS.map(({ id, label, Icon }) => {
        const isSettings = id === 'settings';
        const isActive = isSettings ? settingsOpen : !settingsOpen && active === id;
        const isCenter = id === 'explore';
        return (
          <button
            key={id}
            type="button"
            data-kaona-son="click"
            aria-current={isActive ? 'page' : undefined}
            onClick={() => (isSettings ? onOpenSettings() : onSelect(id as MobileHomeTab))}
            className={`k-tabpill__item${isActive ? ' is-active' : ''}${isCenter ? ' k-tabpill__item--center' : ''}`}
          >
            <span className="k-tabpill__icon">
              <Icon className={isCenter ? 'h-[21px] w-[21px]' : 'h-[19px] w-[19px]'} strokeWidth={isActive ? 2.3 : 1.9} />
            </span>
            <span className="k-tabpill__label">{mobileString(language, label)}</span>
          </button>
        );
      })}
    </nav>
  );
};

/** Height the content must keep free under it (pill + its gap above the home indicator). */
export const MOBILE_TAB_BAR_CLEARANCE = 'calc(max(10px, var(--k-safe-bottom, 0px)) + 88px)';
