import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, Lock, Unlock, X } from 'lucide-react';

export interface PendingEncryptedPdfRequest {
  fileName: string;
  pdfBytes: Uint8Array;
  mode: 'new-tab' | 'replace' | 'merge';
  originFilePath?: string;
}

interface PasswordPromptModalProps {
  pendingRequest: PendingEncryptedPdfRequest | null;
  onClose: () => void;
  onUnlockSubmit: (password: string) => Promise<{ ok: boolean; error?: string }>;
}

export const PasswordPromptModal: React.FC<PasswordPromptModalProps> = ({
  pendingRequest,
  onClose,
  onUnlockSubmit,
}) => {
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isUnlocking, setIsUnlocking] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (pendingRequest) {
      setPassword('');
      setShowPassword(false);
      setIsUnlocking(false);
      setErrorMsg(null);
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
    }
  }, [pendingRequest]);

  if (!pendingRequest) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || isUnlocking) return;
    setIsUnlocking(true);
    setErrorMsg(null);
    try {
      const res = await onUnlockSubmit(password);
      if (!res.ok) {
        setErrorMsg(
          res.error || 'Mot de passe incorrect. Veuillez vérifier votre saisie et réessayer.'
        );
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    } finally {
      setIsUnlocking(false);
    }
  };

  return (
    <div
      onClick={() => {
        if (!isUnlocking) onClose();
      }}
      className="fixed inset-0 z-[98] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="k-glass-modal w-full max-w-md p-6 space-y-4 border border-[var(--k-accent)]/35 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center shrink-0">
              <Lock className="h-5 w-5 text-amber-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-white">
                Document PDF protégé par mot de passe
              </h3>
              <p
                className="text-xs text-[var(--k-accent)] font-mono truncate mt-0.5"
                title={pendingRequest.fileName}
              >
                {pendingRequest.fileName}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isUnlocking}
            onClick={onClose}
            className="k-btn k-btn k-btn--icon--ghost p-1"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--k-muted)] leading-relaxed">
          Saisissez le mot de passe d’ouverture de ce fichier. Le déchiffrement s’effectue <strong>100 % en local</strong> sur votre appareil en conservant le texte sélectionnable.
        </p>

        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
            Mot de passe du document
          </label>
          <div className="relative flex items-center">
            <KeyRound className="h-3.5 w-3.5 text-[var(--k-accent)] absolute left-3 pointer-events-none" />
            <input
              ref={inputRef}
              type={showPassword ? 'text' : 'password'}
              value={password}
              disabled={isUnlocking}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Entrez le mot de passe…"
              className="k-input w-full pl-9 pr-9 py-2 text-xs"
              autoFocus
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2.5 text-white/45 hover:text-white transition"
              title={showPassword ? 'Masquer' : 'Afficher le mot de passe'}
            >
              {showPassword ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {errorMsg && (
            <p className="text-[11.5px] text-rose-300 bg-rose-500/12 border border-rose-400/25 rounded-lg px-2.5 py-1.5 mt-1.5">
              {errorMsg}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
          <button
            type="button"
            disabled={isUnlocking}
            onClick={onClose}
            className="k-btn k-btn--ghost py-1.5 px-3.5 text-xs"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={!password || isUnlocking}
            className="k-btn k-btn--primary py-1.5 px-4 text-xs font-semibold"
          >
            {isUnlocking ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Déverrouillage…</span>
              </>
            ) : (
              <>
                <Unlock className="h-3.5 w-3.5" />
                <span>Déverrouiller et ouvrir</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
