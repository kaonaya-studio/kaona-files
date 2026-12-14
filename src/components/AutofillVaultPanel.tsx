import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  UserCheck,
  Edit3,
  Check,
  Plus,
  Trash2,
  Sparkles,
  AlertTriangle,
  GripVertical,
} from 'lucide-react';
import type { AutofillCustomSnippet, AutofillProfile } from '../types/pdf';
import { useI18n } from '../i18n/I18nContext';

const AUTOFILL_STORAGE_KEY = 'kaona_pdf_autofill_vault_v1';

const DEFAULT_PROFILE: AutofillProfile = {
  fullName: '',
  role: '',
  company: '',
  city: '',
  address: '',
  email: '',
  phone: '',
  website: '',
  customSnippets: [
    { id: 'sn_lu', label: 'Lu et approuvé', value: 'Lu et approuvé' },
    { id: 'sn_accord', label: 'Bon pour accord', value: 'Bon pour accord' },
    { id: 'sn_fait', label: 'Fait à … le …', value: 'Fait à {city}, le {date}' },
    { id: 'sn_conforme', label: 'Certifié conforme', value: 'Certifié conforme à l’original' },
  ],
};

function passesLuhnCheck(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = parseInt(digits[i], 10);
    if (shouldDouble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return sum > 0 && sum % 10 === 0;
}

/**
 * Privacy Shield: blocks sensitive financial, identity, or secret credentials
 * from ever being stored in the Smart Autofill Vault.
 */
export function detectSensitiveDataReason(raw: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;

  const compactUpper = trimmed.replace(/\s+/g, '').toUpperCase();

  // 1. IBAN pattern (e.g. FR76..., DE89..., BE68...)
  if (/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(compactUpper) || /\bFR\d{2}[A-Z0-9]{23}\b/.test(compactUpper)) {
    return 'IBAN';
  }

  // 2. Bank card number (13–19 digits with Luhn validity, excluding standard 10–12 digit phone numbers)
  const digitsOnly = trimmed.replace(/[\s.-]/g, '');
  if (/^\d{15,19}$/.test(digitsOnly) && passesLuhnCheck(digitsOnly)) {
    return 'Card';
  }
  if (/^(?:4\d{3}|5[1-5]\d{2}|3[47]\d{2})\d{9,12}$/.test(digitsOnly) && passesLuhnCheck(digitsOnly)) {
    return 'Card';
  }

  // 3. French NIR / Sécurité sociale (13 or 15 digits starting with 1 or 2 + birth month)
  if (/^[12]\d{2}(?:0[1-9]|1[0-2]|2[AB]|[2-9]\d)\d{8,10}$/i.test(compactUpper)) {
    return 'NIR';
  }

  // 4. US SSN (XXX-XX-XXXX)
  if (/^\d{3}-\d{2}-\d{4}$/.test(trimmed)) {
    return 'SSN';
  }

  // 5. Explicit password / PIN / CVV / secret API key markers
  if (
    /\b(password|mot\s*de\s*passe|code\s*pin|cryptogramme|cvv|cvc|iban|bic\s*:|sk-[a-z0-9]{16,})\b/i.test(
      trimmed
    )
  ) {
    return 'Secret';
  }

  return null;
}

export function loadAutofillProfile(): AutofillProfile {
  try {
    const raw = localStorage.getItem(AUTOFILL_STORAGE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    const parsed = JSON.parse(raw) as Partial<AutofillProfile>;
    return {
      fullName: typeof parsed.fullName === 'string' ? parsed.fullName : '',
      role: typeof parsed.role === 'string' ? parsed.role : '',
      company: typeof parsed.company === 'string' ? parsed.company : '',
      city: typeof parsed.city === 'string' ? parsed.city : '',
      address: typeof parsed.address === 'string' ? parsed.address : '',
      email: typeof parsed.email === 'string' ? parsed.email : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      website: typeof parsed.website === 'string' ? parsed.website : '',
      customSnippets: Array.isArray(parsed.customSnippets)
        ? parsed.customSnippets
        : DEFAULT_PROFILE.customSnippets,
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function resolveAutofillSnippetValue(
  template: string,
  profile: AutofillProfile,
  localeBcp47: string
): string {
  const todayStr = new Date().toLocaleDateString(localeBcp47 || 'fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  return template
    .replace(/\{date\}/gi, todayStr)
    .replace(/\{city\}/gi, profile.city.trim() || '…')
    .replace(/\{name\}/gi, profile.fullName.trim() || '');
}

interface AutofillVaultPanelProps {
  activePageNumber: number;
  fillableFormFieldCount: number;
  onPlaceSnippetText: (text: string) => void;
  onAutofillPdfForms: (profile: AutofillProfile) => void;
}

export const AutofillVaultPanel: React.FC<AutofillVaultPanelProps> = ({
  activePageNumber,
  fillableFormFieldCount,
  onPlaceSnippetText,
  onAutofillPdfForms,
}) => {
  const { t, localeBcp47, language } = useI18n();
  const [profile, setProfile] = useState<AutofillProfile>(() => loadAutofillProfile());
  const [isEditing, setIsEditing] = useState<boolean>(() => {
    const p = loadAutofillProfile();
    return !p.fullName && !p.email && !p.company;
  });
  const [blockedAlert, setBlockedAlert] = useState<string | null>(null);
  const [newSnippetLabel, setNewSnippetLabel] = useState('');
  const [newSnippetValue, setNewSnippetValue] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(AUTOFILL_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // ignore storage quota
    }
  }, [profile]);

  const updateSafeField = (field: keyof Omit<AutofillProfile, 'customSnippets'>, nextVal: string) => {
    const blocked = detectSensitiveDataReason(nextVal);
    if (blocked) {
      setBlockedAlert(t('autofill.blockedWarning'));
      return;
    }
    setBlockedAlert(null);
    setProfile((prev) => ({ ...prev, [field]: nextVal }));
  };

  const handleAddCustomSnippet = () => {
    const val = newSnippetValue.trim();
    const lbl = (newSnippetLabel.trim() || val).slice(0, 36);
    if (!val) return;
    if (detectSensitiveDataReason(val) || detectSensitiveDataReason(lbl)) {
      setBlockedAlert(t('autofill.blockedWarning'));
      return;
    }
    setBlockedAlert(null);
    const item: AutofillCustomSnippet = {
      id: `sn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: lbl,
      value: val.slice(0, 180),
    };
    setProfile((prev) => ({
      ...prev,
      customSnippets: [...prev.customSnippets, item],
    }));
    setNewSnippetLabel('');
    setNewSnippetValue('');
  };

  const handleRemoveSnippet = (id: string) => {
    setProfile((prev) => ({
      ...prev,
      customSnippets: prev.customSnippets.filter((s) => s.id !== id),
    }));
  };

  const isFr = language === 'fr';

  const contactChips = useMemo(() => {
    const list: Array<{ key: string; label: string; value: string }> = [];
    if (profile.fullName.trim()) {
      list.push({ key: 'name', label: isFr ? 'Nom' : 'Name', value: profile.fullName.trim() });
    }
    if (profile.role.trim()) {
      list.push({ key: 'role', label: isFr ? 'Fonction' : 'Role', value: profile.role.trim() });
    }
    if (profile.company.trim()) {
      list.push({ key: 'company', label: isFr ? 'Société' : 'Company', value: profile.company.trim() });
    }
    if (profile.address.trim()) {
      list.push({ key: 'address', label: isFr ? 'Adresse' : 'Address', value: profile.address.trim() });
    }
    if (profile.city.trim()) {
      list.push({ key: 'city', label: isFr ? 'Ville' : 'City', value: profile.city.trim() });
    }
    if (profile.email.trim()) {
      list.push({ key: 'email', label: 'E-mail', value: profile.email.trim() });
    }
    if (profile.phone.trim()) {
      list.push({ key: 'phone', label: isFr ? 'Tél.' : 'Phone', value: profile.phone.trim() });
    }
    if (profile.website.trim()) {
      list.push({ key: 'web', label: 'Web', value: profile.website.trim() });
    }
    return list;
  }, [profile, isFr]);

  return (
    <div
      className="rounded-xl border p-3 space-y-2.5"
      style={{
        background: 'var(--k-surface)',
        borderColor: 'var(--k-border)',
      }}
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <UserCheck className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--k-accent)' }} />
          <span className="text-[11.5px] font-semibold truncate">{t('autofill.title')}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            title={t('autofill.privacyNotice')}
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-medium border"
            style={{
              background: 'rgba(16, 185, 129, 0.1)',
              borderColor: 'rgba(16, 185, 129, 0.28)',
              color: '#6ee7b7',
            }}
          >
            <ShieldCheck className="w-2.5 h-2.5" />
            {t('autofill.privacyBadge')}
          </span>
          <button
            type="button"
            onClick={() => {
              setBlockedAlert(null);
              setIsEditing((v) => !v);
            }}
            className="k-btn px-2 py-1 rounded-lg text-[10.5px] flex items-center gap-1"
          >
            {isEditing ? (
              <>
                <Check className="w-3 h-3" />
                {t('autofill.doneEditing')}
              </>
            ) : (
              <>
                <Edit3 className="w-3 h-3" />
                {t('autofill.editProfile')}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Privacy Notice or Active Sensitivity Shield Warning */}
      {blockedAlert ? (
        <div
          className="flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-[10.5px] border"
          style={{
            background: 'rgba(245, 158, 11, 0.12)',
            borderColor: 'rgba(245, 158, 11, 0.35)',
            color: '#fcd34d',
          }}
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{blockedAlert}</span>
        </div>
      ) : isEditing ? (
        <p className="text-[10px] leading-relaxed" style={{ color: 'var(--k-fg-muted)' }}>
          {t('autofill.privacyNotice')}
        </p>
      ) : null}

      {/* Edit Mode Form */}
      {isEditing ? (
        <div className="space-y-2 pt-0.5">
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              value={profile.fullName}
              onChange={(e) => updateSafeField('fullName', e.target.value)}
              placeholder={isFr ? 'Nom complet' : 'Full name'}
              className="k-input rounded-lg px-2.5 py-1.5 text-[11px]"
            />
            <input
              type="text"
              value={profile.role}
              onChange={(e) => updateSafeField('role', e.target.value)}
              placeholder={isFr ? 'Fonction / Titre' : 'Role / Title'}
              className="k-input rounded-lg px-2.5 py-1.5 text-[11px]"
            />
            <input
              type="text"
              value={profile.company}
              onChange={(e) => updateSafeField('company', e.target.value)}
              placeholder={isFr ? 'Société / Organisation' : 'Company'}
              className="k-input rounded-lg px-2.5 py-1.5 text-[11px]"
            />
            <input
              type="text"
              value={profile.city}
              onChange={(e) => updateSafeField('city', e.target.value)}
              placeholder={isFr ? 'Ville (ex: Lyon)' : 'City'}
              className="k-input rounded-lg px-2.5 py-1.5 text-[11px]"
            />
          </div>
          <input
            type="text"
            value={profile.address}
            onChange={(e) => updateSafeField('address', e.target.value)}
            placeholder={isFr ? 'Adresse postale professionnelle / courante' : 'Street address'}
            className="k-input w-full rounded-lg px-2.5 py-1.5 text-[11px]"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              value={profile.email}
              onChange={(e) => updateSafeField('email', e.target.value)}
              placeholder="contact@exemple.fr"
              className="k-input rounded-lg px-2.5 py-1.5 text-[11px]"
            />
            <input
              type="text"
              value={profile.phone}
              onChange={(e) => updateSafeField('phone', e.target.value)}
              placeholder={isFr ? 'Téléphone' : 'Phone'}
              className="k-input rounded-lg px-2.5 py-1.5 text-[11px]"
            />
          </div>

          {/* Add Custom Reusable Mention */}
          <div
            className="pt-2 border-t space-y-1.5"
            style={{ borderColor: 'var(--k-border)' }}
          >
            <div className="text-[10px] font-medium" style={{ color: 'var(--k-fg-muted)' }}>
              {isFr
                ? 'Mentions rapides personnalisées ({date}, {city}) :'
                : 'Custom quick mentions ({date}, {city}):'}
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newSnippetValue}
                onChange={(e) => setNewSnippetValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomSnippet();
                  }
                }}
                placeholder={isFr ? 'Ex : Bon pour accord le {date}' : 'e.g. Approved on {date}'}
                className="k-input flex-1 rounded-lg px-2.5 py-1 text-[11px]"
              />
              <button
                type="button"
                onClick={handleAddCustomSnippet}
                className="k-btn px-2 py-1 rounded-lg text-[11px]"
                title={isFr ? 'Ajouter la mention' : 'Add snippet'}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* 1-Click Auto-Fill AcroForm Fields when PDF contains interactive forms */}
      {fillableFormFieldCount > 0 && (
        <button
          type="button"
          onClick={() => onAutofillPdfForms(profile)}
          className="k-btn-accent w-full py-1.5 px-3 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {t('autofill.fillFormsBtn', { count: fillableFormFieldCount })}
        </button>
      )}

      {/* Draggable & Clickable Chips */}
      <div className="space-y-1.5">
        {contactChips.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {contactChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-kaona-autofill', chip.value);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => onPlaceSnippetText(chip.value)}
                title={`${chip.label} : ${chip.value} — ${t('autofill.hintClickOrDrag', {
                  page: activePageNumber,
                })}`}
                className="group inline-flex items-center gap-1 max-w-full rounded-lg px-2 py-1 text-[10.5px] border transition-colors hover:border-[var(--k-border-strong)] cursor-grab active:cursor-grabbing"
                style={{
                  background: 'var(--k-surface-2)',
                  borderColor: 'var(--k-border)',
                  color: 'var(--k-fg)',
                }}
              >
                <GripVertical
                  className="w-2.5 h-2.5 shrink-0 opacity-45 group-hover:opacity-90"
                  style={{ color: 'var(--k-fg-muted)' }}
                />
                <span className="font-medium shrink-0" style={{ color: 'var(--k-fg-muted)' }}>
                  {chip.label}:
                </span>
                <span className="truncate max-w-[140px]">{chip.value}</span>
              </button>
            ))}
          </div>
        )}

        {/* Reusable Wording Mentions */}
        <div className="flex flex-wrap gap-1">
          {profile.customSnippets.map((sn) => {
            const resolved = resolveAutofillSnippetValue(sn.value, profile, localeBcp47);
            return (
              <div
                key={sn.id}
                className="inline-flex items-center rounded-lg border overflow-hidden"
                style={{
                  background: 'var(--k-bg-elevated)',
                  borderColor: 'var(--k-border)',
                }}
              >
                <button
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-kaona-autofill', resolved);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() => onPlaceSnippetText(resolved)}
                  title={`${resolved} — ${t('autofill.hintClickOrDrag', {
                    page: activePageNumber,
                  })}`}
                  className="px-2 py-1 text-[10.5px] hover:bg-white/5 transition-colors truncate max-w-[195px] cursor-grab active:cursor-grabbing"
                >
                  “{resolved}”
                </button>
                {isEditing && (
                  <button
                    type="button"
                    onClick={() => handleRemoveSnippet(sn.id)}
                    className="px-1.5 py-1 text-rose-400 hover:bg-rose-500/15 border-l"
                    style={{ borderColor: 'var(--k-border)' }}
                    title={t('inspector.delete')}
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="text-[9.5px]" style={{ color: 'var(--k-fg-subtle)' }}>
          {t('autofill.hintClickOrDrag', { page: activePageNumber })}
        </div>
      </div>
    </div>
  );
};
