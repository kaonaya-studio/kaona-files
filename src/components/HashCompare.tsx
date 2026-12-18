import React, { useId, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { mobileString } from '../i18n/mobileStrings';
import { compareSha256 } from '../utils/fileHash';

/** Field to paste the fingerprint published with a file, and the local verdict. */
export const HashCompare: React.FC<{ actual: string }> = ({ actual }) => {
  const { language } = useI18n();
  const id = useId();
  const [expected, setExpected] = useState('');
  const result = compareSha256(expected, actual);
  return (
    <div className="space-y-1.5" data-testid="hash-compare">
      <label htmlFor={id} className="block text-[11px] text-white/45">
        {mobileString(language, 'hashExpected')}
      </label>
      <input
        id={id}
        type="text"
        value={expected}
        onChange={(e) => setExpected(e.target.value)}
        placeholder={mobileString(language, 'hashExpectedHint')}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        dir="ltr"
        className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 font-mono text-[11px] text-white/85 placeholder:text-white/30 outline-none focus:border-[var(--k-accent)]"
        data-testid="hash-expected"
      />
      <div aria-live="polite" data-testid="hash-result" data-result={result}>
        {result === 'match' && (
          <p className="flex items-center gap-1.5 text-[12px] text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            {mobileString(language, 'hashMatch')}
          </p>
        )}
        {result === 'mismatch' && (
          <p className="flex items-center gap-1.5 text-[12px] text-amber-200/90">
            <XCircle className="h-3.5 w-3.5 shrink-0" />
            {mobileString(language, 'hashMismatch')}
          </p>
        )}
        {result === 'invalid' && <p className="text-[12px] text-white/50">{mobileString(language, 'hashInvalid')}</p>}
      </div>
    </div>
  );
};
