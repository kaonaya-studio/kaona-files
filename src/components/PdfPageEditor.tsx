import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Layers,
  Trash2,
  Move,
  Type as TypeIcon,
  Crop,
  Check,
  Sparkles,
  RotateCcw,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Link2,
  ExternalLink,
  Pin,
  Clock,
  Pipette,
  MessageSquare,
  CheckCircle2,
  Ruler,
  Strikethrough as StrikethroughIcon,
  Send,
  Highlighter,
  Globe,
  EyeOff,
} from 'lucide-react';
import type {
  ActiveTool,
  CropBoxNormalized,
  InspectedColorAndFontSample,
  LoadedSourceDoc,
  MagicEnhancementConfig,
  MagicEraserMode,
  PageAnnotation,
  PageDescriptor,
  ReadingComfortMode,
  SearchMatchItem,
  TranslationLanguageCode,
  WatermarkConfig,
} from '../types/pdf';
import { renderPageToCanvas } from '../utils/pdfEngine';
import {
  computePhysicalMeasurementLabel,
  extractPageInteractiveNativeData,
  type InlineAcroFormWidgetBox,
  type NativePdfCommentItem,
  type NativePdfLinkBox,
} from '../utils/pdfInteractivePageLayer';
import {
  TRANSLATION_LANGUAGES,
  extractEditablePdfTextLinesForPage,
  extractNormalizedTextSpansForPage,
  extractRegionParagraphAndPaperColor,
  generateMagicEraserPatchDataUrl,
  rgbToColorFormats,
  sampleColorAndFontAtNormalizedPoint,
  sampleNativeTextColorsFromCanvas,
  snapHighlightSelectionToTextSpans,
  translateTextHybrid,
  type EditablePdfTextLine,
  type NormalizedTextSpanBox,
} from '../utils/pdfPrecisionTools';
import { KaonaSelect } from './KaonaSelect';
import { KaonaDrawnCheck } from '../utils/kaonaKit';

interface PdfPageEditorProps {
  page: PageDescriptor;
  pageNumber?: number;
  sourceDoc: LoadedSourceDoc | undefined;
  zoom: number;
  activeTool: ActiveTool;
  annotations: PageAnnotation[];
  selectedAnnotationId: string | null;
  watermark: WatermarkConfig;
  magic?: MagicEnhancementConfig;
  readingComfortMode?: ReadingComfortMode;
  searchMatches?: SearchMatchItem[];
  activeSearchMatchId?: string | null;
  freehandColor: string;
  freehandStrokeWidth: number;
  magnifierEnabled?: boolean;
  magnifierZoom?: number;
  highlightAutoSnap?: boolean;
  highlightIsTemporary?: boolean;
  highlightColor?: string;
  magicEraserMode?: MagicEraserMode;
  translateSourceLang?: string;
  translateTargetLang?: TranslationLanguageCode;
  translateDisplayMode?: 'in-place' | 'bilingual-card';
  translateIsTemporary?: boolean;
  onSelectAnnotation: (id: string | null) => void;
  onUpdateAnnotation: (id: string, patch: Partial<PageAnnotation>) => void;
  onCommitUndoSnapshot?: () => void;
  onDeleteAnnotation: (id: string) => void;
  onDuplicateAnnotation: (id: string) => void;
  onApplyAnnotationToAllPages: (id: string) => void;
  onCanvasClickPlace: (normX: number, normY: number) => void;
  onDropSignatureAt: (signatureId: string, normX: number, normY: number) => void;
  onDropAutofillTextAt?: (textValue: string, normX: number, normY: number) => void;
  onAddAnnotation: (ann: PageAnnotation) => void;
  onApplyCropBox?: (cropBox: CropBoxNormalized | undefined, applyToAllPages: boolean) => void;
  onAutoCropPage?: () => void;
  onSampleColorAndFont?: (sample: InspectedColorAndFontSample) => void;
  onTranslateStatus?: (msg: string) => void;
  isActivePage?: boolean;
  onActivatePage?: () => void;
  inlineFormValues?: Record<string, string | boolean>;
  onChangeInlineFormField?: (fieldName: string, value: string | boolean) => void;
  onJumpToSourcePage?: (sourceDocId: string, sourcePageIndex: number) => void;
  onPointerHoverNormalized?: (normX: number, normY: number) => void;
  onCaptureSnippet?: (payload: {
    pageNumber: number;
    dataUrl: string;
    extractedText: string;
    widthPx: number;
    heightPx: number;
  }) => void;
  authorName?: string;
}

export const PdfPageEditor: React.FC<PdfPageEditorProps> = ({
  page,
  pageNumber = 1,
  sourceDoc,
  zoom,
  activeTool,
  annotations,
  selectedAnnotationId,
  watermark,
  magic,
  readingComfortMode = 'normal',
  searchMatches = [],
  activeSearchMatchId = null,
  freehandColor,
  freehandStrokeWidth,
  magnifierEnabled = false,
  magnifierZoom = 3.2,
  highlightAutoSnap = true,
  highlightIsTemporary = false,
  highlightColor = '#facc15',
  magicEraserMode = 'chameleon-grain',
  translateSourceLang = 'auto',
  translateTargetLang = 'fr',
  translateDisplayMode = 'in-place',
  translateIsTemporary = false,
  onSelectAnnotation,
  onUpdateAnnotation,
  onCommitUndoSnapshot,
  onDeleteAnnotation,
  onDuplicateAnnotation,
  onApplyAnnotationToAllPages,
  onCanvasClickPlace,
  onDropSignatureAt,
  onDropAutofillTextAt,
  onAddAnnotation,
  onApplyCropBox,
  onAutoCropPage,
  onSampleColorAndFont,
  onTranslateStatus,
  isActivePage = true,
  onActivatePage,
  inlineFormValues = {},
  onChangeInlineFormField,
  onJumpToSourcePage,
  onPointerHoverNormalized,
  onCaptureSnippet,
  authorName = 'Vous',
}) => {
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const selectableTextLayerRef = useRef<HTMLDivElement | null>(null);

  const [canvasCssSize, setCanvasCssSize] = useState<{ width: number; height: number }>({
    width: Math.round(595 * zoom),
    height: Math.round(842 * zoom),
  });

  const [isDragOverSignature, setIsDragOverSignature] = useState(false);

  const [interaction, setInteraction] = useState<{
    mode: 'move' | 'resize-se' | 'resize-nw' | 'resize-ne' | 'resize-sw';
    annId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    origStartPoint?: { x: number; y: number };
    origEndPoint?: { x: number; y: number };
  } | null>(null);

  const [liveFreehand, setLiveFreehand] = useState<Array<{ x: number; y: number }>>([]);
  const [isDrawingFreehand, setIsDrawingFreehand] = useState(false);
  const [linkEditAnnId, setLinkEditAnnId] = useState<string | null>(null);
  const [decorEditAnnId, setDecorEditAnnId] = useState<string | null>(null);

  // Smart Auto-Snap Highlighter, Native PDF Text Edit, Interactive PDF Layer & Magnifier state
  const [pageTextSpans, setPageTextSpans] = useState<NormalizedTextSpanBox[]>([]);
  const [nativeTextLines, setNativeTextLines] = useState<EditablePdfTextLine[]>([]);
  const [nativeLinks, setNativeLinks] = useState<NativePdfLinkBox[]>([]);
  const [nativeComments, setNativeComments] = useState<NativePdfCommentItem[]>([]);
  const [nativeFormWidgets, setNativeFormWidgets] = useState<InlineAcroFormWidgetBox[]>([]);
  const [openNativeCommentId, setOpenNativeCommentId] = useState<string | null>(null);
  const [textSelectionMenu, setTextSelectionMenu] = useState<{
    text: string;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [noteReplyDraft, setNoteReplyDraft] = useState<string>('');
  const [measureCalibrateDraft, setMeasureCalibrateDraft] = useState<string>('');
  const [highlightDrag, setHighlightDrag] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [hoverPt, setHoverPt] = useState<{ x: number; y: number } | null>(null);
  const [hoverHex, setHoverHex] = useState<string>('#FFFFFF');
  const [hoverRgb, setHoverRgb] = useState<string>('rgb(255, 255, 255)');
  const magnifierCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    extractNormalizedTextSpansForPage(sourceDoc, page).then((spans) => {
      if (!cancelled) setPageTextSpans(spans);
    });
    extractEditablePdfTextLinesForPage(sourceDoc, page).then((lines) => {
      if (!cancelled) setNativeTextLines(lines);
    });
    extractPageInteractiveNativeData(sourceDoc, page).then((interactive) => {
      if (!cancelled) {
        setNativeLinks(interactive.links);
        setNativeComments(interactive.comments);
        setNativeFormWidgets(interactive.formWidgets);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [sourceDoc, page.id, page.sourcePageIndex, page.rotation, page.cropBox, page.pageDecor]);

  // Clear floating text selection menu if tool switches away from 'select'
  useEffect(() => {
    if (activeTool !== 'select') {
      setTextSelectionMenu(null);
    }
  }, [activeTool]);

  // Manual Crop Box draft state (normalized 0..1)
  const [cropDraft, setCropDraft] = useState<CropBoxNormalized>({
    x: 0.06,
    y: 0.06,
    width: 0.88,
    height: 0.88,
  });
  const [cropInteraction, setCropInteraction] = useState<{
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se';
    startClientX: number;
    startClientY: number;
    orig: CropBoxNormalized;
  } | null>(null);

  useEffect(() => {
    if (page.cropBox) {
      setCropDraft(page.cropBox);
    } else {
      setCropDraft({ x: 0.06, y: 0.06, width: 0.88, height: 0.88 });
    }
  }, [page.id, page.cropBox, activeTool]);

  useEffect(() => {
    if (!cropInteraction) return;
    const onMove = (e: PointerEvent) => {
      const dx = (e.clientX - cropInteraction.startClientX) / Math.max(1, canvasCssSize.width);
      const dy = (e.clientY - cropInteraction.startClientY) / Math.max(1, canvasCssSize.height);
      const o = cropInteraction.orig;

      if (cropInteraction.mode === 'move') {
        setCropDraft({
          x: Math.max(0, Math.min(1 - o.width, o.x + dx)),
          y: Math.max(0, Math.min(1 - o.height, o.y + dy)),
          width: o.width,
          height: o.height,
        });
      } else if (cropInteraction.mode === 'se') {
        setCropDraft({
          x: o.x,
          y: o.y,
          width: Math.max(0.1, Math.min(1 - o.x, o.width + dx)),
          height: Math.max(0.1, Math.min(1 - o.y, o.height + dy)),
        });
      } else if (cropInteraction.mode === 'nw') {
        const nwW = Math.max(0.1, o.width - dx);
        const nwH = Math.max(0.1, o.height - dy);
        setCropDraft({
          x: Math.max(0, o.x + (o.width - nwW)),
          y: Math.max(0, o.y + (o.height - nwH)),
          width: nwW,
          height: nwH,
        });
      } else if (cropInteraction.mode === 'ne') {
        const neW = Math.max(0.1, Math.min(1 - o.x, o.width + dx));
        const neH = Math.max(0.1, o.height - dy);
        setCropDraft({
          x: o.x,
          y: Math.max(0, o.y + (o.height - neH)),
          width: neW,
          height: neH,
        });
      } else if (cropInteraction.mode === 'sw') {
        const swW = Math.max(0.1, o.width - dx);
        const swH = Math.max(0.1, Math.min(1 - o.y, o.height + dy));
        setCropDraft({
          x: Math.max(0, o.x + (o.width - swW)),
          y: o.y,
          width: swW,
          height: swH,
        });
      }
    };
    const onUp = () => setCropInteraction(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [cropInteraction, canvasCssSize]);

  useEffect(() => {
    let cancelled = false;
    if (!sourceDoc || !pdfCanvasRef.current) return;

    // When activeTool === 'crop', render the full uncropped page so the user can adjust the crop frame freely
    renderPageToCanvas(
      sourceDoc,
      page,
      pdfCanvasRef.current,
      zoom,
      true,
      magic,
      activeTool === 'crop'
    )
      .then((dims) => {
        if (!cancelled) {
          setCanvasCssSize(dims);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    sourceDoc,
    page.id,
    page.sourcePageIndex,
    page.rotation,
    page.cropBox,
    page.deskewAngle,
    page.pageDecor,
    zoom,
    magic,
    activeTool,
  ]);

  useEffect(() => {
    if (!interaction) return;

    const handlePointerMove = (e: PointerEvent) => {
      const dx = (e.clientX - interaction.startClientX) / Math.max(1, canvasCssSize.width);
      const dy = (e.clientY - interaction.startClientY) / Math.max(1, canvasCssSize.height);

      if (interaction.mode === 'move') {
        const nextX = Math.max(
          0,
          Math.min(1 - interaction.origW, interaction.origX + dx)
        );
        const nextY = Math.max(
          0,
          Math.min(1 - interaction.origH, interaction.origY + dy)
        );
        const appliedDx = nextX - interaction.origX;
        const appliedDy = nextY - interaction.origY;
        const patch: Partial<PageAnnotation> = { x: nextX, y: nextY };
        if (interaction.origStartPoint) {
          patch.startPoint = {
            x: interaction.origStartPoint.x + appliedDx,
            y: interaction.origStartPoint.y + appliedDy,
          };
        }
        if (interaction.origEndPoint) {
          patch.endPoint = {
            x: interaction.origEndPoint.x + appliedDx,
            y: interaction.origEndPoint.y + appliedDy,
          };
        }
        onUpdateAnnotation(interaction.annId, patch);
      } else if (interaction.mode === 'resize-se') {
        const nextW = Math.max(0.03, Math.min(1 - interaction.origX, interaction.origW + dx));
        const nextH = Math.max(0.02, Math.min(1 - interaction.origY, interaction.origH + dy));
        onUpdateAnnotation(interaction.annId, { width: nextW, height: nextH });
      } else if (interaction.mode === 'resize-nw') {
        const nextW = Math.max(0.03, interaction.origW - dx);
        const nextH = Math.max(0.02, interaction.origH - dy);
        const nextX = interaction.origX + (interaction.origW - nextW);
        const nextY = interaction.origY + (interaction.origH - nextH);
        onUpdateAnnotation(interaction.annId, {
          x: Math.max(0, nextX),
          y: Math.max(0, nextY),
          width: nextW,
          height: nextH,
        });
      } else if (interaction.mode === 'resize-ne') {
        const nextW = Math.max(0.03, Math.min(1 - interaction.origX, interaction.origW + dx));
        const nextH = Math.max(0.02, interaction.origH - dy);
        const nextY = interaction.origY + (interaction.origH - nextH);
        onUpdateAnnotation(interaction.annId, {
          y: Math.max(0, nextY),
          width: nextW,
          height: nextH,
        });
      } else if (interaction.mode === 'resize-sw') {
        const nextW = Math.max(0.03, interaction.origW - dx);
        const nextH = Math.max(0.02, Math.min(1 - interaction.origY, interaction.origH + dy));
        const nextX = interaction.origX + (interaction.origW - nextW);
        onUpdateAnnotation(interaction.annId, {
          x: Math.max(0, nextX),
          width: nextW,
          height: nextH,
        });
      }
    };

    const handlePointerUp = () => {
      setInteraction(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [interaction, canvasCssSize, onUpdateAnnotation]);

  const getNormalizedPointFromClient = (clientX: number, clientY: number) => {
    const rect = overlayRef.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  };

  const updateMagnifierAndEyedropperAt = (normX: number, normY: number) => {
    setHoverPt({ x: normX, y: normY });
    const srcCanvas = pdfCanvasRef.current;
    if (!srcCanvas) return;

    if (activeTool === 'eyedropper') {
      const ctx = srcCanvas.getContext('2d');
      if (ctx) {
        const px = Math.max(
          0,
          Math.min(srcCanvas.width - 1, Math.round(normX * srcCanvas.width))
        );
        const py = Math.max(
          0,
          Math.min(srcCanvas.height - 1, Math.round(normY * srcCanvas.height))
        );
        const p = ctx.getImageData(px, py, 1, 1).data;
        const fmt = rgbToColorFormats(p[0], p[1], p[2]);
        setHoverHex(fmt.hex);
        setHoverRgb(fmt.rgb);
      }
    }

    if (magnifierEnabled && magnifierCanvasRef.current) {
      const magCanvas = magnifierCanvasRef.current;
      const lensSize = 200;
      if (magCanvas.width !== lensSize) magCanvas.width = lensSize;
      if (magCanvas.height !== lensSize) magCanvas.height = lensSize;
      const mCtx = magCanvas.getContext('2d');
      if (mCtx) {
        mCtx.clearRect(0, 0, lensSize, lensSize);
        mCtx.fillStyle = '#ffffff';
        mCtx.fillRect(0, 0, lensSize, lensSize);

        const srcCenterX = normX * srcCanvas.width;
        const srcCenterY = normY * srcCanvas.height;
        const sampleRadius = lensSize / (2 * Math.max(1.5, magnifierZoom));

        mCtx.drawImage(
          srcCanvas,
          srcCenterX - sampleRadius,
          srcCenterY - sampleRadius,
          sampleRadius * 2,
          sampleRadius * 2,
          0,
          0,
          lensSize,
          lensSize
        );
      }
    }
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) {
      setHighlightDrag(null);
      setIsDrawingFreehand(false);
      return;
    }
    if (activeTool === 'pan' || e.button === 1) return;
    if (e.target !== overlayRef.current) return;

    const pt = getNormalizedPointFromClient(e.clientX, e.clientY);

    if (activeTool === 'eyedropper') {
      if (pdfCanvasRef.current && onSampleColorAndFont) {
        sampleColorAndFontAtNormalizedPoint(
          pdfCanvasRef.current,
          sourceDoc,
          page,
          pageNumber,
          pt.x,
          pt.y
        ).then((sample) => {
          onSampleColorAndFont(sample);
        });
      }
      return;
    }

    if (
      activeTool === 'highlight' ||
      activeTool === 'strikethrough' ||
      activeTool === 'underline' ||
      activeTool === 'magic-eraser' ||
      activeTool === 'translate' ||
      activeTool === 'whiteout' ||
      activeTool === 'redact' ||
      activeTool === 'rectangle' ||
      activeTool === 'ellipse' ||
      activeTool === 'callout' ||
      activeTool === 'arrow' ||
      activeTool === 'measure' ||
      activeTool === 'blur-card' ||
      activeTool === 'form-field' ||
      activeTool === 'snippet'
    ) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setHighlightDrag({
        startX: pt.x,
        startY: pt.y,
        curX: pt.x,
        curY: pt.y,
      });
      return;
    }

    if (activeTool === 'sticky-note') {
      const id = `ann_note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const pinW = Math.min(0.08, Math.max(0.036, 26 / Math.max(200, page.width)));
      const pinH = Math.min(0.06, Math.max(0.026, 26 / Math.max(200, page.height)));
      onAddAnnotation({
        id,
        pageId: page.id,
        type: 'sticky-note',
        x: Math.max(0, Math.min(1 - pinW, pt.x - pinW / 2)),
        y: Math.max(0, Math.min(1 - pinH, pt.y - pinH / 2)),
        width: pinW,
        height: pinH,
        color: '#f59e0b',
        text: '',
        noteAuthor: authorName || 'Vous',
        noteCreatedAt: Date.now(),
        noteResolved: false,
        noteReplies: [],
      });
      return;
    }

    if (activeTool === 'freehand') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDrawingFreehand(true);
      setLiveFreehand([pt]);
      return;
    }

    if (activeTool === 'edit-pdf-text') {
      if (selectedAnnotationId) {
        onSelectAnnotation(null);
      } else if (nativeTextLines.length === 0) {
        onTranslateStatus?.(
          'Aucun texte natif détecté sur cette page — lancez l’OCR Multilingue si c’est un scan, ou utilisez l’outil Texte (T).'
        );
      }
      return;
    }

    if (activeTool !== 'select') {
      onCanvasClickPlace(pt.x, pt.y);
    } else {
      setTextSelectionMenu(null);
      setOpenNativeCommentId(null);
      onSelectAnnotation(null);
    }
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = getNormalizedPointFromClient(e.clientX, e.clientY);
    onPointerHoverNormalized?.(pt.x, pt.y);

    if (magnifierEnabled || activeTool === 'eyedropper') {
      updateMagnifierAndEyedropperAt(pt.x, pt.y);
    }

    if (
      highlightDrag &&
      (activeTool === 'highlight' ||
        activeTool === 'strikethrough' ||
        activeTool === 'underline' ||
        activeTool === 'magic-eraser' ||
        activeTool === 'translate' ||
        activeTool === 'whiteout' ||
        activeTool === 'redact' ||
        activeTool === 'rectangle' ||
        activeTool === 'ellipse' ||
        activeTool === 'callout' ||
        activeTool === 'arrow' ||
        activeTool === 'measure' ||
        activeTool === 'blur-card' ||
        activeTool === 'form-field' ||
        activeTool === 'snippet')
    ) {
      setHighlightDrag((prev) =>
        prev ? { ...prev, curX: pt.x, curY: pt.y } : null
      );
      return;
    }

    if (!isDrawingFreehand || activeTool !== 'freehand') return;
    setLiveFreehand((prev) => [...prev, pt]);
  };

  const handleOverlayPointerUp = () => {
    if (highlightDrag && activeTool === 'snippet') {
      const drag = highlightDrag;
      setHighlightDrag(null);
      const minX = Math.max(0, Math.min(drag.startX, drag.curX));
      const minY = Math.max(0, Math.min(drag.startY, drag.curY));
      const rawW = Math.min(1 - minX, Math.abs(drag.curX - drag.startX));
      const rawH = Math.min(1 - minY, Math.abs(drag.curY - drag.startY));
      if (rawW < 0.02 || rawH < 0.015) return;

      const srcCanvas = pdfCanvasRef.current;
      if (!srcCanvas || !onCaptureSnippet) return;

      const sx = Math.max(0, Math.round(minX * srcCanvas.width));
      const sy = Math.max(0, Math.round(minY * srcCanvas.height));
      const sw = Math.max(8, Math.min(srcCanvas.width - sx, Math.round(rawW * srcCanvas.width)));
      const sh = Math.max(8, Math.min(srcCanvas.height - sy, Math.round(rawH * srcCanvas.height)));

      const cropCanvas = document.createElement('canvas');
      cropCanvas.width = sw;
      cropCanvas.height = sh;
      const cCtx = cropCanvas.getContext('2d');
      if (cCtx) {
        cCtx.fillStyle = '#ffffff';
        cCtx.fillRect(0, 0, sw, sh);
        cCtx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
        const dataUrl = cropCanvas.toDataURL('image/png');
        const extracted = extractRegionParagraphAndPaperColor(
          srcCanvas,
          pageTextSpans,
          minX,
          minY,
          rawW,
          rawH
        );
        onCaptureSnippet({
          pageNumber,
          dataUrl,
          extractedText: extracted.sourceText || '',
          widthPx: sw,
          heightPx: sh,
        });
      }
      return;
    }
    if (
      highlightDrag &&
      (activeTool === 'arrow' || activeTool === 'measure')
    ) {
      const drag = highlightDrag;
      setHighlightDrag(null);
      const dist = Math.hypot(drag.curX - drag.startX, drag.curY - drag.startY);
      const sp = { x: drag.startX, y: drag.startY };
      const ep =
        dist < 0.015
          ? { x: Math.min(0.96, drag.startX + 0.16), y: drag.startY }
          : { x: drag.curX, y: drag.curY };
      const pad = 0.026;
      const boxX = Math.max(0, Math.min(sp.x, ep.x) - pad);
      const boxY = Math.max(0, Math.min(sp.y, ep.y) - pad);
      const boxW = Math.max(0.05, Math.min(1 - boxX, Math.abs(ep.x - sp.x) + pad * 2));
      const boxH = Math.max(0.04, Math.min(1 - boxY, Math.abs(ep.y - sp.y) + pad * 2));
      const id = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      if (activeTool === 'arrow') {
        onAddAnnotation({
          id,
          pageId: page.id,
          type: 'arrow',
          x: boxX,
          y: boxY,
          width: boxW,
          height: boxH,
          startPoint: sp,
          endPoint: ep,
          color: '#ef4444',
          borderWidth: 2.8,
        });
      } else {
        onAddAnnotation({
          id,
          pageId: page.id,
          type: 'measure',
          x: boxX,
          y: boxY,
          width: boxW,
          height: boxH,
          startPoint: sp,
          endPoint: ep,
          color: '#0284c7',
          measureUnit: 'cm',
          measureScaleRatio: 1,
        });
      }
      return;
    }

    if (
      highlightDrag &&
      (activeTool === 'whiteout' ||
        activeTool === 'redact' ||
        activeTool === 'rectangle' ||
        activeTool === 'ellipse' ||
        activeTool === 'callout' ||
        activeTool === 'blur-card' ||
        activeTool === 'form-field')
    ) {
      const drag = highlightDrag;
      setHighlightDrag(null);
      const minX = Math.min(drag.startX, drag.curX);
      const minY = Math.min(drag.startY, drag.curY);
      const rawW = Math.abs(drag.curX - drag.startX);
      const rawH = Math.abs(drag.curY - drag.startY);

      if (rawW < 0.018 && rawH < 0.015) {
        if (activeTool === 'callout') {
          const id = `ann_callout_${Date.now()}`;
          onAddAnnotation({
            id,
            pageId: page.id,
            type: 'callout',
            x: Math.max(0, Math.min(0.72, drag.startX)),
            y: Math.max(0, Math.min(0.86, drag.startY - 0.08)),
            width: 0.24,
            height: 0.1,
            endPoint: { x: drag.startX, y: drag.startY },
            text: 'Remarque ici…',
            fontSize: 12,
            color: '#78350f',
            backgroundColor: '#fffbeb',
            borderColor: '#f59e0b',
            borderWidth: 1.8,
            borderRadius: 8,
          });
          return;
        }
        onCanvasClickPlace(drag.startX, drag.startY);
        return;
      }

      const id = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      if (activeTool === 'rectangle') {
        onAddAnnotation({
          id,
          pageId: page.id,
          type: 'rectangle',
          x: minX,
          y: minY,
          width: Math.min(1 - minX, rawW),
          height: Math.min(1 - minY, rawH),
          color: '#2563eb',
          borderWidth: 2.5,
          borderRadius: 6,
        });
      } else if (activeTool === 'ellipse') {
        onAddAnnotation({
          id,
          pageId: page.id,
          type: 'ellipse',
          x: minX,
          y: minY,
          width: Math.min(1 - minX, rawW),
          height: Math.min(1 - minY, rawH),
          color: '#ef4444',
          borderColor: '#ef4444',
          borderWidth: 2.5,
        });
      } else if (activeTool === 'callout') {
        onAddAnnotation({
          id,
          pageId: page.id,
          type: 'callout',
          x: minX,
          y: minY,
          width: Math.max(0.16, Math.min(1 - minX, rawW)),
          height: Math.max(0.08, Math.min(1 - minY, rawH)),
          text: 'Annotation…',
          fontSize: 12,
          color: '#78350f',
          backgroundColor: '#fffbeb',
          borderColor: '#f59e0b',
          borderWidth: 1.8,
          borderRadius: 8,
        });
      } else if (activeTool === 'blur-card') {
        onAddAnnotation({
          id,
          pageId: page.id,
          type: 'blur-card',
          x: minX,
          y: minY,
          width: Math.min(1 - minX, rawW),
          height: Math.min(1 - minY, rawH),
          text: '',
          fontSize: 15,
          fontFamily: 'Inter',
          color: '#0f172a',
          backgroundColor: 'rgba(255, 255, 255, 0.36)',
          borderColor: 'rgba(255, 255, 255, 0.62)',
          blurRadius: 14,
          borderRadius: 14,
          padding: 10,
          shadowIntensity: 0.35,
        });
      } else if (activeTool === 'form-field') {
        const isTall = rawH > 0.085;
        onAddAnnotation({
          id,
          pageId: page.id,
          type: 'form-field',
          x: minX,
          y: minY,
          width: Math.min(1 - minX, rawW),
          height: Math.min(1 - minY, rawH),
          formFieldType: isTall ? 'multiline' : 'text',
          formFieldName: `champ_${Math.floor(100 + Math.random() * 900)}`,
          formFieldPlaceholder: isTall ? 'Saisir votre commentaire…' : 'Saisir ici…',
          formFieldRequired: false,
          signerColor: '#2563eb',
          fontSize: 11.5,
          color: '#0f172a',
          text: '',
        });
      } else {
        onAddAnnotation({
          id,
          pageId: page.id,
          type: activeTool,
          x: minX,
          y: minY,
          width: Math.min(1 - minX, rawW),
          height: Math.min(1 - minY, rawH),
          text: '',
          fontSize: 13,
          color: activeTool === 'redact' ? '#f8fafc' : '#0f172a',
          backgroundColor: activeTool === 'redact' ? '#09090b' : '#ffffff',
        });
      }
      return;
    }
    if (highlightDrag && activeTool === 'magic-eraser') {
      const drag = highlightDrag;
      setHighlightDrag(null);
      if (!pdfCanvasRef.current) return;

      const patch = generateMagicEraserPatchDataUrl(
        pdfCanvasRef.current,
        drag.startX,
        drag.startY,
        drag.curX,
        drag.curY,
        magicEraserMode
      );

      const newAnn: PageAnnotation = {
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        pageId: page.id,
        type: 'magic-eraser',
        x: patch.x,
        y: patch.y,
        width: patch.width,
        height: patch.height,
        imageDataUrl: patch.dataUrl,
        backgroundColor: patch.sampledPaperHex,
        eraserMode: magicEraserMode,
        fontSize: 12,
        color: '#0f172a',
        text: '',
      };
      onAddAnnotation(newAnn);
      onTranslateStatus?.(
        magicEraserMode === 'remove-colored-ink'
          ? `🧹 Encre colorée / Tampon effacé (texte noir conservé • fond ${patch.sampledPaperHex})`
          : `🧹 Zone effacée avec texture caméléon (teinte papier ${patch.sampledPaperHex})`
      );
      return;
    }

    if (highlightDrag && activeTool === 'translate') {
      const drag = highlightDrag;
      setHighlightDrag(null);
      if (!pdfCanvasRef.current) return;

      const extracted = extractRegionParagraphAndPaperColor(
        pdfCanvasRef.current,
        pageTextSpans,
        drag.startX,
        drag.startY,
        drag.curX,
        drag.curY
      );

      if (!extracted.sourceText) {
        onTranslateStatus?.(
          'Aucun texte détecté dans cette zone — sélectionnez un paragraphe ou lancez l’OCR Local d’abord'
        );
        return;
      }

      const annId = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const newAnn: PageAnnotation = {
        id: annId,
        pageId: page.id,
        type: 'translation',
        x: extracted.x,
        y: extracted.y,
        width: extracted.width,
        height: extracted.height,
        backgroundColor: extracted.sampledPaperHex,
        color: extracted.sampledInkHex,
        fontSize: extracted.estimatedFontSizePt,
        sourceText: extracted.sourceText,
        sourceLang: translateSourceLang,
        targetLang: translateTargetLang,
        translationDisplayMode: translateDisplayMode,
        isTemporary: translateIsTemporary,
        text: '🌐 Traduction en cours…',
      };

      onAddAnnotation(newAnn);

      translateTextHybrid(
        extracted.sourceText,
        translateSourceLang,
        translateTargetLang
      ).then((res) => {
        onUpdateAnnotation(annId, {
          text: res.translatedText,
          sourceLang: res.detectedSourceLang,
        });
        onTranslateStatus?.(
          `🌐 Paragraphe traduit vers ${translateTargetLang.toUpperCase()} (${
            res.engine === 'neural' ? 'IA Neuronale' : 'Dictionnaire local'
          })`
        );
      });
      return;
    }

    if (
      highlightDrag &&
      (activeTool === 'highlight' || activeTool === 'strikethrough' || activeTool === 'underline')
    ) {
      const drag = highlightDrag;
      setHighlightDrag(null);
      const defaultCol =
        activeTool === 'strikethrough'
          ? '#ef4444'
          : activeTool === 'underline'
          ? '#2563eb'
          : highlightColor || '#facc15';

      if (highlightAutoSnap && pageTextSpans.length > 0) {
        const snapped = snapHighlightSelectionToTextSpans(
          pageTextSpans,
          drag.startX,
          drag.startY,
          drag.curX,
          drag.curY
        );
        const newAnn: PageAnnotation = {
          id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          pageId: page.id,
          type: activeTool,
          x: snapped.x,
          y: snapped.y,
          width: snapped.width,
          height: snapped.height,
          color: defaultCol,
          opacity: activeTool === 'highlight' ? 0.38 : 1,
          isTemporary: activeTool === 'highlight' ? highlightIsTemporary : false,
          snappedText: snapped.snappedText || undefined,
        };
        onAddAnnotation(newAnn);
      } else {
        const minX = Math.min(drag.startX, drag.curX);
        const minY = Math.min(drag.startY, drag.curY);
        const rawW = Math.abs(drag.curX - drag.startX);
        const rawH = Math.abs(drag.curY - drag.startY);
        const newAnn: PageAnnotation = {
          id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          pageId: page.id,
          type: activeTool,
          x: rawW < 0.015 ? Math.max(0, drag.startX - 0.14) : minX,
          y: rawH < 0.012 ? Math.max(0, drag.startY - 0.014) : minY,
          width: rawW < 0.015 ? 0.28 : Math.min(1 - minX, rawW),
          height: rawH < 0.012 ? 0.028 : Math.min(1 - minY, rawH),
          color: defaultCol,
          opacity: activeTool === 'highlight' ? 0.38 : 1,
          isTemporary: activeTool === 'highlight' ? highlightIsTemporary : false,
        };
        onAddAnnotation(newAnn);
      }
      return;
    }

    if (!isDrawingFreehand) return;
    setIsDrawingFreehand(false);
    if (liveFreehand.length > 1) {
      let minX = 1;
      let minY = 1;
      let maxX = 0;
      let maxY = 0;
      for (const p of liveFreehand) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const pad = 0.012;
      const boxX = Math.max(0, minX - pad);
      const boxY = Math.max(0, minY - pad);
      const boxW = Math.max(0.03, Math.min(1 - boxX, maxX - minX + pad * 2));
      const boxH = Math.max(0.03, Math.min(1 - boxY, maxY - minY + pad * 2));

      const newAnn: PageAnnotation = {
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        pageId: page.id,
        type: 'freehand',
        x: boxX,
        y: boxY,
        width: boxW,
        height: boxH,
        color: freehandColor,
        borderWidth: freehandStrokeWidth,
        points: liveFreehand,
      };
      onAddAnnotation(newAnn);
    }
    setLiveFreehand([]);
  };

  const isNativeThemedMd = Boolean(sourceDoc?.isNativeThemedMarkdown);

  const pageBgClass =
    readingComfortMode === 'oled-black'
      ? 'bg-black'
      : readingComfortMode === 'violet-kaona'
      ? 'bg-[#130d28]'
      : readingComfortMode === 'emerald-cyber'
      ? 'bg-[#071712]'
      : readingComfortMode === 'ocean-midnight'
      ? 'bg-[#071324]'
      : readingComfortMode === 'rose-dawn'
      ? 'bg-[#190d16]'
      : readingComfortMode === 'dark-paper'
      ? 'bg-[#111621]'
      : readingComfortMode === 'claude-warm' || readingComfortMode === 'sepia'
      ? 'bg-[#f7f2e7]'
      : 'bg-white';

  const canvasFilterStyle = isNativeThemedMd
    ? undefined
    : readingComfortMode === 'dark-paper'
    ? 'invert(0.90) hue-rotate(185deg) contrast(1.06)'
    : readingComfortMode === 'oled-black'
    ? 'invert(1) hue-rotate(180deg) contrast(1.18) brightness(0.96)'
    : readingComfortMode === 'violet-kaona'
    ? 'invert(0.92) sepia(0.32) saturate(2.6) hue-rotate(218deg) brightness(0.92) contrast(1.08)'
    : readingComfortMode === 'emerald-cyber'
    ? 'invert(0.92) sepia(0.38) saturate(2.3) hue-rotate(112deg) brightness(0.9) contrast(1.1)'
    : readingComfortMode === 'ocean-midnight'
    ? 'invert(0.92) sepia(0.36) saturate(2.7) hue-rotate(168deg) brightness(0.91) contrast(1.09)'
    : readingComfortMode === 'rose-dawn'
    ? 'invert(0.91) sepia(0.35) saturate(2.4) hue-rotate(285deg) brightness(0.92) contrast(1.08)'
    : readingComfortMode === 'claude-warm' || readingComfortMode === 'sepia'
    ? 'sepia(0.28) brightness(0.97) contrast(1.02)'
    : undefined;

  return (
    <div
      onPointerDownCapture={() => {
        onActivatePage?.();
      }}
      onDragOver={(e) => {
        if (
          e.dataTransfer.types.includes('application/x-kaona-signature') ||
          e.dataTransfer.types.includes('application/x-kaona-autofill')
        ) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'copy';
          setIsDragOverSignature(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDragOverSignature(false);
        }
      }}
      onDrop={(e) => {
        const sigId = e.dataTransfer.getData('application/x-kaona-signature');
        if (sigId) {
          e.preventDefault();
          e.stopPropagation();
          setIsDragOverSignature(false);
          onActivatePage?.();
          const pt = getNormalizedPointFromClient(e.clientX, e.clientY);
          onDropSignatureAt(sigId, pt.x, pt.y);
          return;
        }
        const autofillText = e.dataTransfer.getData('application/x-kaona-autofill');
        if (autofillText && onDropAutofillTextAt) {
          e.preventDefault();
          e.stopPropagation();
          setIsDragOverSignature(false);
          onActivatePage?.();
          const pt = getNormalizedPointFromClient(e.clientX, e.clientY);
          onDropAutofillTextAt(autofillText, pt.x, pt.y);
        }
      }}
      className={`relative inline-block rounded-lg shadow-[0_24px_70px_-15px_rgba(0,0,0,0.85)] select-none transition-all ${pageBgClass} ${
        isDragOverSignature
          ? 'ring-3 ring-[var(--k-accent)] scale-[1.003]'
          : isActivePage
          ? 'ring-1 ring-[var(--k-accent)]/45'
          : 'ring-1 ring-white/12'
      }`}
      style={{
        width: `${canvasCssSize.width}px`,
        height: `${canvasCssSize.height}px`,
      }}
    >
      {/* Underlying PDF.js Canvas with optional Visual Theme Filter */}
      <canvas
        ref={pdfCanvasRef}
        className="block rounded-lg pointer-events-none transition-[filter] duration-200"
        style={{
          filter: canvasFilterStyle,
          mixBlendMode:
            !isNativeThemedMd &&
            (readingComfortMode === 'violet-kaona' ||
              readingComfortMode === 'emerald-cyber' ||
              readingComfortMode === 'ocean-midnight' ||
              readingComfortMode === 'rose-dawn')
              ? 'screen'
              : undefined,
        }}
      />

      {/* Search Matches Overlay (Ctrl+F) */}
      {searchMatches.length > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {searchMatches.map((m) => {
            const isCurrent = m.id === activeSearchMatchId;
            return (
              <div
                key={m.id}
                style={{
                  left: `${m.x * 100}%`,
                  top: `${m.y * 100}%`,
                  width: `${m.width * 100}%`,
                  height: `${m.height * 100}%`,
                }}
                className={`absolute rounded-sm transition-all ${
                  isCurrent
                    ? 'bg-amber-400/55 ring-2 ring-amber-500 shadow-[0_0_12px_rgba(245,158,11,0.9)] z-20 scale-105'
                    : 'bg-yellow-300/38 ring-1 ring-amber-400/70'
                }`}
              />
            );
          })}
        </div>
      )}

      {/* Live Watermark Preview Overlay */}
      {watermark.enabled && watermark.text.trim() && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden flex items-center justify-center">
          <div
            style={{
              opacity: watermark.opacity,
              color: watermark.color,
              fontSize: `${(watermark.fontSize || 48) * zoom}px`,
              transform:
                watermark.position === 'diagonal'
                  ? `rotate(${-watermark.angle}deg)`
                  : undefined,
              alignSelf:
                watermark.position === 'header'
                  ? 'flex-start'
                  : watermark.position === 'footer'
                  ? 'flex-end'
                  : 'center',
              marginTop: watermark.position === 'header' ? `${16 * zoom}px` : undefined,
              marginBottom: watermark.position === 'footer' ? `${16 * zoom}px` : undefined,
            }}
            className="font-extrabold tracking-widest uppercase whitespace-nowrap select-none"
          >
            {watermark.text}
          </div>
        </div>
      )}

      {/* Interactive Annotation Layer */}
      <div
        ref={overlayRef}
        onPointerDown={handleOverlayPointerDown}
        onPointerMove={handleOverlayPointerMove}
        onPointerUp={handleOverlayPointerUp}
        onPointerLeave={() => setHoverPt(null)}
        style={{
          touchAction:
            activeTool === 'select' || activeTool === 'pan' ? 'pan-x pan-y' : 'none',
        }}
        className={`absolute inset-0 ${
          activeTool === 'pan'
            ? 'cursor-grab active:cursor-grabbing'
            : activeTool === 'select' || activeTool === 'edit-pdf-text'
            ? 'cursor-default'
            : activeTool === 'text'
            ? 'cursor-text'
            : 'cursor-crosshair'
        }`}
      >
        {/* PILLAR 1: Native Selectable Text Layer, Clickable Hyperlinks, Inline AcroForm Inputs & Native Comment Pins in Select Mode */}
        {activeTool === 'select' && !interaction && (
          <>
            {/* 1A. Selectable Transparent Text Spans (Ctrl+C & Mouse Drag Selection) */}
            {pageTextSpans.length > 0 && (
              <div
                ref={selectableTextLayerRef}
                onMouseDown={() => {
                  if (selectedAnnotationId) onSelectAnnotation(null);
                  setOpenNativeCommentId(null);
                }}
                onMouseUp={() => {
                  window.setTimeout(() => {
                    const sel = window.getSelection();
                    if (
                      !sel ||
                      sel.isCollapsed ||
                      !sel.toString().trim() ||
                      !selectableTextLayerRef.current ||
                      !overlayRef.current
                    ) {
                      setTextSelectionMenu(null);
                      return;
                    }
                    if (!selectableTextLayerRef.current.contains(sel.anchorNode)) {
                      return;
                    }
                    try {
                      const range = sel.getRangeAt(0);
                      const rect = range.getBoundingClientRect();
                      const overlayRect = overlayRef.current.getBoundingClientRect();
                      if (rect.width < 2 && rect.height < 2) {
                        setTextSelectionMenu(null);
                        return;
                      }
                      const nx = Math.max(0, Math.min(0.98, (rect.left - overlayRect.left) / Math.max(1, overlayRect.width)));
                      const ny = Math.max(0, Math.min(0.98, (rect.top - overlayRect.top) / Math.max(1, overlayRect.height)));
                      const nw = Math.max(0.02, Math.min(1 - nx, rect.width / Math.max(1, overlayRect.width)));
                      const nh = Math.max(0.014, Math.min(1 - ny, rect.height / Math.max(1, overlayRect.height)));
                      setTextSelectionMenu({
                        text: sel.toString().replace(/\s+/g, ' ').trim(),
                        x: nx,
                        y: ny,
                        width: nw,
                        height: nh,
                      });
                    } catch {
                      setTextSelectionMenu(null);
                    }
                  }, 15);
                }}
                className="absolute inset-0 z-10 select-text overflow-hidden"
              >
                {pageTextSpans.map((sp, sIdx) => (
                  <span
                    key={sIdx}
                    style={{
                      left: `${sp.x * 100}%`,
                      top: `${sp.y * 100}%`,
                      width: `${sp.width * 100}%`,
                      height: `${sp.height * 100}%`,
                      fontSize: `${Math.max(7, sp.height * canvasCssSize.height * 0.82)}px`,
                      lineHeight: 1,
                    }}
                    className="absolute whitespace-pre text-transparent selection:bg-sky-500/35 selection:text-transparent cursor-text"
                  >
                    {sp.text}{' '}
                  </span>
                ))}
              </div>
            )}

            {/* 1B. Floating Glassmorphic Action Pill Above Selected Text */}
            {textSelectionMenu && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                style={{
                  left: `${Math.max(4, Math.min(canvasCssSize.width - 330, textSelectionMenu.x * canvasCssSize.width))}px`,
                  top: `${
                    textSelectionMenu.y < 0.08
                      ? (textSelectionMenu.y + textSelectionMenu.height) * canvasCssSize.height + 8
                      : Math.max(4, textSelectionMenu.y * canvasCssSize.height - 42)
                  }px`,
                }}
                className="k-glass-modal absolute z-50 flex items-center gap-1 rounded-xl border border-white/15 bg-[#0b0e16]/95 px-2 py-1 text-[11px] text-white shadow-2xl whitespace-nowrap"
              >
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(textSelectionMenu.text).catch(() => {});
                    onTranslateStatus?.('📋 Texte copié dans le presse-papiers (Ctrl+C)');
                    window.getSelection()?.removeAllRanges();
                    setTextSelectionMenu(null);
                  }}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-white hover:bg-white/12 transition"
                  title="Copier le texte sélectionné (Ctrl+C)"
                >
                  <Copy className="h-3 w-3 text-[var(--k-accent)]" />
                  <span>Copier</span>
                </button>

                <div className="h-3.5 w-px bg-white/12" />

                <button
                  type="button"
                  onClick={() => {
                    const m = textSelectionMenu;
                    onCommitUndoSnapshot?.();
                    onAddAnnotation({
                      id: `ann_hl_${Date.now()}`,
                      pageId: page.id,
                      type: 'highlight',
                      x: m.x,
                      y: m.y,
                      width: m.width,
                      height: m.height,
                      color: highlightColor || '#facc15',
                      opacity: 0.38,
                      snappedText: m.text,
                    });
                    window.getSelection()?.removeAllRanges();
                    setTextSelectionMenu(null);
                  }}
                  className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-amber-300 hover:bg-amber-500/20 transition"
                  title="Surligner la sélection"
                >
                  <Highlighter className="h-3 w-3" />
                  <span>Surligner</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const m = textSelectionMenu;
                    onCommitUndoSnapshot?.();
                    onAddAnnotation({
                      id: `ann_ul_${Date.now()}`,
                      pageId: page.id,
                      type: 'underline',
                      x: m.x,
                      y: m.y,
                      width: m.width,
                      height: m.height,
                      color: '#2563eb',
                      snappedText: m.text,
                    });
                    window.getSelection()?.removeAllRanges();
                    setTextSelectionMenu(null);
                  }}
                  className="rounded-lg p-1 text-sky-300 hover:bg-sky-500/20 transition"
                  title="Souligner la sélection"
                >
                  <Underline className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const m = textSelectionMenu;
                    onCommitUndoSnapshot?.();
                    onAddAnnotation({
                      id: `ann_st_${Date.now()}`,
                      pageId: page.id,
                      type: 'strikethrough',
                      x: m.x,
                      y: m.y,
                      width: m.width,
                      height: m.height,
                      color: '#ef4444',
                      snappedText: m.text,
                    });
                    window.getSelection()?.removeAllRanges();
                    setTextSelectionMenu(null);
                  }}
                  className="rounded-lg p-1 text-rose-300 hover:bg-rose-500/20 transition"
                  title="Barrer la sélection"
                >
                  <StrikethroughIcon className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const m = textSelectionMenu;
                    onCommitUndoSnapshot?.();
                    const pinW = Math.min(0.08, Math.max(0.036, 26 / Math.max(200, page.width)));
                    const pinH = Math.min(0.06, Math.max(0.026, 26 / Math.max(200, page.height)));
                    onAddAnnotation({
                      id: `ann_note_${Date.now()}`,
                      pageId: page.id,
                      type: 'sticky-note',
                      x: Math.min(1 - pinW, m.x + m.width + 0.008),
                      y: Math.max(0, m.y),
                      width: pinW,
                      height: pinH,
                      color: '#f59e0b',
                      text: `« ${m.text.slice(0, 140)} » — `,
                      noteAuthor: authorName || 'Vous',
                      noteCreatedAt: Date.now(),
                      noteResolved: false,
                      noteReplies: [],
                    });
                    window.getSelection()?.removeAllRanges();
                    setTextSelectionMenu(null);
                  }}
                  className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-amber-200 hover:bg-amber-500/20 transition"
                  title="Ajouter une note de relecture sur ce passage"
                >
                  <MessageSquare className="h-3 w-3" />
                  <span>Note</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const m = textSelectionMenu;
                    onCommitUndoSnapshot?.();
                    onAddAnnotation({
                      id: `ann_red_${Date.now()}`,
                      pageId: page.id,
                      type: 'redact',
                      x: Math.max(0, m.x - 0.002),
                      y: Math.max(0, m.y - 0.002),
                      width: Math.min(1 - m.x, m.width + 0.004),
                      height: Math.min(1 - m.y, m.height + 0.004),
                      color: '#f8fafc',
                      backgroundColor: '#09090b',
                      text: '',
                    });
                    window.getSelection()?.removeAllRanges();
                    setTextSelectionMenu(null);
                  }}
                  className="rounded-lg p-1 text-zinc-300 hover:bg-white/15 transition"
                  title="Caviarder ce passage"
                >
                  <EyeOff className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const m = textSelectionMenu;
                    window.getSelection()?.removeAllRanges();
                    setTextSelectionMenu(null);
                    onCommitUndoSnapshot?.();
                    const annId = `ann_tr_${Date.now()}`;
                    onAddAnnotation({
                      id: annId,
                      pageId: page.id,
                      type: 'translation',
                      x: m.x,
                      y: m.y,
                      width: Math.max(0.18, m.width),
                      height: Math.max(0.032, m.height * 1.15),
                      backgroundColor: '#ffffff',
                      color: '#0f172a',
                      fontSize: 10.5,
                      sourceText: m.text,
                      sourceLang: translateSourceLang,
                      targetLang: translateTargetLang,
                      translationDisplayMode: 'bilingual-card',
                      text: '🌐 Traduction en cours…',
                    });
                    translateTextHybrid(m.text, translateSourceLang, translateTargetLang).then((res) => {
                      onUpdateAnnotation(annId, {
                        text: res.translatedText,
                        sourceLang: res.detectedSourceLang,
                      });
                    });
                  }}
                  className="rounded-lg p-1 text-sky-300 hover:bg-sky-500/20 transition"
                  title="Traduire ce passage"
                >
                  <Globe className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* 1C. Clickable Native PDF Hyperlinks & Internal Page Jumps */}
            {nativeLinks.map((lnk) =>
              lnk.externalUrl ? (
                <a
                  key={lnk.id}
                  href={lnk.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  title={`Ouvrir le lien : ${lnk.externalUrl}`}
                  style={{
                    left: `${lnk.x * 100}%`,
                    top: `${lnk.y * 100}%`,
                    width: `${lnk.width * 100}%`,
                    height: `${lnk.height * 100}%`,
                  }}
                  className="absolute z-[14] rounded-[2px] border-b border-transparent hover:border-sky-500 hover:bg-sky-500/12 cursor-pointer transition-colors"
                />
              ) : lnk.targetSourcePageIndex !== undefined ? (
                <button
                  key={lnk.id}
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onJumpToSourcePage?.(page.sourceDocId, lnk.targetSourcePageIndex!);
                  }}
                  title={`Aller à la page ${lnk.targetSourcePageIndex + 1} du document`}
                  style={{
                    left: `${lnk.x * 100}%`,
                    top: `${lnk.y * 100}%`,
                    width: `${lnk.width * 100}%`,
                    height: `${lnk.height * 100}%`,
                  }}
                  className="absolute z-[14] rounded-[2px] hover:bg-[rgba(var(--k-accent-rgb),0.14)] hover:ring-1 hover:ring-[var(--k-accent)]/60 cursor-pointer transition"
                />
              ) : null
            )}

            {/* 1D. Direct Inline AcroForm Inputs Right on the Page (Tab-navigable) */}
            {onChangeInlineFormField &&
              nativeFormWidgets.map((w) => {
                const val =
                  inlineFormValues[w.fieldName] !== undefined
                    ? inlineFormValues[w.fieldName]
                    : w.value;
                return (
                  <div
                    key={w.id}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      left: `${w.x * 100}%`,
                      top: `${w.y * 100}%`,
                      width: `${w.width * 100}%`,
                      height: `${w.height * 100}%`,
                    }}
                    className="absolute z-[16]"
                  >
                    {w.fieldType === 'checkbox' ? (
                      <button
                        type="button"
                        disabled={w.readOnly}
                        onClick={() => onChangeInlineFormField(w.fieldName, !Boolean(val))}
                        title={w.tooltip}
                        className={`flex h-full w-full items-center justify-center rounded-[2px] border transition ${
                          val
                            ? 'border-blue-600 bg-blue-600/20 text-blue-900 font-bold'
                            : 'border-sky-500/45 bg-sky-500/10 hover:bg-sky-500/20 text-transparent'
                        }`}
                        style={{ fontSize: `${Math.max(10, w.height * canvasCssSize.height * 0.72)}px` }}
                      >
                        <KaonaDrawnCheck className="h-[72%] w-[72%]" animate={false} />
                      </button>
                    ) : w.fieldType === 'dropdown' ? (
                      <select
                        disabled={w.readOnly}
                        value={String(val ?? '')}
                        onChange={(e) => onChangeInlineFormField(w.fieldName, e.target.value)}
                        title={w.tooltip}
                        style={{
                          fontSize: `${Math.max(9, Math.min(14, w.height * canvasCssSize.height * 0.62))}px`,
                        }}
                        className="h-full w-full rounded-[2px] border border-sky-500/40 bg-sky-50/85 px-1 text-slate-900 focus:bg-white focus:border-[var(--k-accent)] focus:ring-1 focus:ring-[var(--k-accent)] focus:outline-none"
                      >
                        <option value="">—</option>
                        {(w.options || []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : w.fieldType === 'multiline' ? (
                      <textarea
                        disabled={w.readOnly}
                        value={String(val ?? '')}
                        onChange={(e) => onChangeInlineFormField(w.fieldName, e.target.value)}
                        placeholder={w.tooltip}
                        style={{
                          fontSize: `${Math.max(9.5, 11 * zoom)}px`,
                        }}
                        className="h-full w-full resize-none rounded-[2px] border border-sky-500/35 bg-sky-500/[0.08] p-1 text-slate-900 hover:bg-sky-500/[0.14] focus:bg-white/95 focus:border-[var(--k-accent)] focus:ring-2 focus:ring-[var(--k-accent)]/50 focus:outline-none"
                      />
                    ) : (
                      <input
                        type="text"
                        disabled={w.readOnly}
                        value={String(val ?? '')}
                        onChange={(e) => onChangeInlineFormField(w.fieldName, e.target.value)}
                        title={w.tooltip}
                        style={{
                          fontSize: `${Math.max(9, Math.min(16 * zoom, w.height * canvasCssSize.height * 0.66))}px`,
                        }}
                        className="h-full w-full rounded-[2px] border border-sky-500/35 bg-sky-500/[0.08] px-1 text-slate-900 hover:bg-sky-500/[0.14] focus:bg-white/95 focus:border-[var(--k-accent)] focus:ring-2 focus:ring-[var(--k-accent)]/50 focus:outline-none"
                      />
                    )}
                  </div>
                );
              })}

            {/* 1E. Existing Native PDF Comment Pins (Acrobat / macOS Preview) */}
            {nativeComments.map((nc) => {
              const isOpen = openNativeCommentId === nc.id;
              return (
                <div
                  key={nc.id}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenNativeCommentId(isOpen ? null : nc.id);
                  }}
                  style={{
                    left: `${nc.x * 100}%`,
                    top: `${nc.y * 100}%`,
                  }}
                  className="absolute z-[18]"
                >
                  <button
                    type="button"
                    title={`${nc.author}: ${nc.contents}`}
                    style={{ backgroundColor: nc.colorHex }}
                    className="flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-[#0b0c10] shadow-md hover:scale-110 transition"
                  >
                    <MessageSquare className="h-3 w-3" />
                  </button>

                  {isOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className={`k-glass-modal absolute top-4 ${
                        nc.x > 0.55 ? 'right-0' : 'left-0'
                      } z-50 w-64 rounded-xl border border-white/15 bg-[#0d1018]/95 p-3 text-xs text-white shadow-2xl`}
                    >
                      <div className="flex items-center justify-between border-b border-white/10 pb-1.5 mb-1.5">
                        <span className="font-semibold text-amber-300 truncate">{nc.author}</span>
                        <span className="text-[10px] text-white/50">Commentaire PDF</span>
                      </div>
                      <p className="text-[11.5px] leading-relaxed text-white/90 whitespace-pre-wrap">
                        {nc.contents}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          onCommitUndoSnapshot?.();
                          const pinW = Math.min(0.08, Math.max(0.036, 26 / Math.max(200, page.width)));
                          const pinH = Math.min(0.06, Math.max(0.026, 26 / Math.max(200, page.height)));
                          onAddAnnotation({
                            id: `ann_note_imp_${Date.now()}`,
                            pageId: page.id,
                            type: 'sticky-note',
                            x: Math.max(0, Math.min(1 - pinW, nc.x)),
                            y: Math.max(0, Math.min(1 - pinH, nc.y)),
                            width: pinW,
                            height: pinH,
                            color: '#f59e0b',
                            text: nc.contents,
                            noteAuthor: nc.author || 'Auteur PDF',
                            noteCreatedAt: Date.now(),
                            noteResolved: false,
                            noteReplies: [],
                          });
                          setOpenNativeCommentId(null);
                        }}
                        className="mt-2.5 w-full rounded-lg bg-white/10 py-1 text-[10.5px] font-medium text-[var(--k-accent)] hover:bg-white/15 transition"
                      >
                        Convertir en fil de note Kaona
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}

        {/* In-Place Native PDF Text Edit Interactive Line Targets */}
        {activeTool === 'edit-pdf-text' &&
          nativeTextLines.map((line) => {
            // Hide target box if an active native edit patch already covers this line
            const alreadyEdited = annotations.some(
              (a) =>
                a.isNativeTextEdit &&
                Math.abs(a.y - line.y) < 0.012 &&
                Math.min(a.x + a.width, line.x + line.width) - Math.max(a.x, line.x) >
                  line.width * 0.45
            );
            if (alreadyEdited) return null;

            return (
              <div
                key={line.id}
                title={`Cliquer pour éditer : « ${line.text} » (${line.fontSizePt} pt)`}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  e.preventDefault();
                  onActivatePage?.();
                  onCommitUndoSnapshot?.();
                  const { paperHex, inkHex } = sampleNativeTextColorsFromCanvas(
                    pdfCanvasRef.current,
                    line
                  );
                  const newAnn: PageAnnotation = {
                    id: `ann_nedit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    pageId: page.id,
                    type: 'text',
                    isNativeTextEdit: true,
                    originalText: line.text,
                    x: line.x,
                    y: line.y,
                    width: line.width,
                    height: line.height,
                    text: line.text,
                    fontSize: line.fontSizePt,
                    fontFamily: line.fontFamily,
                    fontWeight: line.fontWeight,
                    fontStyle: line.fontStyle,
                    color: inkHex,
                    backgroundColor: paperHex,
                  };
                  onAddAnnotation(newAnn);
                }}
                style={{
                  left: `${line.x * 100}%`,
                  top: `${line.y * 100}%`,
                  width: `${line.width * 100}%`,
                  height: `${line.height * 100}%`,
                }}
                className="absolute z-10 rounded-[2px] border border-dashed border-[var(--k-accent)]/35 hover:border-[var(--k-accent)] hover:bg-[rgba(var(--k-accent-rgb),0.12)] cursor-text transition-colors"
              />
            );
          })}
        {/* Live Arrow or Calibrated Ruler Drag Preview */}
        {highlightDrag && (activeTool === 'arrow' || activeTool === 'measure') && (
          <svg className="pointer-events-none absolute inset-0 z-30 h-full w-full overflow-visible">
            <line
              x1={highlightDrag.startX * canvasCssSize.width}
              y1={highlightDrag.startY * canvasCssSize.height}
              x2={highlightDrag.curX * canvasCssSize.width}
              y2={highlightDrag.curY * canvasCssSize.height}
              stroke={activeTool === 'measure' ? '#0284c7' : '#ef4444'}
              strokeWidth={2.5 * zoom}
              strokeDasharray={activeTool === 'measure' ? '5,3' : undefined}
              strokeLinecap="round"
            />
            {activeTool === 'measure' && (
              <text
                x={((highlightDrag.startX + highlightDrag.curX) / 2) * canvasCssSize.width}
                y={((highlightDrag.startY + highlightDrag.curY) / 2) * canvasCssSize.height - 8}
                fill="#38bdf8"
                fontSize={12}
                fontWeight="bold"
                textAnchor="middle"
              >
                {
                  computePhysicalMeasurementLabel(
                    { x: highlightDrag.startX, y: highlightDrag.startY },
                    { x: highlightDrag.curX, y: highlightDrag.curY },
                    page.width,
                    page.height,
                    'cm',
                    1
                  ).formatted
                }
              </text>
            )}
          </svg>
        )}

        {/* Live Smart Highlight / Magic Eraser / Visual Translator / Box Drag Selection */}
        {highlightDrag &&
          (activeTool === 'highlight' ||
            activeTool === 'strikethrough' ||
            activeTool === 'underline' ||
            activeTool === 'magic-eraser' ||
            activeTool === 'translate' ||
            activeTool === 'whiteout' ||
            activeTool === 'redact' ||
            activeTool === 'rectangle' ||
            activeTool === 'ellipse' ||
            activeTool === 'callout' ||
            activeTool === 'blur-card' ||
            activeTool === 'form-field' ||
            activeTool === 'snippet') && (
            <div
              style={{
                left: `${Math.min(highlightDrag.startX, highlightDrag.curX) * 100}%`,
                top: `${Math.min(highlightDrag.startY, highlightDrag.curY) * 100}%`,
                width: `${
                  Math.max(0.015, Math.abs(highlightDrag.curX - highlightDrag.startX)) * 100
                }%`,
                height: `${
                  Math.max(0.015, Math.abs(highlightDrag.curY - highlightDrag.startY)) * 100
                }%`,
                backdropFilter: activeTool === 'blur-card' ? 'blur(12px)' : undefined,
                WebkitBackdropFilter: activeTool === 'blur-card' ? 'blur(12px)' : undefined,
                backgroundColor:
                  activeTool === 'snippet'
                    ? 'rgba(var(--k-accent-rgb), 0.16)'
                    : activeTool === 'magic-eraser'
                    ? 'rgba(16, 185, 129, 0.25)'
                    : activeTool === 'translate'
                    ? 'rgba(56, 189, 248, 0.25)'
                    : activeTool === 'redact'
                    ? 'rgba(9, 9, 11, 0.85)'
                    : activeTool === 'whiteout'
                    ? 'rgba(255, 255, 255, 0.92)'
                    : activeTool === 'rectangle' || activeTool === 'underline'
                    ? 'rgba(37, 99, 235, 0.14)'
                    : activeTool === 'ellipse' || activeTool === 'strikethrough'
                    ? 'rgba(239, 68, 68, 0.14)'
                    : activeTool === 'callout'
                    ? 'rgba(254, 243, 199, 0.78)'
                    : activeTool === 'blur-card'
                    ? 'rgba(255, 255, 255, 0.34)'
                    : activeTool === 'form-field'
                    ? 'rgba(37, 99, 235, 0.14)'
                    : highlightColor || '#facc15',
              }}
              className={`pointer-events-none absolute opacity-85 ${
                activeTool === 'ellipse'
                  ? 'rounded-full border-2 border-rose-500'
                  : activeTool === 'blur-card'
                  ? 'rounded-xl'
                  : 'rounded-sm'
              } ${
                activeTool === 'snippet'
                  ? 'border-2 border-dashed border-[var(--k-accent)] shadow-[0_0_24px_rgba(var(--k-accent-rgb),0.45)]'
                  : activeTool === 'magic-eraser'
                  ? 'border-2 border-dashed border-emerald-400'
                  : activeTool === 'translate'
                  ? 'border-2 border-dashed border-sky-400'
                  : activeTool === 'redact' || activeTool === 'strikethrough'
                  ? 'border-2 border-rose-500'
                  : activeTool === 'whiteout'
                  ? 'border-2 border-dashed border-slate-400'
                  : activeTool === 'rectangle' || activeTool === 'underline'
                  ? 'border-2 border-blue-500'
                  : activeTool === 'callout'
                  ? 'border-2 border-amber-500'
                  : activeTool === 'ellipse'
                  ? ''
                  : activeTool === 'blur-card'
                  ? 'border border-white/70 shadow-lg'
                  : activeTool === 'form-field'
                  ? 'border-2 border-dashed border-blue-500'
                  : highlightIsTemporary
                  ? 'border-2 border-dashed border-sky-400'
                  : 'border border-amber-500'
              }`}
            />
          )}

        {/* Live Freehand Stroke while drawing */}
        {isDrawingFreehand && liveFreehand.length > 1 && (
          <svg className="pointer-events-none absolute inset-0 w-full h-full">
            <polyline
              fill="none"
              stroke={freehandColor}
              strokeWidth={freehandStrokeWidth * zoom}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={liveFreehand
                .map((p) => `${p.x * canvasCssSize.width},${p.y * canvasCssSize.height}`)
                .join(' ')}
            />
          </svg>
        )}

        {/* Placed Page Annotations */}
        {annotations.map((ann) => {
          const isSelected = ann.id === selectedAnnotationId;
          const leftPx = ann.x * canvasCssSize.width;
          const topPx = ann.y * canvasCssSize.height;
          const widthPx = ann.width * canvasCssSize.width;
          const heightPx = ann.height * canvasCssSize.height;

          return (
            <div
              key={ann.id}
              onClick={(e) => {
                e.stopPropagation();
                onSelectAnnotation(ann.id);
              }}
              onPointerDown={(e) => {
                if (activeTool === 'pan' || e.button === 1) return;
                e.stopPropagation();
                onSelectAnnotation(ann.id);
                onCommitUndoSnapshot?.();
                setInteraction({
                  mode: 'move',
                  annId: ann.id,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origX: ann.x,
                  origY: ann.y,
                  origW: ann.width,
                  origH: ann.height,
                  origStartPoint: ann.startPoint ? { ...ann.startPoint } : undefined,
                  origEndPoint: ann.endPoint ? { ...ann.endPoint } : undefined,
                });
              }}
              style={{
                left: `${leftPx}px`,
                top: `${topPx}px`,
                width: `${widthPx}px`,
                height: `${heightPx}px`,
                opacity: ann.opacity ?? 1,
              }}
              className={`group absolute transition-shadow ${
                isSelected
                  ? 'ring-2 ring-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.08)] z-30 shadow-lg'
                  : 'hover:ring-1 hover:ring-[var(--k-accent)]/70 z-20'
              } cursor-move`}
            >
              {/* Floating Glassmorphic Mini Action Toolbar when Selected (auto-flips vertical & horizontal to never overflow page) */}
              {isSelected && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  className={`k-glass-modal absolute ${
                    ann.y < 0.09 ? 'top-full mt-2.5' : '-top-11'
                  } ${
                    ann.x > 0.52 ? 'right-0' : 'left-0'
                  } flex flex-col gap-1 rounded-xl px-2.5 py-1 text-xs text-white shadow-2xl whitespace-nowrap z-40`}
                >
                  <div className="flex items-center gap-1">
                    <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--k-accent)] px-1">
                      <Move className="h-3 w-3" />
                      {ann.isNativeTextEdit ? 'ÉDITION PDF' : ann.type}
                    </span>

                    {ann.isNativeTextEdit && (
                      <div className="flex items-center gap-1 border-l border-white/15 pl-1.5">
                        <button
                          type="button"
                          onClick={() => onDeleteAnnotation(ann.id)}
                          title={`Restaurer le texte natif d’origine : « ${ann.originalText || ''} »`}
                          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] bg-white/10 text-white hover:bg-white/20 transition"
                        >
                          <RotateCcw className="h-3 w-3 text-[var(--k-accent)]" />
                          Original
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateAnnotation(ann.id, { text: '' })}
                          title="Effacer complètement cette ligne du PDF (conserve le fond papier propre)"
                          className="rounded px-1.5 py-0.5 text-[10.5px] bg-white/5 text-white/80 hover:bg-white/15 border border-white/10 transition"
                        >
                          Vider
                        </button>
                      </div>
                    )}

                    {(ann.type === 'text' ||
                      ann.type === 'date' ||
                      ann.type === 'blur-card' ||
                      ann.type === 'whiteout' ||
                      ann.type === 'redact') && (
                      <div className="flex items-center gap-1 border-l border-white/15 pl-1.5">
                        {(ann.type === 'text' || ann.type === 'date' || ann.type === 'blur-card') && (
                          <KaonaSelect
                            value={ann.fontFamily || 'Inter'}
                            onChange={(e) =>
                              onUpdateAnnotation(ann.id, {
                                fontFamily: e.target.value as PageAnnotation['fontFamily'],
                              })
                            }
                            title="Police d'écriture"
                            className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-white border border-white/15 focus:outline-none"
                          >
                            <option value="Inter" className="bg-zinc-900 text-white">
                              Inter (Sans)
                            </option>
                            <option value="Times" className="bg-zinc-900 text-white">
                              Times (Serif)
                            </option>
                            <option value="Playfair" className="bg-zinc-900 text-white">
                              Playfair (Titre)
                            </option>
                            <option value="Courier" className="bg-zinc-900 text-white">
                              Courier (Code)
                            </option>
                            <option value="Signature" className="bg-zinc-900 text-white">
                              Cursive (Plume)
                            </option>
                          </KaonaSelect>
                        )}

                        <TypeIcon className="h-3 w-3 text-white/60" />
                        <input
                          type="number"
                          min={8}
                          max={72}
                          value={ann.fontSize || 15}
                          onChange={(e) =>
                            onUpdateAnnotation(ann.id, {
                              fontSize: Number(e.target.value) || 14,
                            })
                          }
                          title="Taille de police (pt)"
                          className="w-11 rounded bg-white/10 px-1 py-0.5 text-[11px] text-white border border-white/15"
                        />

                        {(ann.type === 'text' || ann.type === 'date' || ann.type === 'blur-card') && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateAnnotation(ann.id, {
                                  fontWeight: ann.fontWeight === 'bold' ? 'normal' : 'bold',
                                })
                              }
                              title="Gras (Bold)"
                              className={`rounded p-1 transition ${
                                ann.fontWeight === 'bold'
                                  ? 'bg-[var(--k-accent)] text-black'
                                  : 'text-white/80 hover:bg-white/10'
                              }`}
                            >
                              <Bold className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateAnnotation(ann.id, {
                                  fontStyle: ann.fontStyle === 'italic' ? 'normal' : 'italic',
                                })
                              }
                              title="Italique"
                              className={`rounded p-1 transition ${
                                ann.fontStyle === 'italic'
                                  ? 'bg-[var(--k-accent)] text-black'
                                  : 'text-white/80 hover:bg-white/10'
                              }`}
                            >
                              <Italic className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateAnnotation(ann.id, {
                                  textUnderline: !ann.textUnderline,
                                })
                              }
                              title="Souligné"
                              className={`rounded p-1 transition ${
                                ann.textUnderline
                                  ? 'bg-[var(--k-accent)] text-black'
                                  : 'text-white/80 hover:bg-white/10'
                              }`}
                            >
                              <Underline className="h-3 w-3" />
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                onUpdateAnnotation(ann.id, {
                                  textAlign:
                                    ann.textAlign === 'center'
                                      ? 'right'
                                      : ann.textAlign === 'right'
                                      ? 'left'
                                      : 'center',
                                })
                              }
                              title="Alignement (Gauche / Centré / Droite)"
                              className="rounded p-1 text-white/80 hover:bg-white/10 transition"
                            >
                              {ann.textAlign === 'center' ? (
                                <AlignCenter className="h-3 w-3 text-[var(--k-accent)]" />
                              ) : ann.textAlign === 'right' ? (
                                <AlignRight className="h-3 w-3 text-[var(--k-accent)]" />
                              ) : (
                                <AlignLeft className="h-3 w-3" />
                              )}
                            </button>
                          </>
                        )}

                        <input
                          type="color"
                          value={ann.color || '#0f172a'}
                          onChange={(e) =>
                            onUpdateAnnotation(ann.id, { color: e.target.value })
                          }
                          title="Couleur du texte"
                          className="h-5 w-5 cursor-pointer bg-transparent border-0"
                        />

                        {(ann.type === 'text' || ann.type === 'date') && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateAnnotation(ann.id, {
                                backgroundColor:
                                  ann.backgroundColor && ann.backgroundColor !== 'transparent'
                                    ? 'transparent'
                                    : '#ffffff',
                              })
                            }
                            title="Fond blanc opaque / Transparent"
                            className={`rounded px-1.5 py-0.5 text-[10px] border transition ${
                              ann.backgroundColor && ann.backgroundColor !== 'transparent'
                                ? 'bg-white text-black border-white font-semibold'
                                : 'bg-white/5 text-white/70 border-white/15'
                            }`}
                          >
                            Fond
                          </button>
                        )}
                      </div>
                    )}

                    {/* Smart Highlight Controls: Permanent vs Temporary + Copy Snapped Text */}
                    {ann.type === 'highlight' && (
                      <div className="flex items-center gap-1 border-l border-white/15 pl-1.5">
                        <input
                          type="color"
                          value={ann.color || '#facc15'}
                          onChange={(e) =>
                            onUpdateAnnotation(ann.id, { color: e.target.value })
                          }
                          title="Couleur du surlignage"
                          className="h-5 w-5 cursor-pointer bg-transparent border-0"
                        />

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateAnnotation(ann.id, {
                              isTemporary: !ann.isTemporary,
                            })
                          }
                          title="Basculer entre Surlignage Permanent (gravé dans le PDF) et Surlignage Temporaire (de travail)"
                          className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold border transition ${
                            ann.isTemporary
                              ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                              : 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                          }`}
                        >
                          {ann.isTemporary ? (
                            <>
                              <Clock className="h-3 w-3 text-sky-300" />
                              Temporaire
                            </>
                          ) : (
                            <>
                              <Pin className="h-3 w-3 text-amber-300" />
                              Permanent
                            </>
                          )}
                        </button>

                        {ann.snappedText && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard
                                .writeText(ann.snappedText || '')
                                .catch(() => {});
                            }}
                            title={`Copier le texte surligné : « ${ann.snappedText} »`}
                            className="flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] bg-white/10 text-white hover:bg-white/20 transition"
                          >
                            <Copy className="h-3 w-3 text-[var(--k-accent)]" />
                            Copier texte
                          </button>
                        )}
                      </div>
                    )}

                    {/* Collaborative Review Markup & Vector Shape Color Controls */}
                    {(ann.type === 'strikethrough' ||
                      ann.type === 'underline' ||
                      ann.type === 'arrow' ||
                      ann.type === 'ellipse' ||
                      ann.type === 'callout' ||
                      ann.type === 'sticky-note') && (
                      <div className="flex items-center gap-1.5 border-l border-white/15 pl-1.5">
                        <input
                          type="color"
                          value={ann.color || '#ef4444'}
                          onChange={(e) =>
                            onUpdateAnnotation(ann.id, {
                              color: e.target.value,
                              borderColor:
                                ann.type === 'ellipse' || ann.type === 'callout'
                                  ? e.target.value
                                  : ann.borderColor,
                            })
                          }
                          title="Couleur de l’annotation"
                          className="h-5 w-5 cursor-pointer bg-transparent border-0"
                        />
                        {ann.snappedText && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(ann.snappedText || '').catch(() => {});
                            }}
                            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] bg-white/10 text-white hover:bg-white/20"
                          >
                            <Copy className="h-3 w-3 text-[var(--k-accent)]" />
                            Copier texte
                          </button>
                        )}
                      </div>
                    )}

                    {/* Calibrated Physical Ruler Controls (mm / cm / m / in + Scale Ratio + 1-click Calibration) */}
                    {ann.type === 'measure' && (
                      <div className="flex items-center gap-1.5 border-l border-white/15 pl-1.5">
                        <Ruler className="h-3 w-3 text-sky-400" />
                        <KaonaSelect
                          value={ann.measureUnit || 'cm'}
                          onChange={(e) =>
                            onUpdateAnnotation(ann.id, {
                              measureUnit: e.target.value as NonNullable<PageAnnotation['measureUnit']>,
                            })
                          }
                          title="Unité de mesure physique"
                          className="rounded bg-white/10 px-1.5 py-0.5 text-[10.5px] text-white border border-white/15"
                        >
                          <option value="mm" className="bg-zinc-900 text-white">mm</option>
                          <option value="cm" className="bg-zinc-900 text-white">cm</option>
                          <option value="m" className="bg-zinc-900 text-white">m</option>
                          <option value="in" className="bg-zinc-900 text-white">pouces (in)</option>
                        </KaonaSelect>

                        <KaonaSelect
                          value={String(ann.measureScaleRatio || 1)}
                          onChange={(e) =>
                            onUpdateAnnotation(ann.id, {
                              measureScaleRatio: Number(e.target.value) || 1,
                            })
                          }
                          title="Échelle du plan (ex: 1:50, 1:100)"
                          className="rounded bg-white/10 px-1.5 py-0.5 text-[10.5px] text-white border border-white/15"
                        >
                          <option value="1" className="bg-zinc-900 text-white">Échelle 1:1</option>
                          <option value="10" className="bg-zinc-900 text-white">1:10</option>
                          <option value="20" className="bg-zinc-900 text-white">1:20</option>
                          <option value="50" className="bg-zinc-900 text-white">1:50</option>
                          <option value="100" className="bg-zinc-900 text-white">1:100</option>
                          <option value="200" className="bg-zinc-900 text-white">1:200</option>
                          <option value="500" className="bg-zinc-900 text-white">1:500</option>
                        </KaonaSelect>

                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          value={measureCalibrateDraft}
                          onChange={(e) => setMeasureCalibrateDraft(e.target.value)}
                          placeholder={`Réel (${ann.measureUnit || 'cm'})`}
                          title="Entrer la longueur réelle connue de ce segment pour calibrer l’échelle automatiquement"
                          className="w-20 rounded bg-black/40 px-1.5 py-0.5 text-[10.5px] text-sky-200 border border-sky-400/35 focus:outline-none"
                        />
                        {measureCalibrateDraft && Number(measureCalibrateDraft) > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const sp = ann.startPoint || { x: ann.x, y: ann.y + ann.height / 2 };
                              const ep = ann.endPoint || { x: ann.x + ann.width, y: ann.y + ann.height / 2 };
                              const base1to1 = computePhysicalMeasurementLabel(
                                sp,
                                ep,
                                page.width,
                                page.height,
                                ann.measureUnit || 'cm',
                                1
                              ).value;
                              if (base1to1 > 0.0001) {
                                const newRatio = Number((Number(measureCalibrateDraft) / base1to1).toFixed(4));
                                onUpdateAnnotation(ann.id, { measureScaleRatio: newRatio });
                                setMeasureCalibrateDraft('');
                              }
                            }}
                            className="rounded bg-sky-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/35"
                          >
                            Calibrer
                          </button>
                        )}
                      </div>
                    )}

                    {/* Magic Eraser (Gomme Caméléon) Controls: Switch Eraser Mode + Font Size */}
                    {ann.type === 'magic-eraser' && (
                      <div className="flex items-center gap-1.5 border-l border-white/15 pl-1.5">
                        <KaonaSelect
                          value={ann.eraserMode || 'chameleon-grain'}
                          onChange={(e) => {
                            const nextMode = e.target.value as MagicEraserMode;
                            if (pdfCanvasRef.current) {
                              const patch = generateMagicEraserPatchDataUrl(
                                pdfCanvasRef.current,
                                ann.x,
                                ann.y,
                                ann.x + ann.width,
                                ann.y + ann.height,
                                nextMode
                              );
                              onUpdateAnnotation(ann.id, {
                                eraserMode: nextMode,
                                imageDataUrl: patch.dataUrl,
                                backgroundColor: patch.sampledPaperHex,
                              });
                            } else {
                              onUpdateAnnotation(ann.id, { eraserMode: nextMode });
                            }
                          }}
                          title="Mode de la Gomme Caméléon"
                          className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-emerald-200 border border-emerald-400/35 focus:outline-none"
                        >
                          <option value="chameleon-grain" className="bg-zinc-900 text-white">
                            🦎 Fond & Grain Papier Auto
                          </option>
                          <option value="remove-colored-ink" className="bg-zinc-900 text-white">
                            🎨 Retirer Tampon/Stylo (Garder Texte Noir)
                          </option>
                          <option value="feather-inpaint" className="bg-zinc-900 text-white">
                            🪶 Lissage Doux Sans Couture
                          </option>
                        </KaonaSelect>

                        <span
                          className="h-4 w-4 rounded border border-white/30 shrink-0"
                          style={{ backgroundColor: ann.backgroundColor || '#ffffff' }}
                          title={`Teinte papier détectée : ${ann.backgroundColor}`}
                        />
                      </div>
                    )}

                    {/* Visual Paragraph Translator Controls: Target Lang, In-Place vs Bilingual Card, Permanent vs Temporary */}
                    {ann.type === 'translation' && (
                      <div className="flex items-center gap-1 border-l border-white/15 pl-1.5">
                        <KaonaSelect
                          value={ann.targetLang || 'fr'}
                          onChange={(e) => {
                            const nextLang = e.target.value as TranslationLanguageCode;
                            onUpdateAnnotation(ann.id, {
                              targetLang: nextLang,
                              text: '🌐 Traduction en cours…',
                            });
                            translateTextHybrid(
                              ann.sourceText || ann.text || '',
                              ann.sourceLang || 'auto',
                              nextLang
                            ).then((res) => {
                              onUpdateAnnotation(ann.id, {
                                text: res.translatedText,
                                targetLang: nextLang,
                              });
                            });
                          }}
                          title="Langue cible de la traduction"
                          className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-sky-200 border border-sky-400/35 focus:outline-none"
                        >
                          {TRANSLATION_LANGUAGES.map((l) => (
                            <option
                              key={l.code}
                              value={l.code}
                              className="bg-zinc-900 text-white"
                            >
                              {l.flag} {l.label}
                            </option>
                          ))}
                        </KaonaSelect>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateAnnotation(ann.id, {
                              translationDisplayMode:
                                ann.translationDisplayMode === 'bilingual-card'
                                  ? 'in-place'
                                  : 'bilingual-card',
                            })
                          }
                          title="Basculer entre le remplacement Sur Place du paragraphe et la Bulle Bilingue (Original + Traduction)"
                          className="rounded-lg px-2 py-0.5 text-[11px] font-semibold bg-sky-500/20 text-sky-200 border border-sky-400/40"
                        >
                          {ann.translationDisplayMode === 'bilingual-card'
                            ? '💬 Bilingue'
                            : '📌 Sur Place'}
                        </button>

                        <TypeIcon className="h-3 w-3 text-white/60 ml-0.5" />
                        <input
                          type="number"
                          min={7}
                          max={36}
                          step={0.5}
                          value={ann.fontSize || 10.5}
                          onChange={(e) =>
                            onUpdateAnnotation(ann.id, {
                              fontSize: Number(e.target.value) || 10.5,
                            })
                          }
                          title="Taille du texte traduit (pt)"
                          className="w-11 rounded bg-white/10 px-1 py-0.5 text-[11px] text-white border border-white/15"
                        />

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateAnnotation(ann.id, {
                              isTemporary: !ann.isTemporary,
                            })
                          }
                          title="Choisir si la traduction est gravée de façon permanente dans le PDF exporté ou temporaire (lecture seule)"
                          className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold border transition ${
                            ann.isTemporary
                              ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                              : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                          }`}
                        >
                          {ann.isTemporary ? '⏱️ Lecture seule' : '📌 Gravé PDF'}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(ann.text || '').catch(() => {});
                            onTranslateStatus?.('📋 Traduction copiée dans le presse-papiers !');
                          }}
                          title="Copier la traduction"
                          className="rounded-lg px-1.5 py-0.5 text-[11px] bg-white/10 text-white hover:bg-white/20"
                        >
                          <Copy className="h-3 w-3 text-sky-300" />
                        </button>
                      </div>
                    )}

                    {/* Interactive AcroForm Field Controls */}
                    {ann.type === 'form-field' && (
                      <div className="flex items-center gap-1 border-l border-white/15 pl-1.5">
                        <KaonaSelect
                          value={ann.formFieldType || 'text'}
                          onChange={(e) => {
                            const ft = e.target.value as NonNullable<PageAnnotation['formFieldType']>;
                            onUpdateAnnotation(ann.id, {
                              formFieldType: ft,
                              width: ft === 'checkbox' ? 0.032 : Math.max(0.16, ann.width),
                              height:
                                ft === 'checkbox'
                                  ? 0.024
                                  : ft === 'multiline'
                                  ? Math.max(0.09, ann.height)
                                  : ft === 'signature'
                                  ? Math.max(0.06, ann.height)
                                  : ann.height,
                              formFieldOptions:
                                ft === 'dropdown' && (!ann.formFieldOptions || ann.formFieldOptions.length === 0)
                                  ? ['Option 1', 'Option 2', 'Option 3']
                                  : ann.formFieldOptions,
                            });
                          }}
                          title="Type de champ PDF interactif (AcroForm)"
                          className="rounded bg-blue-500/20 px-1.5 py-0.5 text-[11px] text-blue-200 border border-blue-400/40 focus:outline-none"
                        >
                          <option value="text" className="bg-zinc-900 text-white">
                            ⌨️ Zone Texte
                          </option>
                          <option value="multiline" className="bg-zinc-900 text-white">
                            📝 Paragraphe
                          </option>
                          <option value="checkbox" className="bg-zinc-900 text-white">
                            ☑️ Case à cocher
                          </option>
                          <option value="dropdown" className="bg-zinc-900 text-white">
                            ▾ Liste déroulante
                          </option>
                          <option value="date" className="bg-zinc-900 text-white">
                            📅 Champ Date
                          </option>
                          <option value="signature" className="bg-zinc-900 text-white">
                            ✍️ Zone Signature
                          </option>
                        </KaonaSelect>

                        <input
                          type="text"
                          value={ann.formFieldName || ''}
                          onChange={(e) =>
                            onUpdateAnnotation(ann.id, { formFieldName: e.target.value })
                          }
                          placeholder="nom_champ"
                          title="Identifiant technique du champ PDF AcroForm"
                          className="w-24 rounded bg-white/10 px-1.5 py-0.5 text-[10.5px] font-mono text-white border border-white/15 focus:outline-none"
                        />

                        {ann.formFieldType === 'dropdown' ? (
                          <input
                            type="text"
                            value={(ann.formFieldOptions || []).join(', ')}
                            onChange={(e) =>
                              onUpdateAnnotation(ann.id, {
                                formFieldOptions: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                            placeholder="Choix 1, Choix 2…"
                            title="Options de la liste déroulante séparées par une virgule"
                            className="w-36 rounded bg-white/10 px-1.5 py-0.5 text-[10.5px] text-white border border-white/15 focus:outline-none"
                          />
                        ) : (
                          ann.formFieldType !== 'checkbox' && (
                            <input
                              type="text"
                              value={ann.formFieldPlaceholder || ''}
                              onChange={(e) =>
                                onUpdateAnnotation(ann.id, {
                                  formFieldPlaceholder: e.target.value,
                                })
                              }
                              placeholder="Indication…"
                              title="Texte d’indication ou valeur suggérée"
                              className="w-28 rounded bg-white/10 px-1.5 py-0.5 text-[10.5px] text-white border border-white/15 focus:outline-none"
                            />
                          )
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateAnnotation(ann.id, {
                              formFieldRequired: !ann.formFieldRequired,
                            })
                          }
                          title="Champ obligatoire (*)"
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold border transition ${
                            ann.formFieldRequired
                              ? 'bg-rose-500/25 text-rose-200 border-rose-400/50'
                              : 'bg-white/5 text-white/60 border-white/15'
                          }`}
                        >
                          * Requis
                        </button>
                      </div>
                    )}

                    {/* Style / Flou / Texture button for Keynote & PDF visual decoration */}
                    {(ann.type === 'text' ||
                      ann.type === 'image' ||
                      ann.type === 'rectangle' ||
                      ann.type === 'blur-card') && (
                      <button
                        type="button"
                        onClick={() =>
                          setDecorEditAnnId((prev) => (prev === ann.id ? null : ann.id))
                        }
                        title="Styles visuels : Arrondi, Flou (Verre dépoli), Marges, Espacement, Ombre & Texture"
                        className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] border transition ${
                          decorEditAnnId === ann.id || ann.type === 'blur-card'
                            ? 'bg-violet-500/25 text-violet-200 border-violet-400/50'
                            : 'border-transparent text-white/90 hover:bg-white/10'
                        }`}
                      >
                        <Sparkles className="h-3 w-3 text-violet-300" />
                        Style
                      </button>
                    )}

                    {/* Hyperlink button available on ANY text, image, signature, stamp, or box */}
                    <button
                      type="button"
                      onClick={() =>
                        setLinkEditAnnId((prev) => (prev === ann.id ? null : ann.id))
                      }
                      title="Ajouter ou modifier un hyperlien cliquable (URL / Email) sur cet élément"
                      className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] border transition ${
                        ann.linkUrl || linkEditAnnId === ann.id
                          ? 'bg-sky-500/25 text-sky-200 border-sky-400/50'
                          : 'border-transparent text-white/90 hover:bg-white/10'
                      }`}
                    >
                      <Link2 className="h-3 w-3 text-sky-400" />
                      Lien
                    </button>

                    <button
                      type="button"
                      onClick={() => onDuplicateAnnotation(ann.id)}
                      title="Dupliquer sur cette page (Ctrl+D)"
                      className="flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] text-white/90 hover:bg-white/10 transition"
                    >
                      <Copy className="h-3 w-3 text-[var(--k-accent)]" />
                      Cloner
                    </button>

                    <button
                      type="button"
                      onClick={() => onApplyAnnotationToAllPages(ann.id)}
                      title="Copier cette signature ou cet élément au même endroit sur TOUTES les pages"
                      className="flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] text-emerald-300 hover:bg-emerald-500/20 transition"
                    >
                      <Layers className="h-3 w-3 text-emerald-400" />
                      Toutes les pages
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteAnnotation(ann.id)}
                      title="Supprimer (Suppr)"
                      className="rounded-lg p-1 text-rose-400 hover:bg-rose-500/20 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Inline Visual Style, Blur, Spacing & Texture Row */}
                  {(decorEditAnnId === ann.id || ann.type === 'blur-card') && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/10 text-[10.5px]">
                      {(ann.type === 'blur-card' || ann.type === 'image') && (
                        <label className="flex items-center gap-1 text-violet-200" title="Intensité du flou (px)">
                          <span>Flou</span>
                          <input
                            type="range"
                            min={0}
                            max={30}
                            step={1}
                            value={ann.blurRadius ?? (ann.type === 'blur-card' ? 14 : 0)}
                            onChange={(e) =>
                              onUpdateAnnotation(ann.id, { blurRadius: Number(e.target.value) })
                            }
                            className="w-16 accent-violet-400"
                          />
                          <span className="font-mono text-[10px] w-6">
                            {ann.blurRadius ?? (ann.type === 'blur-card' ? 14 : 0)}
                          </span>
                        </label>
                      )}

                      <label className="flex items-center gap-1 text-white/80" title="Rayon d’arrondi des angles (pt)">
                        <span>Arrondi</span>
                        <input
                          type="number"
                          min={0}
                          max={48}
                          value={ann.borderRadius ?? (ann.type === 'blur-card' ? 14 : 0)}
                          onChange={(e) =>
                            onUpdateAnnotation(ann.id, {
                              borderRadius: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-10 rounded bg-white/10 px-1 py-0.5 text-[10px] text-white border border-white/15"
                        />
                      </label>

                      {(ann.type === 'text' || ann.type === 'blur-card') && (
                        <>
                          <label className="flex items-center gap-1 text-white/80" title="Marge intérieure / Padding (pt)">
                            <span>Marge</span>
                            <input
                              type="number"
                              min={0}
                              max={36}
                              value={ann.padding ?? (ann.type === 'blur-card' ? 10 : 4)}
                              onChange={(e) =>
                                onUpdateAnnotation(ann.id, {
                                  padding: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-10 rounded bg-white/10 px-1 py-0.5 text-[10px] text-white border border-white/15"
                            />
                          </label>

                          <label className="flex items-center gap-1 text-white/80" title="Espacement des lettres (px)">
                            <span>Lettres</span>
                            <input
                              type="number"
                              min={-1}
                              max={12}
                              step={0.5}
                              value={ann.letterSpacing ?? 0}
                              onChange={(e) =>
                                onUpdateAnnotation(ann.id, {
                                  letterSpacing: Number(e.target.value) || 0,
                                })
                              }
                              className="w-11 rounded bg-white/10 px-1 py-0.5 text-[10px] text-white border border-white/15"
                            />
                          </label>

                          <label className="flex items-center gap-1 text-white/80" title="Hauteur d’interligne">
                            <span>Interligne</span>
                            <input
                              type="number"
                              min={0.9}
                              max={2.4}
                              step={0.05}
                              value={ann.lineHeight ?? 1.24}
                              onChange={(e) =>
                                onUpdateAnnotation(ann.id, {
                                  lineHeight: Number(e.target.value) || 1.24,
                                })
                              }
                              className="w-12 rounded bg-white/10 px-1 py-0.5 text-[10px] text-white border border-white/15"
                            />
                          </label>
                        </>
                      )}

                      {ann.type === 'blur-card' && (
                        <KaonaSelect
                          value={ann.backgroundColor || 'rgba(255, 255, 255, 0.36)'}
                          onChange={(e) => {
                            const val = e.target.value;
                            const isDarkTint = val.includes('15, 23, 42') || val.includes('30, 18, 60');
                            onUpdateAnnotation(ann.id, {
                              backgroundColor: val,
                              color: isDarkTint ? '#f8fafc' : '#0f172a',
                              borderColor: isDarkTint
                                ? 'rgba(255, 255, 255, 0.24)'
                                : 'rgba(255, 255, 255, 0.65)',
                            });
                          }}
                          title="Teinte du verre dépoli"
                          className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white border border-white/15"
                        >
                          <option value="rgba(255, 255, 255, 0.36)" className="bg-zinc-900 text-white">
                            ❄️ Verre Clair
                          </option>
                          <option value="rgba(15, 23, 42, 0.56)" className="bg-zinc-900 text-white">
                            🌑 Verre Fumé
                          </option>
                          <option value="rgba(30, 18, 60, 0.52)" className="bg-zinc-900 text-white">
                            🔮 Verre Violet
                          </option>
                          <option value="rgba(254, 243, 199, 0.42)" className="bg-zinc-900 text-white">
                            ✨ Verre Ambré
                          </option>
                        </KaonaSelect>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          onUpdateAnnotation(ann.id, {
                            shadowIntensity: (ann.shadowIntensity ?? 0) > 0.1 ? 0 : 0.45,
                          })
                        }
                        className={`rounded px-1.5 py-0.5 text-[10px] border transition ${
                          (ann.shadowIntensity ?? 0) > 0.1
                            ? 'bg-violet-500/25 text-violet-200 border-violet-400/40'
                            : 'bg-white/5 text-white/70 border-white/15'
                        }`}
                      >
                        Ombre
                      </button>

                      <KaonaSelect
                        value={ann.textureType || 'none'}
                        onChange={(e) =>
                          onUpdateAnnotation(ann.id, {
                            textureType: e.target.value as NonNullable<PageAnnotation['textureType']>,
                          })
                        }
                        title="Texture décorative superposée"
                        className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white border border-white/15"
                      >
                        <option value="none" className="bg-zinc-900 text-white">
                          Sans texture
                        </option>
                        <option value="grain" className="bg-zinc-900 text-white">
                          🎞️ Grain fin
                        </option>
                        <option value="linen" className="bg-zinc-900 text-white">
                          🧶 Papier lin
                        </option>
                        <option value="dots" className="bg-zinc-900 text-white">
                          ⠿ Pointillés
                        </option>
                      </KaonaSelect>
                    </div>
                  )}

                  {/* Inline Hyperlink URL Popover Row */}
                  {(linkEditAnnId === ann.id || Boolean(ann.linkUrl)) && (
                    <div className="flex items-center gap-1.5 pt-1 border-t border-white/10">
                      <Link2 className="h-3 w-3 text-sky-400 shrink-0" />
                      <input
                        type="text"
                        value={ann.linkUrl || ''}
                        onChange={(e) =>
                          onUpdateAnnotation(ann.id, { linkUrl: e.target.value })
                        }
                        placeholder="https://exemple.fr ou mailto:contact@..."
                        className="w-56 rounded bg-black/50 px-2 py-0.5 text-[11px] text-sky-200 border border-sky-400/35 focus:outline-none"
                      />
                      {ann.linkUrl && (
                        <>
                          <a
                            href={
                              /^(https?:\/\/|mailto:)/i.test(ann.linkUrl)
                                ? ann.linkUrl
                                : `https://${ann.linkUrl}`
                            }
                            target="_blank"
                            rel="noreferrer"
                            title="Tester le lien"
                            className="rounded px-1.5 py-0.5 text-[10px] bg-sky-500/20 text-sky-300 hover:bg-sky-500/30 flex items-center gap-1"
                          >
                            <ExternalLink className="h-2.5 w-2.5" />
                            Tester
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateAnnotation(ann.id, { linkUrl: undefined });
                              setLinkEditAnnId(null);
                            }}
                            className="rounded px-1.5 py-0.5 text-[10px] text-rose-300 hover:bg-rose-500/20"
                          >
                            Retirer
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Visual Hyperlink Badge if element has a linkUrl */}
              {ann.linkUrl && ann.linkUrl.trim() && (
                <div
                  title={`Lien cliquable dans le PDF : ${ann.linkUrl}`}
                  className="pointer-events-none absolute -bottom-5 right-0 flex items-center gap-1 rounded-full bg-sky-950/90 border border-sky-400/50 px-2 py-0.5 text-[9.5px] font-medium text-sky-200 shadow z-30 max-w-[180px] truncate"
                >
                  <Link2 className="h-2.5 w-2.5 text-sky-400 shrink-0" />
                  <span className="truncate">{ann.linkUrl}</span>
                </div>
              )}

              {/* CONTENT BY ANNOTATION TYPE */}
              {(ann.type === 'signature' ||
                ann.type === 'initials' ||
                ann.type === 'stamp' ||
                ann.type === 'image') &&
                ann.imageDataUrl && (
                  <img
                    src={ann.imageDataUrl}
                    alt={ann.type}
                    draggable={false}
                    style={{
                      borderRadius: ann.borderRadius ? `${ann.borderRadius * zoom}px` : undefined,
                      filter: ann.blurRadius ? `blur(${ann.blurRadius * zoom * 0.5}px)` : undefined,
                      boxShadow:
                        ann.shadowIntensity && ann.shadowIntensity > 0.02
                          ? `0 ${Math.round(14 * zoom)}px ${Math.round(32 * zoom)}px rgba(0, 0, 0, ${Math.min(
                              0.65,
                              ann.shadowIntensity
                            )})`
                          : undefined,
                    }}
                    className={`w-full h-full ${
                      ann.type === 'image' && ann.borderRadius ? 'object-cover' : 'object-contain'
                    } pointer-events-none select-none`}
                  />
                )}

              {(ann.type === 'text' || ann.type === 'date') && (
                <textarea
                  ref={(el) => {
                    if (
                      el &&
                      isSelected &&
                      ann.type === 'text' &&
                      el.dataset.autofocused !== '1'
                    ) {
                      el.dataset.autofocused = '1';
                      requestAnimationFrame(() => {
                        el.focus();
                        el.select();
                      });
                    }
                  }}
                  value={ann.text || ''}
                  onFocus={() => onCommitUndoSnapshot?.()}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    if (ann.isNativeTextEdit) {
                      const pagePtsW = canvasCssSize.width / Math.max(0.2, zoom);
                      const fPts = ann.fontSize || 11;
                      const longestLineLen = Math.max(
                        ...nextVal.split('\n').map((l) => l.length),
                        0
                      );
                      const estWidthNorm =
                        (longestLineLen * fPts * 0.56 + 8) / Math.max(100, pagePtsW);
                      const nextW = Math.min(
                        1 - ann.x - 0.01,
                        Math.max(ann.width, estWidthNorm)
                      );
                      onUpdateAnnotation(ann.id, { text: nextVal, width: nextW });
                    } else {
                      onUpdateAnnotation(ann.id, { text: nextVal });
                    }
                  }}
                  onPointerDown={(e) => {
                    if (isSelected) e.stopPropagation();
                  }}
                  style={{
                    fontSize: `${(ann.fontSize || 15) * zoom}px`,
                    fontFamily:
                      ann.fontFamily === 'Courier'
                        ? "'JetBrains Mono', Courier, monospace"
                        : ann.fontFamily === 'Times'
                        ? "Georgia, 'Times New Roman', serif"
                        : ann.fontFamily === 'Playfair'
                        ? "'Playfair Display', Georgia, serif"
                        : ann.fontFamily === 'Signature'
                        ? "'Great Vibes', 'Dancing Script', cursive"
                        : "'Inter', Helvetica, Arial, sans-serif",
                    color: ann.color || '#0f172a',
                    backgroundColor: ann.backgroundColor || 'transparent',
                    fontWeight: ann.fontWeight || '500',
                    fontStyle: ann.fontStyle || 'normal',
                    textDecoration: ann.textUnderline ? 'underline' : 'none',
                    textAlign: ann.textAlign || 'left',
                    lineHeight: ann.lineHeight || 1.24,
                    letterSpacing: ann.letterSpacing ? `${ann.letterSpacing * zoom}px` : undefined,
                    borderRadius: ann.borderRadius ? `${ann.borderRadius * zoom}px` : undefined,
                    boxShadow:
                      ann.shadowIntensity && ann.shadowIntensity > 0.02
                        ? `0 ${Math.round(12 * zoom)}px ${Math.round(28 * zoom)}px rgba(0, 0, 0, ${Math.min(
                            0.6,
                            ann.shadowIntensity
                          )})`
                        : undefined,
                    padding: ann.isNativeTextEdit
                      ? `${1 * zoom}px ${1.5 * zoom}px`
                      : ann.padding !== undefined
                      ? `${ann.padding * zoom}px`
                      : undefined,
                  }}
                  className={`w-full h-full resize-none border-0 bg-transparent ${
                    ann.isNativeTextEdit ? '' : 'p-1'
                  } focus:outline-none overflow-hidden`}
                />
              )}

              {(ann.type === 'whiteout' || ann.type === 'redact') && (
                <div
                  style={{
                    backgroundColor:
                      ann.backgroundColor ||
                      (ann.type === 'redact' ? '#09090b' : '#ffffff'),
                  }}
                  className="w-full h-full flex items-center px-1.5 shadow-sm border border-slate-300/30"
                >
                  <input
                    type="text"
                    value={ann.text || ''}
                    placeholder={
                      isSelected
                        ? ann.type === 'redact'
                          ? 'Mention optionnelle (ex: CONFIDENTIEL)...'
                          : 'Texte de remplacement optionnel...'
                        : ''
                    }
                    onChange={(e) => onUpdateAnnotation(ann.id, { text: e.target.value })}
                    onPointerDown={(e) => {
                      if (isSelected) e.stopPropagation();
                    }}
                    style={{
                      fontSize: `${(ann.fontSize || 13) * zoom}px`,
                      color:
                        ann.color || (ann.type === 'redact' ? '#f8fafc' : '#0f172a'),
                    }}
                    className="w-full bg-transparent border-0 focus:outline-none placeholder-slate-400"
                  />
                </div>
              )}

              {/* MAGIC ERASER ("GOMME CAMÉLÉON" — TEXTURE INPAINTING PATCH + OPTIONAL OVERWRITE TEXT) */}
              {ann.type === 'magic-eraser' && (
                <div className="relative w-full h-full overflow-hidden rounded-[1px]">
                  {ann.imageDataUrl ? (
                    <img
                      src={ann.imageDataUrl}
                      alt="magic-eraser-patch"
                      draggable={false}
                      className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                    />
                  ) : (
                    <div
                      style={{ backgroundColor: ann.backgroundColor || '#ffffff' }}
                      className="absolute inset-0"
                    />
                  )}
                  {(isSelected || (ann.text && ann.text.trim())) && (
                    <input
                      type="text"
                      value={ann.text || ''}
                      placeholder={
                        isSelected ? 'Écrire par-dessus (optionnel)…' : ''
                      }
                      onChange={(e) =>
                        onUpdateAnnotation(ann.id, { text: e.target.value })
                      }
                      onPointerDown={(e) => {
                        if (isSelected) e.stopPropagation();
                      }}
                      style={{
                        fontSize: `${(ann.fontSize || 12) * zoom}px`,
                        color: ann.color || '#0f172a',
                      }}
                      className="relative z-10 w-full h-full px-1.5 bg-transparent border-0 focus:outline-none placeholder-emerald-700/60"
                    />
                  )}
                </div>
              )}

              {/* VISUAL PARAGRAPH TRANSLATION OVERLAY (IN-PLACE SEAMLESS OR BILINGUAL CARD) */}
              {ann.type === 'translation' && (
                <div
                  style={{
                    backgroundColor:
                      ann.translationDisplayMode === 'bilingual-card'
                        ? 'rgba(12, 15, 24, 0.94)'
                        : ann.backgroundColor || '#ffffff',
                  }}
                  className={`relative w-full h-full flex flex-col overflow-hidden ${
                    ann.translationDisplayMode === 'bilingual-card'
                      ? 'rounded-lg border border-sky-400/60 p-1.5 shadow-xl'
                      : ann.isTemporary
                      ? 'ring-1 ring-dashed ring-sky-400/75 rounded-[2px]'
                      : 'rounded-[1px]'
                  }`}
                >
                  {/* Top discreet badge on hover (hidden when selected to avoid overlapping toolbar) or in bilingual mode */}
                  {(!isSelected || ann.translationDisplayMode === 'bilingual-card') && (
                    <div
                      className={`pointer-events-none flex items-center justify-between px-1 text-[8.5px] font-semibold uppercase tracking-wider ${
                        ann.translationDisplayMode === 'bilingual-card'
                          ? 'text-sky-300 border-b border-white/10 pb-0.5 mb-0.5'
                          : 'absolute -top-4 right-0 rounded bg-sky-950/90 border border-sky-400/50 text-sky-200 opacity-0 group-hover:opacity-100 transition'
                      }`}
                    >
                      <span>
                        {ann.sourceLang ? `${ann.sourceLang} → ` : ''}
                        {(ann.targetLang || 'fr').toUpperCase()}
                        {ann.isTemporary ? ' • Temp' : ''}
                      </span>
                    </div>
                  )}

                  {ann.translationDisplayMode === 'bilingual-card' &&
                    ann.sourceText && (
                      <div className="text-[9.5px] text-slate-400 italic line-clamp-2 border-b border-white/10 pb-0.5 mb-0.5 leading-snug">
                        {ann.sourceText}
                      </div>
                    )}

                  <textarea
                    value={ann.text || ''}
                    onChange={(e) =>
                      onUpdateAnnotation(ann.id, { text: e.target.value })
                    }
                    onPointerDown={(e) => {
                      if (isSelected) e.stopPropagation();
                    }}
                    title={
                      ann.sourceText
                        ? `Texte original : « ${ann.sourceText} »`
                        : undefined
                    }
                    style={{
                      fontSize: `${(ann.fontSize || 10.5) * zoom}px`,
                      color:
                        ann.translationDisplayMode === 'bilingual-card'
                          ? '#f8fafc'
                          : ann.color || '#0f172a',
                      lineHeight: 1.24,
                    }}
                    className="w-full flex-1 resize-none border-0 bg-transparent p-0.5 focus:outline-none overflow-y-auto font-medium"
                  />
                </div>
              )}

              {ann.type === 'checkmark' && (
                <svg viewBox="0 0 100 100" className="w-full h-full pointer-events-none">
                  <path
                    d="M18 54 L42 78 L84 22"
                    fill="none"
                    stroke={ann.color || '#15803d'}
                    strokeWidth="13"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}

              {ann.type === 'cross' && (
                <svg viewBox="0 0 100 100" className="w-full h-full pointer-events-none">
                  <path
                    d="M22 22 L78 78 M78 22 L22 78"
                    fill="none"
                    stroke={ann.color || '#dc2626'}
                    strokeWidth="13"
                    strokeLinecap="round"
                  />
                </svg>
              )}

              {ann.type === 'highlight' && (
                <div className="relative w-full h-full pointer-events-none">
                  <div
                    style={{
                      backgroundColor: ann.color || '#facc15',
                      opacity: ann.opacity ?? 0.38,
                    }}
                    className={`w-full h-full rounded-[2px] ${
                      ann.isTemporary
                        ? 'ring-1 ring-dashed ring-sky-400'
                        : ''
                    }`}
                  />
                  {ann.isTemporary && !isSelected && (
                    <span className="absolute -top-4 left-0 rounded bg-sky-950/90 border border-sky-400/50 px-1.5 py-0.2 text-[9px] font-semibold text-sky-200 shadow opacity-0 group-hover:opacity-100 transition">
                      Temp
                    </span>
                  )}
                </div>
              )}

              {ann.type === 'strikethrough' && (
                <div className="relative flex h-full w-full items-center pointer-events-none">
                  <div
                    style={{
                      backgroundColor: ann.color || '#ef4444',
                      height: `${Math.max(2, heightPx * 0.13)}px`,
                    }}
                    className="w-full rounded-full"
                  />
                </div>
              )}

              {ann.type === 'underline' && (
                <div className="relative flex h-full w-full items-end pointer-events-none pb-[1px]">
                  <div
                    style={{
                      backgroundColor: ann.color || '#2563eb',
                      height: `${Math.max(2, heightPx * 0.12)}px`,
                    }}
                    className="w-full rounded-full"
                  />
                </div>
              )}

              {ann.type === 'ellipse' && (
                <div
                  style={{
                    borderColor: ann.borderColor || ann.color || '#ef4444',
                    borderWidth: `${(ann.borderWidth || 2.5) * zoom}px`,
                    backgroundColor: ann.backgroundColor || 'transparent',
                  }}
                  className="h-full w-full rounded-full border-solid pointer-events-none"
                />
              )}

              {ann.type === 'arrow' && (() => {
                const sp = ann.startPoint || { x: ann.x + 0.01, y: ann.y + ann.height * 0.85 };
                const ep = ann.endPoint || { x: ann.x + ann.width - 0.01, y: ann.y + ann.height * 0.15 };
                const sx = ((sp.x - ann.x) / Math.max(0.001, ann.width)) * widthPx;
                const sy = ((sp.y - ann.y) / Math.max(0.001, ann.height)) * heightPx;
                const ex = ((ep.x - ann.x) / Math.max(0.001, ann.width)) * widthPx;
                const ey = ((ep.y - ann.y) / Math.max(0.001, ann.height)) * heightPx;
                const angle = Math.atan2(ey - sy, ex - sx);
                const bw = Math.max(2, (ann.borderWidth || 2.8) * zoom);
                const headLen = Math.max(10 * zoom, bw * 4.2);
                const p1x = ex - headLen * Math.cos(angle - Math.PI / 6.5);
                const p1y = ey - headLen * Math.sin(angle - Math.PI / 6.5);
                const p2x = ex - headLen * Math.cos(angle + Math.PI / 6.5);
                const p2y = ey - headLen * Math.sin(angle + Math.PI / 6.5);
                const col = ann.color || '#ef4444';
                return (
                  <svg
                    viewBox={`0 0 ${Math.max(1, widthPx)} ${Math.max(1, heightPx)}`}
                    className="h-full w-full pointer-events-none overflow-visible"
                  >
                    <line
                      x1={sx}
                      y1={sy}
                      x2={ex - Math.cos(angle) * (headLen * 0.5)}
                      y2={ey - Math.sin(angle) * (headLen * 0.5)}
                      stroke={col}
                      strokeWidth={bw}
                      strokeLinecap="round"
                    />
                    <polygon points={`${ex},${ey} ${p1x},${p1y} ${p2x},${p2y}`} fill={col} />
                  </svg>
                );
              })()}

              {ann.type === 'callout' && (
                <div className="relative h-full w-full flex flex-col">
                  <div
                    style={{
                      backgroundColor: ann.backgroundColor || '#fffbeb',
                      borderColor: ann.borderColor || '#f59e0b',
                      borderWidth: `${Math.max(1.5, (ann.borderWidth || 1.8) * zoom)}px`,
                      borderRadius: `${(ann.borderRadius || 8) * zoom}px`,
                    }}
                    className="h-[80%] w-full border-solid p-1.5 shadow-md"
                  >
                    <textarea
                      value={ann.text || ''}
                      onFocus={() => onCommitUndoSnapshot?.()}
                      onChange={(e) => onUpdateAnnotation(ann.id, { text: e.target.value })}
                      onPointerDown={(e) => {
                        if (isSelected) e.stopPropagation();
                      }}
                      style={{
                        fontSize: `${(ann.fontSize || 12) * zoom}px`,
                        color: ann.color || '#78350f',
                      }}
                      className="h-full w-full resize-none border-0 bg-transparent font-semibold focus:outline-none"
                    />
                  </div>
                  <svg className="pointer-events-none h-[20%] w-full overflow-visible">
                    <line
                      x1={widthPx * 0.22}
                      y1={0}
                      x2={widthPx * 0.1}
                      y2={heightPx * 0.2}
                      stroke={ann.borderColor || '#f59e0b'}
                      strokeWidth={Math.max(1.5, 2 * zoom)}
                    />
                    <circle
                      cx={widthPx * 0.1}
                      cy={heightPx * 0.2}
                      r={3 * zoom}
                      fill={ann.borderColor || '#f59e0b'}
                    />
                  </svg>
                </div>
              )}

              {ann.type === 'measure' && (() => {
                const sp = ann.startPoint || { x: ann.x + 0.02, y: ann.y + ann.height * 0.5 };
                const ep = ann.endPoint || { x: ann.x + ann.width - 0.02, y: ann.y + ann.height * 0.5 };
                const sx = ((sp.x - ann.x) / Math.max(0.001, ann.width)) * widthPx;
                const sy = ((sp.y - ann.y) / Math.max(0.001, ann.height)) * heightPx;
                const ex = ((ep.x - ann.x) / Math.max(0.001, ann.width)) * widthPx;
                const ey = ((ep.y - ann.y) / Math.max(0.001, ann.height)) * heightPx;
                const angle = Math.atan2(ey - sy, ex - sx);
                const perpX = -Math.sin(angle) * (6.5 * zoom);
                const perpY = Math.cos(angle) * (6.5 * zoom);
                const col = ann.color || '#0284c7';
                const label =
                  ann.measureCustomLabel?.trim() ||
                  computePhysicalMeasurementLabel(
                    sp,
                    ep,
                    page.width,
                    page.height,
                    ann.measureUnit || 'cm',
                    ann.measureScaleRatio || 1
                  ).formatted;

                return (
                  <div className="relative h-full w-full pointer-events-none">
                    <svg
                      viewBox={`0 0 ${Math.max(1, widthPx)} ${Math.max(1, heightPx)}`}
                      className="h-full w-full overflow-visible"
                    >
                      <line x1={sx} y1={sy} x2={ex} y2={ey} stroke={col} strokeWidth={1.8 * zoom} />
                      <line
                        x1={sx - perpX}
                        y1={sy - perpY}
                        x2={sx + perpX}
                        y2={sy + perpY}
                        stroke={col}
                        strokeWidth={1.8 * zoom}
                      />
                      <line
                        x1={ex - perpX}
                        y1={ey - perpY}
                        x2={ex + perpX}
                        y2={ey + perpY}
                        stroke={col}
                        strokeWidth={1.8 * zoom}
                      />
                    </svg>
                    <div
                      style={{
                        left: `${(sx + ex) / 2}px`,
                        top: `${(sy + ey) / 2}px`,
                        borderColor: col,
                      }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 rounded-md border bg-[#0b0e16]/95 px-2 py-0.5 font-mono text-[10.5px] font-bold text-sky-200 shadow-lg whitespace-nowrap"
                    >
                      {label}
                    </div>
                  </div>
                );
              })()}

              {ann.type === 'sticky-note' && (
                <div className="relative h-full w-full flex items-center justify-center">
                  <div
                    style={{
                      backgroundColor: ann.noteResolved ? '#10b981' : ann.color || '#f59e0b',
                    }}
                    title={ann.text ? `${ann.noteAuthor || 'Note'}: ${ann.text}` : 'Cliquer pour ouvrir la note'}
                    className="flex h-full w-full items-center justify-center rounded-xl border-2 border-white text-[#0b0c10] shadow-lg transition-transform group-hover:scale-105"
                  >
                    {ann.noteResolved ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <MessageSquare className="h-4 w-4" />
                    )}
                    {ann.noteReplies && ann.noteReplies.length > 0 && (
                      <span className="absolute -bottom-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#0b0c10] text-[9px] font-bold text-white border border-white/30">
                        {ann.noteReplies.length + 1}
                      </span>
                    )}
                  </div>

                  {/* Expandable Collaborative Thread Popover when Selected */}
                  {isSelected && (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      className={`k-glass-modal absolute ${
                        ann.y > 0.62 ? 'bottom-full mb-2' : 'top-full mt-2'
                      } ${
                        ann.x > 0.55 ? 'right-0' : 'left-0'
                      } z-50 w-72 rounded-2xl border border-white/15 bg-[#0d1018]/95 p-3 text-xs text-white shadow-2xl cursor-default`}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2 mb-2">
                        <input
                          type="text"
                          value={ann.noteAuthor || ''}
                          onChange={(e) => onUpdateAnnotation(ann.id, { noteAuthor: e.target.value })}
                          placeholder="Auteur"
                          className="w-28 rounded bg-white/8 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300 border border-white/10 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateAnnotation(ann.id, { noteResolved: !ann.noteResolved })
                          }
                          className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10.5px] font-semibold border transition ${
                            ann.noteResolved
                              ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                              : 'border-white/15 bg-white/5 text-white/75 hover:bg-white/12'
                          }`}
                        >
                          <Check className="h-3 w-3" />
                          {ann.noteResolved ? 'Résolu' : 'Marquer résolu'}
                        </button>
                      </div>

                      <textarea
                        rows={3}
                        value={ann.text || ''}
                        onChange={(e) => onUpdateAnnotation(ann.id, { text: e.target.value })}
                        placeholder="Écrire un commentaire de relecture…"
                        className="w-full resize-none rounded-lg border border-white/10 bg-black/40 p-2 text-[11.5px] text-white focus:border-[var(--k-accent)] focus:outline-none"
                      />

                      {ann.noteReplies && ann.noteReplies.length > 0 && (
                        <div className="mt-2 max-h-32 space-y-1.5 overflow-y-auto border-t border-white/10 pt-2">
                          {ann.noteReplies.map((rep) => (
                            <div
                              key={rep.id}
                              className="rounded-lg bg-white/[0.04] px-2 py-1.5 text-[11px]"
                            >
                              <div className="flex items-center justify-between text-[9.5px] text-white/55">
                                <span className="font-semibold text-sky-300">{rep.author}</span>
                                <span>
                                  {new Date(rep.createdAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p className="mt-0.5 text-white/90 whitespace-pre-wrap">{rep.text}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="mt-2 flex items-center gap-1.5 border-t border-white/10 pt-2">
                        <input
                          type="text"
                          value={noteReplyDraft}
                          onChange={(e) => setNoteReplyDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && noteReplyDraft.trim()) {
                              e.preventDefault();
                              const nextReplies = [
                                ...(ann.noteReplies || []),
                                {
                                  id: `rep_${Date.now()}`,
                                  author: authorName || ann.noteAuthor || 'Vous',
                                  text: noteReplyDraft.trim(),
                                  createdAt: Date.now(),
                                },
                              ];
                              onUpdateAnnotation(ann.id, { noteReplies: nextReplies });
                              setNoteReplyDraft('');
                            }
                          }}
                          placeholder="Répondre au fil…"
                          className="flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-[11px] text-white focus:border-[var(--k-accent)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!noteReplyDraft.trim()) return;
                            const nextReplies = [
                              ...(ann.noteReplies || []),
                              {
                                id: `rep_${Date.now()}`,
                                author: authorName || ann.noteAuthor || 'Vous',
                                text: noteReplyDraft.trim(),
                                createdAt: Date.now(),
                              },
                            ];
                            onUpdateAnnotation(ann.id, { noteReplies: nextReplies });
                            setNoteReplyDraft('');
                          }}
                          className="rounded-lg bg-[var(--k-accent)] p-1.5 text-[#0b0c10] hover:opacity-90 transition"
                          title="Envoyer la réponse"
                        >
                          <Send className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {ann.type === 'rectangle' && (
                <div
                  style={{
                    borderColor: ann.color || '#2563eb',
                    borderWidth: `${(ann.borderWidth || 2.5) * zoom}px`,
                    borderRadius: ann.borderRadius ? `${ann.borderRadius * zoom}px` : undefined,
                    backgroundColor: ann.backgroundColor || 'transparent',
                    boxShadow:
                      ann.shadowIntensity && ann.shadowIntensity > 0.02
                        ? `0 ${Math.round(12 * zoom)}px ${Math.round(28 * zoom)}px rgba(0, 0, 0, ${Math.min(
                            0.6,
                            ann.shadowIntensity
                          )})`
                        : undefined,
                  }}
                  className="w-full h-full border-solid pointer-events-none"
                />
              )}

              {/* FROSTED GLASS / BLUR CARD FOR KEYNOTE & PDF DECORATION */}
              {ann.type === 'blur-card' && (
                <div
                  style={{
                    backdropFilter: `blur(${(ann.blurRadius ?? 14) * zoom}px) saturate(1.25)`,
                    WebkitBackdropFilter: `blur(${(ann.blurRadius ?? 14) * zoom}px) saturate(1.25)`,
                    backgroundColor: ann.backgroundColor || 'rgba(255, 255, 255, 0.36)',
                    borderRadius: `${(ann.borderRadius ?? 14) * zoom}px`,
                    border: `1px solid ${ann.borderColor || 'rgba(255, 255, 255, 0.62)'}`,
                    boxShadow:
                      (ann.shadowIntensity ?? 0.35) > 0.02
                        ? `0 ${Math.round(14 * zoom)}px ${Math.round(34 * zoom)}px rgba(15, 23, 42, ${Math.min(
                            0.55,
                            ann.shadowIntensity ?? 0.35
                          )})`
                        : undefined,
                    backgroundImage:
                      ann.textureType === 'dots'
                        ? 'radial-gradient(rgba(148, 163, 184, 0.32) 1px, transparent 1px)'
                        : ann.textureType === 'linen'
                        ? 'repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, transparent 1px, transparent 4px), repeating-linear-gradient(90deg, rgba(15,23,42,0.04) 0px, rgba(15,23,42,0.04) 1px, transparent 1px, transparent 4px)'
                        : ann.textureType === 'grain'
                        ? 'radial-gradient(rgba(255,255,255,0.14) 0.75px, transparent 0.75px)'
                        : undefined,
                    backgroundSize:
                      ann.textureType === 'dots'
                        ? `${12 * zoom}px ${12 * zoom}px`
                        : ann.textureType === 'grain'
                        ? `${4 * zoom}px ${4 * zoom}px`
                        : undefined,
                  }}
                  className="relative w-full h-full overflow-hidden flex items-center"
                >
                  <textarea
                    value={ann.text || ''}
                    placeholder={isSelected ? 'Titre ou légende sur verre dépoli (optionnel)…' : ''}
                    onFocus={() => onCommitUndoSnapshot?.()}
                    onChange={(e) => onUpdateAnnotation(ann.id, { text: e.target.value })}
                    onPointerDown={(e) => {
                      if (isSelected) e.stopPropagation();
                    }}
                    style={{
                      fontSize: `${(ann.fontSize || 15) * zoom}px`,
                      fontFamily:
                        ann.fontFamily === 'Courier'
                          ? "'JetBrains Mono', Courier, monospace"
                          : ann.fontFamily === 'Times'
                          ? "Georgia, 'Times New Roman', serif"
                          : ann.fontFamily === 'Playfair'
                          ? "'Playfair Display', Georgia, serif"
                          : ann.fontFamily === 'Signature'
                          ? "'Great Vibes', 'Dancing Script', cursive"
                          : "'Inter', Helvetica, Arial, sans-serif",
                      color: ann.color || '#0f172a',
                      fontWeight: ann.fontWeight || '600',
                      fontStyle: ann.fontStyle || 'normal',
                      textDecoration: ann.textUnderline ? 'underline' : 'none',
                      textAlign: ann.textAlign || 'left',
                      lineHeight: ann.lineHeight || 1.28,
                      letterSpacing: ann.letterSpacing ? `${ann.letterSpacing * zoom}px` : undefined,
                      padding: `${(ann.padding ?? 10) * zoom}px`,
                    }}
                    className="w-full h-full resize-none border-0 bg-transparent focus:outline-none overflow-hidden placeholder-slate-500/60"
                  />
                </div>
              )}

              {/* INTERACTIVE ACROFORM FIELD & MULTI-SIGNER WIDGET */}
              {ann.type === 'form-field' && (
                <div
                  style={{
                    borderColor: ann.signerColor || '#2563eb',
                    backgroundColor: 'rgba(239, 246, 255, 0.88)',
                  }}
                  className="relative w-full h-full rounded-[4px] border-[1.5px] border-dashed flex items-center px-1.5 shadow-sm"
                >
                  {/* Optional Multi-Signer / Field Badge above top-left */}
                  {(ann.signerRoleLabel || isSelected) && (
                    <div
                      style={{ backgroundColor: ann.signerColor || '#2563eb' }}
                      className="pointer-events-none absolute -top-4 left-0 flex items-center gap-1 rounded-t px-1.5 py-0.2 text-[8.5px] font-bold uppercase tracking-wider text-white shadow"
                    >
                      <span>
                        {ann.signerRoleLabel || ann.formFieldName || 'AcroForm'}
                        {ann.formFieldRequired ? ' *' : ''}
                      </span>
                    </div>
                  )}

                  {ann.formFieldType === 'checkbox' ? (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateAnnotation(ann.id, {
                          text: ann.text === 'checked' ? '' : 'checked',
                        });
                      }}
                      className="w-full h-full flex items-center justify-center text-blue-700 font-bold"
                      title="Cliquer pour cocher/décocher par défaut"
                    >
                      {ann.text === 'checked' ? <KaonaDrawnCheck className="h-[72%] w-[72%]" animate={false} /> : null}
                    </button>
                  ) : ann.formFieldType === 'dropdown' ? (
                    <select
                      value={ann.text || (ann.formFieldOptions?.[0] ?? '')}
                      onPointerDown={(e) => e.stopPropagation()}
                      onChange={(e) => onUpdateAnnotation(ann.id, { text: e.target.value })}
                      style={{ fontSize: `${(ann.fontSize || 11) * zoom}px` }}
                      className="w-full bg-transparent text-slate-900 font-medium focus:outline-none cursor-pointer"
                    >
                      {(ann.formFieldOptions && ann.formFieldOptions.length > 0
                        ? ann.formFieldOptions
                        : ['Option 1', 'Option 2']
                      ).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : ann.formFieldType === 'signature' ? (
                    <div className="w-full h-full flex flex-col justify-end pb-1 px-1 pointer-events-none">
                      <div className="flex items-center gap-1 text-slate-500 border-b border-slate-400/70 pb-0.5">
                        <span className="font-bold text-[11px]" style={{ color: ann.signerColor || '#2563eb' }}>
                          ✍️ X
                        </span>
                        <span className="text-[9.5px] italic truncate">
                          {ann.formFieldPlaceholder || 'Signer ici'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={ann.text || ''}
                      placeholder={
                        ann.formFieldPlaceholder ||
                        (ann.formFieldType === 'date' ? 'JJ/MM/AAAA' : 'Champ remplissable…')
                      }
                      onPointerDown={(e) => {
                        if (isSelected) e.stopPropagation();
                      }}
                      onChange={(e) => onUpdateAnnotation(ann.id, { text: e.target.value })}
                      style={{
                        fontSize: `${(ann.fontSize || 11.5) * zoom}px`,
                        color: ann.color || '#0f172a',
                      }}
                      className="w-full bg-transparent border-0 focus:outline-none placeholder-blue-700/55 font-medium"
                    />
                  )}
                </div>
              )}

              {ann.type === 'freehand' && ann.points && (
                <svg
                  viewBox={`0 0 ${widthPx} ${heightPx}`}
                  className="w-full h-full pointer-events-none overflow-visible"
                >
                  <polyline
                    fill="none"
                    stroke={ann.color || '#1d4ed8'}
                    strokeWidth={(ann.borderWidth || 3) * zoom}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={ann.points
                      .map((pt) => {
                        const px = ((pt.x - ann.x) / Math.max(0.001, ann.width)) * widthPx;
                        const py = ((pt.y - ann.y) / Math.max(0.001, ann.height)) * heightPx;
                        return `${px},${py}`;
                      })
                      .join(' ')}
                  />
                </svg>
              )}

              {/* 4 Corner Resize Handles when Selected */}
              {isSelected && (
                <>
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onCommitUndoSnapshot?.();
                      setInteraction({
                        mode: 'resize-nw',
                        annId: ann.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: ann.x,
                        origY: ann.y,
                        origW: ann.width,
                        origH: ann.height,
                      });
                    }}
                    className="absolute -top-1.5 -left-1.5 h-3.5 w-3.5 rounded-full bg-white border-2 border-[#0b0c10] cursor-nwse-resize shadow"
                  />
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onCommitUndoSnapshot?.();
                      setInteraction({
                        mode: 'resize-ne',
                        annId: ann.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: ann.x,
                        origY: ann.y,
                        origW: ann.width,
                        origH: ann.height,
                      });
                    }}
                    className="absolute -top-1.5 -right-1.5 h-3.5 w-3.5 rounded-full bg-white border-2 border-[#0b0c10] cursor-nesw-resize shadow"
                  />
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onCommitUndoSnapshot?.();
                      setInteraction({
                        mode: 'resize-sw',
                        annId: ann.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: ann.x,
                        origY: ann.y,
                        origW: ann.width,
                        origH: ann.height,
                      });
                    }}
                    className="absolute -bottom-1.5 -left-1.5 h-3.5 w-3.5 rounded-full bg-white border-2 border-[#0b0c10] cursor-nesw-resize shadow"
                  />
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onCommitUndoSnapshot?.();
                      setInteraction({
                        mode: 'resize-se',
                        annId: ann.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: ann.x,
                        origY: ann.y,
                        origW: ann.width,
                        origH: ann.height,
                      });
                    }}
                    className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 rounded-full bg-[var(--k-accent)] border-2 border-[#0b0c10] cursor-nwse-resize shadow"
                  />
                </>
              )}
            </div>
          );
        })}
        {/* Interactive Visual Crop Frame when activeTool === 'crop' */}
        {activeTool === 'crop' && (
          <div className="absolute inset-0 z-40">
            {/* Darkened outer mask around cropDraft */}
            <div
              style={{
                left: `${cropDraft.x * 100}%`,
                top: `${cropDraft.y * 100}%`,
                width: `${cropDraft.width * 100}%`,
                height: `${cropDraft.height * 100}%`,
                boxShadow: '0 0 0 9999px rgba(8, 9, 14, 0.66)',
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                setCropInteraction({
                  mode: 'move',
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  orig: cropDraft,
                });
              }}
              className="absolute border-2 border-dashed border-[var(--k-accent)] cursor-move"
            >
              {/* Rule-of-thirds guide lines */}
              <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                <div className="border-r border-b border-white/25" />
                <div className="border-r border-b border-white/25" />
                <div className="border-b border-white/25" />
                <div className="border-r border-b border-white/25" />
                <div className="border-r border-b border-white/25" />
                <div className="border-b border-white/25" />
                <div className="border-r border-white/25" />
                <div className="border-r border-white/25" />
                <div />
              </div>

              {/* 4 Corner Handles */}
              {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                <div
                  key={corner}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setCropInteraction({
                      mode: corner,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      orig: cropDraft,
                    });
                  }}
                  className={`absolute h-4 w-4 rounded-full bg-[var(--k-accent)] border-2 border-[#0b0c10] shadow-lg ${
                    corner === 'nw'
                      ? '-top-2 -left-2 cursor-nwse-resize'
                      : corner === 'ne'
                      ? '-top-2 -right-2 cursor-nesw-resize'
                      : corner === 'sw'
                      ? '-bottom-2 -left-2 cursor-nesw-resize'
                      : '-bottom-2 -right-2 cursor-nwse-resize'
                  }`}
                />
              ))}

              {/* Floating Crop Action Bar */}
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="k-glass-modal absolute -top-12 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs whitespace-nowrap shadow-2xl"
              >
                <span className="text-[11px] font-semibold text-[var(--k-accent)] flex items-center gap-1 mr-1">
                  <Crop className="h-3.5 w-3.5" />
                  {Math.round(cropDraft.width * 100)}% × {Math.round(cropDraft.height * 100)}%
                </span>

                <button
                  type="button"
                  onClick={() => onApplyCropBox?.(cropDraft, false)}
                  className="k-btn k-btn--primary py-1 px-2.5 text-[11px]"
                >
                  <Check className="h-3 w-3" />
                  Recadrer cette page
                </button>

                <button
                  type="button"
                  onClick={() => onApplyCropBox?.(cropDraft, true)}
                  className="k-btn k-btn--soft py-1 px-2.5 text-[11px]"
                >
                  <Layers className="h-3 w-3" />
                  Toutes les pages
                </button>

                {onAutoCropPage && (
                  <button
                    type="button"
                    onClick={onAutoCropPage}
                    className="k-btn py-1 px-2 text-[11px]"
                    title="Détecter et rogner automatiquement les marges blanches"
                  >
                    <Sparkles className="h-3 w-3 text-[var(--k-accent)]" />
                    Auto-Marges
                  </button>
                )}

                {page.cropBox && (
                  <button
                    type="button"
                    onClick={() => onApplyCropBox?.(undefined, false)}
                    className="k-btn py-1 px-2 text-[11px] text-rose-300"
                    title="Réinitialiser le recadrage"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Réinitialiser
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ROUND HD MAGNIFIER LENS (LOUPE RONDE HAUTE DÉFINITION) */}
        {magnifierEnabled && hoverPt && (
          <div
            style={{
              left: `${hoverPt.x * canvasCssSize.width}px`,
              top: `${hoverPt.y * canvasCssSize.height}px`,
              transform: 'translate(-50%, -50%)',
            }}
            className="pointer-events-none absolute z-50 h-[200px] w-[200px] rounded-full border-3 border-[var(--k-accent)] shadow-[0_18px_50px_rgba(0,0,0,0.85),0_0_0_2px_rgba(12,13,18,0.9)] overflow-hidden bg-white"
          >
            <canvas
              ref={magnifierCanvasRef}
              width={200}
              height={200}
              className="block h-full w-full"
            />
            {/* Precision Crosshair */}
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="h-full w-px bg-[var(--k-accent)]/40" />
              <div className="absolute w-full h-px bg-[var(--k-accent)]/40" />
              <div className="h-2.5 w-2.5 rounded-full border border-[var(--k-accent)]" />
            </div>
            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/80 border border-white/15 px-2.5 py-0.5 text-[10px] font-mono font-bold text-[var(--k-accent)]">
              Loupe {magnifierZoom}× HD
            </div>
          </div>
        )}

        {/* LIVE COLOR EYEDROPPER & FONT INSPECTOR CURSOR BADGE */}
        {activeTool === 'eyedropper' && hoverPt && (
          <div
            style={{
              left: `${Math.min(canvasCssSize.width - 170, hoverPt.x * canvasCssSize.width + 16)}px`,
              top: `${Math.max(10, hoverPt.y * canvasCssSize.height - 46)}px`,
            }}
            className="pointer-events-none absolute z-50 flex items-center gap-2 rounded-xl bg-[#0b0c12]/95 border border-[var(--k-accent)]/60 px-2.5 py-1.5 text-xs text-white shadow-2xl"
          >
            <span
              style={{ backgroundColor: hoverHex }}
              className="h-5 w-5 rounded-md border border-white/30 shrink-0 shadow-inner"
            />
            <div className="leading-tight">
              <div className="font-mono font-bold text-[11px] text-[var(--k-accent)] flex items-center gap-1">
                <Pipette className="h-3 w-3" />
                {hoverHex}
              </div>
              <div className="text-[9.5px] text-white/65">{hoverRgb} • Cliquer pour inspecter police</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
