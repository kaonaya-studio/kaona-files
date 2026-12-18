import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Volume2,
  Play,
  Pause,
  Square,
  SkipBack,
  SkipForward,
  Sparkles,
  Globe,
  X,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import type { LoadedSourceDoc, PageDescriptor } from '../types/pdf';
import { extractPageSentencesForVoiceReader } from '../utils/pdfSmartSuite';
import { useI18n } from '../i18n/I18nContext';
import { KaonaSelect } from './KaonaSelect';

interface VoiceReaderBarProps {
  isOpen: boolean;
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  activePageIndex: number;
  onSelectPageIndex: (pageIdx: number) => void;
  onClose: () => void;
}

const LANGUAGE_FILTERS = [
  { id: 'all', label: 'Toutes les langues' },
  { id: 'fr', label: '🇫🇷 Français (FR / CA / BE / CH)' },
  { id: 'en', label: '🇬🇧/🇺🇸 English (US / UK / AU)' },
  { id: 'es', label: '🇪🇸 Español (ES / MX)' },
  { id: 'de', label: '🇩🇪 Deutsch (DE)' },
  { id: 'it', label: '🇮🇹 Italiano (IT)' },
  { id: 'pt', label: '🇵🇹 Português (PT / BR)' },
];

export const VoiceReaderBar: React.FC<VoiceReaderBarProps> = ({
  isOpen,
  sourceDocs,
  pages,
  activePageIndex,
  onSelectPageIndex,
  onClose,
}) => {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [langFilter, setLangFilter] = useState<string>('all');
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>('');
  const [rate, setRate] = useState<number>(1.05);
  const [pitch, setPitch] = useState<number>(1.0);
  const [autoNextPage, setAutoNextPage] = useState<boolean>(true);
  const [expandedDetails, setExpandedDetails] = useState<boolean>(false);

  const [sentences, setSentences] = useState<string[]>([]);
  const [detectedLang, setDetectedLang] = useState<string>('fr-FR');
  const [currentSentenceIdx, setCurrentSentenceIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);

  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const { language } = useI18n();
  const shouldContinueRef = useRef<boolean>(false);

  // Load system & neural voices
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices() || [];
      const prefLang = (language || 'en').toLowerCase();
      // Sort neural / natural voices first, then active UI language first
      const sorted = [...list].sort((a, b) => {
        const aPref = a.lang.toLowerCase().startsWith(prefLang) ? 1 : 0;
        const bPref = b.lang.toLowerCase().startsWith(prefLang) ? 1 : 0;
        if (aPref !== bPref) return bPref - aPref;
        const aNeural = /natural|neural|online|premium/i.test(a.name) ? 1 : 0;
        const bNeural = /natural|neural|online|premium/i.test(b.name) ? 1 : 0;
        if (aNeural !== bNeural) return bNeural - aNeural;
        return a.name.localeCompare(b.name);
      });
      setVoices(sorted);

      if (!selectedVoiceUri && sorted.length > 0) {
        const bestMatch =
          sorted.find(
            (v) =>
              v.lang.toLowerCase().startsWith(prefLang) &&
              /natural|neural|online|premium|aria|jenny|guy|denise|henri/i.test(v.name)
          ) ||
          sorted.find((v) => v.lang.toLowerCase().startsWith(prefLang)) ||
          sorted.find((v) => v.lang.toLowerCase().startsWith('en')) ||
          sorted[0];
        if (bestMatch) setSelectedVoiceUri(bestMatch.voiceURI);
      }
    };

    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, [selectedVoiceUri, language]);

  // Extract sentences whenever activePageIndex or sourceDocs change
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    extractPageSentencesForVoiceReader(sourceDocs, pages, activePageIndex).then(
      (res) => {
        if (cancelled) return;
        setSentences(res.sentences);
        setDetectedLang(res.detectedLang);
        setCurrentSentenceIdx(0);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [isOpen, sourceDocs, pages, activePageIndex]);

  // Stop speech when closed or unmounted
  useEffect(() => {
    if (!isOpen && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      shouldContinueRef.current = false;
      window.speechSynthesis.cancel();
      setIsPlaying(false);
      setIsPaused(false);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        shouldContinueRef.current = false;
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const filteredVoices = voices.filter((v) => {
    if (langFilter === 'all') return true;
    return v.lang.toLowerCase().startsWith(langFilter);
  });

  const speakSentenceAtIndex = useCallback(
    (idx: number, pageSentences: string[]) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();

      if (idx < 0 || idx >= pageSentences.length) {
        setIsPlaying(false);
        setIsPaused(false);
        shouldContinueRef.current = false;
        return;
      }

      const textToRead = pageSentences[idx];
      const u = new SpeechSynthesisUtterance(textToRead);
      const chosenVoice =
        voices.find((v) => v.voiceURI === selectedVoiceUri) ||
        voices.find((v) =>
          v.lang.toLowerCase().startsWith(detectedLang.slice(0, 2).toLowerCase())
        ) ||
        voices[0];

      if (chosenVoice) {
        u.voice = chosenVoice;
        u.lang = chosenVoice.lang;
      } else {
        u.lang = detectedLang || 'fr-FR';
      }

      u.rate = rate;
      u.pitch = pitch;

      u.onend = () => {
        if (!shouldContinueRef.current) return;
        if (idx + 1 < pageSentences.length) {
          setCurrentSentenceIdx(idx + 1);
          speakSentenceAtIndex(idx + 1, pageSentences);
        } else if (autoNextPage && activePageIndex + 1 < pages.length) {
          // Move to next page and auto-read
          const nextPage = activePageIndex + 1;
          onSelectPageIndex(nextPage);
          extractPageSentencesForVoiceReader(sourceDocs, pages, nextPage).then(
            (nextRes) => {
              setSentences(nextRes.sentences);
              setDetectedLang(nextRes.detectedLang);
              setCurrentSentenceIdx(0);
              if (nextRes.sentences.length > 0 && shouldContinueRef.current) {
                speakSentenceAtIndex(0, nextRes.sentences);
              } else {
                setIsPlaying(false);
                shouldContinueRef.current = false;
              }
            }
          );
        } else {
          setIsPlaying(false);
          setIsPaused(false);
          shouldContinueRef.current = false;
        }
      };

      u.onerror = () => {
        setIsPlaying(false);
        setIsPaused(false);
      };

      activeUtteranceRef.current = u;
      shouldContinueRef.current = true;
      setIsPlaying(true);
      setIsPaused(false);
      window.speechSynthesis.speak(u);
    },
    [
      voices,
      selectedVoiceUri,
      detectedLang,
      rate,
      pitch,
      autoNextPage,
      activePageIndex,
      pages,
      sourceDocs,
      onSelectPageIndex,
    ]
  );

  const handleTogglePlayPause = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (isPlaying && !isPaused) {
      window.speechSynthesis.pause();
      setIsPaused(true);
    } else if (isPlaying && isPaused) {
      window.speechSynthesis.resume();
      setIsPaused(false);
    } else {
      speakSentenceAtIndex(currentSentenceIdx, sentences);
    }
  };

  const handleStop = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    shouldContinueRef.current = false;
    window.speechSynthesis.cancel();
    setIsPlaying(false);
    setIsPaused(false);
  };

  const handleStepSentence = (delta: number) => {
    const nextIdx = Math.max(
      0,
      Math.min(Math.max(0, sentences.length - 1), currentSentenceIdx + delta)
    );
    setCurrentSentenceIdx(nextIdx);
    if (isPlaying) {
      speakSentenceAtIndex(nextIdx, sentences);
    }
  };

  if (!isOpen) return null;

  const currentSentenceText =
    sentences[currentSentenceIdx] || 'Aucun texte détecté sur cette page.';

  return (
    <div className="k-glass-modal border-t border-[rgba(var(--k-accent-rgb),0.38)] bg-[#0c0d13]/95 backdrop-blur-xl px-4 py-2.5 shadow-2xl z-30">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: Title & Transport Controls */}
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-2 pr-2 border-r border-white/10">
            <div className="h-8 w-8 rounded-xl bg-[rgba(var(--k-accent-rgb),0.16)] border border-[rgba(var(--k-accent-rgb),0.35)] flex items-center justify-center text-[var(--k-accent)]">
              <Volume2 className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-white">
                  Lecteur Vocal & Synthèse Audio
                </span>
                <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  {detectedLang}
                </span>
              </div>
              <div className="text-[10.5px] text-[var(--k-dim)]">
                Page {activePageIndex + 1}/{pages.length} • Phrase{' '}
                {sentences.length > 0 ? currentSentenceIdx + 1 : 0}/{sentences.length}
              </div>
            </div>
          </div>

          {/* Transport buttons */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleStepSentence(-1)}
              disabled={currentSentenceIdx <= 0}
              className="k-btn k-btn--icon p-1.5"
              title="Phrase précédente"
            >
              <SkipBack className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={handleTogglePlayPause}
              className="k-btn k-btn--primary px-3 py-1.5 text-xs font-semibold"
              title={isPlaying && !isPaused ? 'Mettre en pause' : 'Lire à voix haute'}
            >
              {isPlaying && !isPaused ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  {isPaused ? 'Reprendre' : 'Écouter'}
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleStop}
              disabled={!isPlaying && !isPaused}
              className="k-btn k-btn--icon p-1.5 text-rose-300"
              title="Arrêter la lecture"
            >
              <Square className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => handleStepSentence(1)}
              disabled={currentSentenceIdx >= sentences.length - 1}
              className="k-btn k-btn--icon p-1.5"
              title="Phrase suivante"
            >
              <SkipForward className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Center: Voice Model & Language Selector + Speed */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Globe className="h-3.5 w-3.5 text-[var(--k-accent)]" />
            <KaonaSelect
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value)}
              className="k-input py-1 px-2 text-[11px]"
              title="Filtrer les modèles de voix par langue"
            >
              {LANGUAGE_FILTERS.map((lf) => (
                <option key={lf.id} value={lf.id}>
                  {lf.label}
                </option>
              ))}
            </KaonaSelect>
          </div>

          <KaonaSelect
            value={selectedVoiceUri}
            onChange={(e) => {
              setSelectedVoiceUri(e.target.value);
              if (isPlaying) {
                setTimeout(() => speakSentenceAtIndex(currentSentenceIdx, sentences), 40);
              }
            }}
            className="k-input py-1 px-2.5 text-[11px] max-w-[250px]"
            title="Choisir le modèle de voix (Neuronale / SAPI5 locale)"
          >
            {filteredVoices.length === 0 ? (
              <option value="">Voix système par défaut ({detectedLang})</option>
            ) : (
              filteredVoices.map((v) => {
                const isNeural = /natural|neural|online/i.test(v.name);
                return (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {isNeural ? '[Neuronale] ' : ''}
                    {v.name} ({v.lang})
                  </option>
                );
              })
            )}
          </KaonaSelect>

          {/* Speed selector */}
          <KaonaSelect
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
            className="k-input py-1 px-2 text-[11px]"
            title="Vitesse de lecture"
          >
            <option value={0.75}>0.75× (Lent)</option>
            <option value={0.9}>0.90× (Posé)</option>
            <option value={1.0}>1.00× (Normal)</option>
            <option value={1.05}>1.05× (Fluide)</option>
            <option value={1.25}>1.25× (Rapide)</option>
            <option value={1.5}>1.50× (Accéléré)</option>
            <option value={1.75}>1.75× (Turbo)</option>
            <option value={2.0}>2.00× (Max)</option>
          </KaonaSelect>

          <label className="flex items-center gap-1.5 text-[11px] text-[var(--k-muted)] cursor-pointer px-1.5">
            <input
              type="checkbox"
              checked={autoNextPage}
              onChange={(e) => setAutoNextPage(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--k-accent)]"
            />
            <span>Enchaîner les pages</span>
          </label>
        </div>

        {/* Right: Info toggle & Close */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setExpandedDetails((prev) => !prev)}
            className="k-btn py-1 px-2 text-[11px]"
            title="Voir les modèles de voix et le sous-titrage complet"
          >
            <Sparkles className="h-3 w-3 text-[var(--k-accent)]" />
            Modèles & Texte
            {expandedDetails ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronUp className="h-3 w-3" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="k-btn k-btn k-btn--icon--ghost p-1"
            title="Fermer le lecteur vocal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Live spoken sentence subtitle bar */}
      <div className="mt-2 rounded-lg bg-black/45 border border-white/10 px-3 py-1.5 flex items-center justify-between gap-3">
        <div className="text-xs text-amber-100/95 truncate">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--k-accent)] mr-2">
            En lecture :
          </span>
          « {currentSentenceText} »
        </div>
        {expandedDetails && (
          <div className="flex items-center gap-2 shrink-0 text-[11px] text-[var(--k-dim)]">
            <span>Timbre :</span>
            <input
              type="range"
              min={0.75}
              max={1.25}
              step={0.05}
              value={pitch}
              onChange={(e) => setPitch(Number(e.target.value))}
              className="w-20 accent-[var(--k-accent)]"
            />
          </div>
        )}
      </div>

      {/* Expanded Details about Voice Models & Supported Languages */}
      {expandedDetails && (
        <div className="mt-2 grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px] pt-2 border-t border-white/10">
          <div className="k-glass-card p-2.5">
            <div className="font-semibold text-[var(--k-accent)] mb-0.5">
              Modèles Neuronaux (Natural Voices)
            </div>
            <p className="text-[var(--k-dim)] leading-relaxed">
              Compatible avec les voix neuronales haute fidélité 24 kHz de Windows 11 / Chromium (
              <strong className="text-white/90">
                Microsoft Denise, Henri, Eloise, Jenny, Ryan, Sonia
              </strong>
              ) ainsi que les voix hors-ligne <strong className="text-white/90">SAPI5 (Hortense, Paul, Julie)</strong>.
            </p>
          </div>
          <div className="k-glass-card p-2.5">
            <div className="font-semibold text-emerald-300 mb-0.5">
              Multi-Langues & Détection Auto
            </div>
            <p className="text-[var(--k-dim)] leading-relaxed">
              Détecte automatiquement la langue de chaque page (Français, Anglais, Espagnol,
              Allemand, Italien, Portugais...) et adapte la prononciation.{' '}
              <strong className="text-white/90">{voices.length} voix détectées</strong> sur ton PC.
            </p>
          </div>
          <div className="k-glass-card p-2.5 max-h-24 overflow-y-auto">
            <div className="font-semibold text-white mb-1">
              Phrases de la Page {activePageIndex + 1} (cliquer pour lire) :
            </div>
            <div className="space-y-1">
              {sentences.map((s, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setCurrentSentenceIdx(idx);
                    speakSentenceAtIndex(idx, sentences);
                  }}
                  className={`block w-full text-start truncate px-1.5 py-0.5 rounded text-[10.5px] ${
                    idx === currentSentenceIdx
                      ? 'bg-[rgba(var(--k-accent-rgb),0.22)] text-white font-semibold'
                      : 'text-[var(--k-muted)] hover:bg-white/5'
                  }`}
                >
                  {idx + 1}. {s}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
