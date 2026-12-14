import React from 'react';
import { Capacitor } from '@capacitor/core';
import { FileUp } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { mobileString } from '../../i18n/mobileStrings';

interface MobileExploreViewProps {
  /** The Sources card (this device + added folders), when the native folder plugin is there. */
  sourcesSlot?: React.ReactNode;
  onOpenFile: () => void;
}

/** Explore tab: the phone's folders and the ones added as Sources, then « Open a file… ». */
export const MobileExploreView: React.FC<MobileExploreViewProps> = ({ sourcesSlot, onOpenFile }) => {
  const { language } = useI18n();
  const m = (key: Parameters<typeof mobileString>[1]) => mobileString(language, key);
  const platform = Capacitor.getPlatform();

  return (
    <div className="w-full max-w-2xl mx-auto px-3.5 py-2 space-y-3.5 select-none">
      <div className="px-1">
        <h1 className="text-[22px] font-bold tracking-[-0.02em] text-white">{m('exploreTitle')}</h1>
        <p className="text-[12.5px] text-[var(--k-muted)] leading-snug mt-0.5">
          {sourcesSlot ? (platform === 'android' ? m('exploreSubAndroid') : m('exploreSubIos')) : m('exploreWebOnly')}
        </p>
      </div>

      {sourcesSlot}

      <button
        type="button"
        onClick={onOpenFile}
        data-kaona-son="click"
        className="k-btn w-full py-3 justify-center text-xs font-semibold gap-2"
      >
        <FileUp className="h-4 w-4 text-[var(--k-accent)]" />
        <span>{m('exploreOpenFile')}</span>
      </button>
    </div>
  );
};
