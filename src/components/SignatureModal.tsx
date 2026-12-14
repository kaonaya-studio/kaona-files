import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  PenTool,
  Type,
  Upload,
  Check,
  Trash2,
  RotateCcw,
  Sparkles,
  BookmarkCheck,
  Sliders,
  Download,
  HardDrive,
} from 'lucide-react';
import {
  SIGNATURE_COLORS,
  SIGNATURE_FONTS,
  SignatureCategory,
  SignatureItem,
  SignatureMode,
} from '../types/pdf';
import {
  autoCropCanvas,
  processUploadedSignatureImage,
  renderLetteredSignature,
} from '../utils/signatureRenderer';
import { KaonaDrawnCheck, playKaonaSound } from '../utils/kaonaKit';

interface SignatureModalProps {
  isOpen: boolean;
  initialCategory?: SignatureCategory;
  initialMode?: SignatureMode;
  vault: SignatureItem[];
  onClose: () => void;
  onSaveSignature: (item: SignatureItem, placeImmediately: boolean) => void;
  onImportVaultItems?: (items: SignatureItem[]) => void;
  onSelectFromVault: (item: SignatureItem) => void;
  onDeleteFromVault: (id: string) => void;
}

interface StrokePoint {
  x: number;
  y: number;
}

export const SignatureModal: React.FC<SignatureModalProps> = ({
  isOpen,
  initialCategory = 'signature',
  initialMode = 'lettered',
  vault,
  onClose,
  onSaveSignature,
  onImportVaultItems,
  onSelectFromVault,
  onDeleteFromVault,
}) => {
  const [category, setCategory] = useState<SignatureCategory>(initialCategory);
  const [mode, setMode] = useState<SignatureMode>(initialMode);
  const [color, setColor] = useState<string>(SIGNATURE_COLORS[0].value);
  const [customSigLabel, setCustomSigLabel] = useState<string>('');

  const [typedText, setTypedText] = useState<string>(
    initialCategory === 'initials' ? 'M. D.' : 'Marie Dupont'
  );
  const [selectedFontId, setSelectedFontId] = useState<string>(SIGNATURE_FONTS[0].id);
  const [slantDeg, setSlantDeg] = useState<number>(-4);
  const [withFlourish, setWithFlourish] = useState<boolean>(true);

  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [penWidth, setPenWidth] = useState<number>(3.8);
  const [strokes, setStrokes] = useState<StrokePoint[][]>([]);
  const currentStrokeRef = useRef<StrokePoint[]>([]);

  const [rawUploadSrc, setRawUploadSrc] = useState<string | null>(null);
  const [processedUploadSrc, setProcessedUploadSrc] = useState<string | null>(null);
  const [bgThreshold, setBgThreshold] = useState<number>(205);
  const [recolorUpload, setRecolorUpload] = useState<boolean>(true);
  const importVaultInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setCategory(initialCategory);
    setMode(initialMode);
    if (initialCategory === 'initials' && typedText === 'Marie Dupont') {
      setTypedText('M. D.');
      setWithFlourish(false);
    } else if (initialCategory === 'signature' && typedText === 'M. D.') {
      setTypedText('Marie Dupont');
      setWithFlourish(true);
    }
  }, [initialCategory, initialMode, isOpen]);

  useEffect(() => {
    if (mode !== 'drawn') return;
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = penWidth * 2;

    for (const stroke of strokes) {
      if (stroke.length === 0) continue;
      if (stroke.length === 1) {
        ctx.beginPath();
        ctx.arc(stroke[0].x, stroke[0].y, penWidth, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length - 1; i++) {
        const midX = (stroke[i].x + stroke[i + 1].x) / 2;
        const midY = (stroke[i].y + stroke[i + 1].y) / 2;
        ctx.quadraticCurveTo(stroke[i].x, stroke[i].y, midX, midY);
      }
      const last = stroke[stroke.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }
  }, [strokes, color, penWidth, mode, isOpen]);

  useEffect(() => {
    if (!rawUploadSrc) return;
    let active = true;
    processUploadedSignatureImage(rawUploadSrc, {
      threshold: bgThreshold,
      recolorHex: recolorUpload ? color : null,
    }).then((res) => {
      if (active) setProcessedUploadSrc(res);
    });
    return () => {
      active = false;
    };
  }, [rawUploadSrc, bgThreshold, recolorUpload, color]);

  if (!isOpen) return null;

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const canvas = drawCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDrawing(true);
    const pt = getCanvasPoint(e);
    currentStrokeRef.current = [pt];
    setStrokes((prev) => [...prev, [pt]]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const pt = getCanvasPoint(e);
    currentStrokeRef.current.push(pt);
    const updatedStroke = [...currentStrokeRef.current];
    setStrokes((prev) => {
      const copy = [...prev];
      copy[copy.length - 1] = updatedStroke;
      return copy;
    });
  };

  const handlePointerUp = () => {
    setIsDrawing(false);
  };

  const handleUndoStroke = () => {
    playKaonaSound('cancel');
    setStrokes((prev) => prev.slice(0, -1));
  };

  const handleClearCanvas = () => {
    playKaonaSound('cancel');
    setStrokes([]);
  };

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawUploadSrc(reader.result as string);
      if (!customSigLabel.trim()) {
        setCustomSigLabel(file.name.replace(/\.[^.]+$/, ''));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleExportVaultJson = () => {
    const json = JSON.stringify(vault, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kaona-signatures-coffre.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadSingleSignaturePng = (item: SignatureItem) => {
    const a = document.createElement('a');
    a.href = item.dataUrl;
    a.download = `${item.name.replace(/[^a-zA-Z0-9_-]+/g, '-') || 'signature'}-kaona.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleImportExternalSignatureOrVault = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (file.name.toLowerCase().endsWith('.json')) {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed) && onImportVaultItems) {
          onImportVaultItems(parsed);
        }
      } catch {
        // ignore invalid json
      }
      return;
    }

    // If it's an image (PNG/JPG/WebP), process and switch to the uploaded tab or save directly
    const reader = new FileReader();
    reader.onload = () => {
      setMode('uploaded');
      setRawUploadSrc(reader.result as string);
      setCustomSigLabel(file.name.replace(/\.[^.]+$/, ''));
    };
    reader.readAsDataURL(file);
  };

  const handleCreateAndSubmit = async (placeImmediately: boolean) => {
    let dataUrl = '';
    let label = category === 'initials' ? 'Paraphe' : 'Signature';

    if (mode === 'lettered') {
      const fontObj =
        SIGNATURE_FONTS.find((f) => f.id === selectedFontId) || SIGNATURE_FONTS[0];
      dataUrl = await renderLetteredSignature({
        text: typedText || (category === 'initials' ? 'L.M.' : 'Signature'),
        fontCss: fontObj.cssFamily,
        color,
        slantDeg,
        withFlourish,
      });
      label = typedText.trim() || fontObj.name;
    } else if (mode === 'drawn') {
      const canvas = drawCanvasRef.current;
      if (!canvas || strokes.length === 0) return;
      dataUrl = autoCropCanvas(canvas, 16);
      label =
        customSigLabel.trim() ||
        `${category === 'initials' ? 'Paraphe manuscrit' : 'Signature manuscrite'}`;
    } else if (mode === 'uploaded') {
      if (!processedUploadSrc) return;
      dataUrl = processedUploadSrc;
      label =
        customSigLabel.trim() ||
        `${category === 'initials' ? 'Paraphe importé' : 'Signature importée'}`;
    }

    const item: SignatureItem = {
      id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: label,
      category,
      mode,
      dataUrl,
      color,
      fontFamily: mode === 'lettered' ? selectedFontId : undefined,
      text: mode === 'lettered' ? typedText : undefined,
      slant: mode === 'lettered' ? slantDeg : undefined,
      createdAt: Date.now(),
    };

    playKaonaSound('done');
    onSaveSignature(item, placeImmediately);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="k-glass-modal relative w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-white/10 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5 border border-white/10 text-[var(--k-accent)]">
                <PenTool className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-white">
                  Atelier de Signature &amp; Paraphes
                </h2>
                <p className="text-xs text-[var(--k-dim)]">
                  Créez une signature calligraphiée, tracez-la à la main ou détourez un scan sur papier
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <div className="hidden sm:flex rounded-xl bg-black/40 p-1 border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setCategory('signature');
                    if (typedText === 'M. D.') setTypedText('Marie Dupont');
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded-lg transition ${
                    category === 'signature'
                      ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                      : 'text-[var(--k-muted)] hover:text-white'
                  }`}
                >
                  Signature complète
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCategory('initials');
                    if (typedText === 'Marie Dupont') setTypedText('M. D.');
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded-lg transition ${
                    category === 'initials'
                      ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                      : 'text-[var(--k-muted)] hover:text-white'
                  }`}
                >
                  Paraphe / Initiales
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="h-9 w-9 rounded-full bg-white/[0.06] hover:bg-white/12 border border-white/10 flex items-center justify-center text-[var(--k-muted)] hover:text-white transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:hidden rounded-xl bg-black/45 p-1 border border-white/10">
            <button
              type="button"
              onClick={() => {
                setCategory('signature');
                if (typedText === 'M. D.') setTypedText('Marie Dupont');
              }}
              className={`py-1.5 text-xs font-medium rounded-lg transition ${
                category === 'signature'
                  ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                  : 'text-[var(--k-muted)]'
              }`}
            >
              Signature complète
            </button>
            <button
              type="button"
              onClick={() => {
                setCategory('initials');
                if (typedText === 'Marie Dupont') setTypedText('M. D.');
              }}
              className={`py-1.5 text-xs font-medium rounded-lg transition ${
                category === 'initials'
                  ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                  : 'text-[var(--k-muted)]'
              }`}
            >
              Paraphe / Initiales
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Hidden import input for external PNG/JPG/WebP or JSON vault */}
          <input
            ref={importVaultInputRef}
            type="file"
            accept="image/*,.json"
            onChange={handleImportExternalSignatureOrVault}
            className="hidden"
          />

          {/* Saved Vault Bar + Permanent Storage Info + Import/Export */}
          <div className="k-glass-card p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <BookmarkCheck className="h-4 w-4 text-[var(--k-accent)]" />
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-white">
                    Coffre permanent de signatures ({vault.length})
                  </span>
                  <span className="ml-2 text-[10.5px] text-emerald-400 inline-flex items-center gap-1">
                    <HardDrive className="h-3 w-3" />
                    Enregistrées localement sur cet appareil
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => importVaultInputRef.current?.click()}
                  className="k-btn py-1 px-2.5 text-[11px]"
                  title="Importer une image de signature (PNG, JPG, WebP) ou un coffre (.json)"
                >
                  <Upload className="h-3 w-3 text-[var(--k-accent)]" />
                  Importer une signature
                </button>
                {vault.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportVaultJson}
                    className="k-btn py-1 px-2.5 text-[11px]"
                    title="Sauvegarder tout votre coffre de signatures dans un fichier .json"
                  >
                    <Download className="h-3 w-3" />
                    Exporter coffre
                  </button>
                )}
              </div>
            </div>

            {vault.length > 0 && (
              <div className="flex items-center gap-3 overflow-x-auto pb-1">
                {vault.map((item) => (
                  <div
                    key={item.id}
                    className="k-glass-card group relative flex-shrink-0 flex items-center gap-3 px-3 py-2 cursor-pointer"
                    onClick={() => onSelectFromVault(item)}
                  >
                    <div className="h-10 w-24 rounded-lg bg-white/95 p-1.5 flex items-center justify-center overflow-hidden">
                      <img
                        src={item.dataUrl}
                        alt={item.name}
                        draggable={false}
                        className="max-h-full max-w-full object-contain pointer-events-none"
                      />
                    </div>
                    <div className="pr-10">
                      <div className="text-xs font-medium text-white truncate max-w-[110px]">
                        {item.name}
                      </div>
                      <div className="text-[10px] uppercase tracking-wider text-[var(--k-accent)] font-semibold">
                        {item.category === 'initials' ? 'Paraphe' : 'Signature'}{' '}
                        {item.mode === 'drawn'
                          ? '• Manuscrite'
                          : item.mode === 'uploaded'
                          ? '• Importée'
                          : '• Calligraphie'}
                      </div>
                    </div>
                    <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition">
                      <button
                        type="button"
                        title="Exporter cette signature en PNG transparent"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDownloadSingleSignaturePng(item);
                        }}
                        className="rounded-md p-1 text-white/50 hover:bg-white/15 hover:text-white"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Supprimer du coffre"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteFromVault(item.id);
                        }}
                        className="rounded-md p-1 text-white/50 hover:bg-rose-500/20 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Mode Tabs + Ink Color Picker */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex rounded-xl bg-black/40 p-1 border border-white/10 gap-1">
              <button
                type="button"
                onClick={() => setMode('lettered')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  mode === 'lettered'
                    ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                    : 'text-[var(--k-muted)] hover:text-white'
                }`}
              >
                <Type className="h-3.5 w-3.5" />
                Calligraphiée (Clavier)
              </button>
              <button
                type="button"
                onClick={() => setMode('drawn')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  mode === 'drawn'
                    ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                    : 'text-[var(--k-muted)] hover:text-white'
                }`}
              >
                <PenTool className="h-3.5 w-3.5" />
                Manuscrite (Souris / Stylet)
              </button>
              <button
                type="button"
                onClick={() => setMode('uploaded')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  mode === 'uploaded'
                    ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                    : 'text-[var(--k-muted)] hover:text-white'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                Photo / Scan détouré
              </button>
            </div>

            {/* Ink Colors */}
            <div className="flex items-center gap-2 bg-black/40 px-3.5 py-1.5 rounded-xl border border-white/10">
              <span className="text-xs font-medium text-[var(--k-muted)] mr-1">Encre :</span>
              {SIGNATURE_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  title={c.name}
                  onClick={() => setColor(c.value)}
                  className={`h-5 w-5 rounded-full border-2 transition transform ${
                    color === c.value
                      ? 'scale-115 border-white ring-2 ring-[var(--k-accent)]/50'
                      : 'border-white/25 hover:scale-105'
                  }`}
                  style={{ backgroundColor: c.value }}
                />
              ))}
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                title="Couleur d'encre personnalisée"
                className="h-5 w-5 rounded cursor-pointer bg-transparent border-0"
              />
            </div>
          </div>

          {/* MODE 1: LETTERED */}
          {mode === 'lettered' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[var(--k-muted)] mb-1.5">
                    Votre nom ou vos initiales
                  </label>
                  <input
                    type="text"
                    value={typedText}
                    onChange={(e) => setTypedText(e.target.value)}
                    placeholder={
                      category === 'initials' ? 'ex: L. M.' : 'Saisissez votre nom complet...'
                    }
                    className="k-input w-full py-2.5 text-sm"
                  />
                </div>

                <div className="k-glass-card flex flex-col justify-between p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[var(--k-muted)] flex items-center gap-1">
                      <Sliders className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Inclinaison ({slantDeg}°)
                    </span>
                    <input
                      type="range"
                      min={-14}
                      max={8}
                      step={1}
                      value={slantDeg}
                      onChange={(e) => setSlantDeg(Number(e.target.value))}
                      className="w-24 accent-[var(--k-accent)]"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-white/90 cursor-pointer mt-2">
                    <input
                      type="checkbox"
                      checked={withFlourish}
                      onChange={(e) => setWithFlourish(e.target.checked)}
                      className="rounded accent-[var(--k-accent)]"
                    />
                    <Sparkles className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    Parafe souligné à la plume
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--k-muted)] mb-2">
                  Choisissez un style d’écriture ({SIGNATURE_FONTS.length} plumes calligraphiques)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-1">
                  {SIGNATURE_FONTS.map((f) => {
                    const isSelected = selectedFontId === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setSelectedFontId(f.id)}
                        className={`k-glass-card flex flex-col justify-between p-3 text-left transition ${
                          isSelected
                            ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)]'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between w-full mb-1.5">
                          <span className="text-[11px] font-medium text-[var(--k-muted)]">
                            {f.name} • <span className="text-[var(--k-dim)]">{f.styleLabel}</span>
                          </span>
                          {isSelected && (
                            <Check className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                          )}
                        </div>
                        <div className="w-full rounded-lg bg-white px-4 py-2.5 flex items-center justify-center min-h-[66px] overflow-hidden shadow-inner">
                          <span
                            style={{
                              fontFamily: f.cssFamily,
                              color,
                              transform: `skewX(${slantDeg}deg)`,
                              fontSize: '2.05rem',
                              lineHeight: 1.15,
                            }}
                            className="select-none truncate max-w-full"
                          >
                            {typedText.trim() || 'Signature'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* MODE 2: DRAWN */}
          {mode === 'drawn' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    value={customSigLabel}
                    onChange={(e) => setCustomSigLabel(e.target.value)}
                    placeholder="Nom de cette signature (ex: Signature manuscrite)"
                    className="k-input py-1.5 px-3 text-xs w-64"
                  />
                  <span className="text-xs text-[var(--k-muted)]">Plume :</span>
                  <input
                    type="range"
                    min={1.5}
                    max={7.5}
                    step={0.5}
                    value={penWidth}
                    onChange={(e) => setPenWidth(Number(e.target.value))}
                    className="w-28 accent-[var(--k-accent)]"
                  />
                  <span className="text-xs font-mono text-white">{penWidth}px</span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleUndoStroke}
                    disabled={strokes.length === 0}
                    className="k-btn text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Annuler le trait
                  </button>
                  <button
                    type="button"
                    onClick={handleClearCanvas}
                    disabled={strokes.length === 0}
                    className="k-btn text-xs text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Effacer
                  </button>
                </div>
              </div>

              <div className="relative rounded-2xl border border-white/15 bg-white overflow-hidden shadow-inner">
                <div className="pointer-events-none absolute inset-x-10 bottom-12 border-b border-slate-300 flex items-end justify-between pb-1">
                  <span className="text-xs font-serif italic text-slate-400">
                    ✕ Signez naturellement au-dessus de la ligne
                  </span>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-slate-300">
                    Lissage Bézier Haute Précision
                  </span>
                </div>

                <canvas
                  ref={drawCanvasRef}
                  width={1200}
                  height={400}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="w-full h-60 cursor-crosshair touch-none"
                />
              </div>
            </div>
          )}

          {/* MODE 3: UPLOADED */}
          {mode === 'uploaded' && (
            <div className="space-y-4">
              <div className="k-glass-card flex flex-wrap items-center justify-between gap-4 p-4">
                <div>
                  <div className="text-sm font-medium text-white">
                    Importer une photo ou un scan de votre signature sur papier
                  </div>
                  <div className="text-xs text-[var(--k-dim)]">
                    Détourage automatique du fond papier en encre 100 % transparente
                  </div>
                </div>
                <label className="k-btn k-btn--primary cursor-pointer">
                  Choisir une image (PNG, JPG, WebP)
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadFile}
                    className="hidden"
                  />
                </label>
              </div>

              {rawUploadSrc && (
                <div className="space-y-4">
                  <div className="k-glass-card flex flex-wrap items-center gap-6 px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-[var(--k-muted)]">
                        Seuil d’effacement du papier ({bgThreshold}) :
                      </span>
                      <input
                        type="range"
                        min={110}
                        max={245}
                        value={bgThreshold}
                        onChange={(e) => setBgThreshold(Number(e.target.value))}
                        className="w-36 accent-[var(--k-accent)]"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-white/90 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={recolorUpload}
                        onChange={(e) => setRecolorUpload(e.target.checked)}
                        className="rounded accent-[var(--k-accent)]"
                      />
                      Recolorer avec l’encre sélectionnée
                    </label>
                  </div>

                  <div className="rounded-xl border border-white/15 bg-white p-6 flex flex-col items-center justify-center min-h-[150px]">
                    {processedUploadSrc ? (
                      <img
                        src={processedUploadSrc}
                        alt="Signature détourée"
                        draggable={false}
                        className="max-h-36 object-contain pointer-events-none"
                      />
                    ) : (
                      <span className="text-xs text-slate-500">Détourage en cours...</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-white/10 bg-black/30">
          <button
            type="button"
            onClick={() => {
              playKaonaSound('cancel');
              onClose();
            }}
            data-kaona-survol="hover"
            className="k-btn"
          >
            Annuler
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleCreateAndSubmit(false)}
              disabled={
                (mode === 'drawn' && strokes.length === 0) ||
                (mode === 'uploaded' && !processedUploadSrc)
              }
              data-kaona-survol="hover"
              className="k-btn k-btn--soft"
            >
              Enregistrer dans le coffre
            </button>
            <button
              type="button"
              onClick={() => handleCreateAndSubmit(true)}
              disabled={
                (mode === 'drawn' && strokes.length === 0) ||
                (mode === 'uploaded' && !processedUploadSrc)
              }
              data-kaona-survol="hover"
              className="k-btn k-btn--primary px-4 py-2"
            >
              <KaonaDrawnCheck className="h-4 w-4" animate={true} />
              Enregistrer & Apposer sur la page
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
