/**
 * Outputs other than the PDF export (Office, text, Markdown, tables, images, OCR, dossier) read
 * the source pages directly. A redaction is only an annotation drawn over them, so those outputs
 * used to carry the redacted text. As soon as the workspace holds a redaction, they must
 * read the compiled PDF instead, where redacted pages are flat images (see pdfEngine.ts).
 */
import type {
  DocumentMetadata,
  LoadedSourceDoc,
  PageAnnotation,
  PageDescriptor,
  WatermarkConfig,
} from '../types/pdf';
import { exportWorkspaceToPdfBytes, inspectPdfBytes } from './pdfEngine';
import { flattenAnnotations, workspaceHasRedactions } from './redactionGeometry';

export { flattenAnnotations, workspaceHasRedactions };

export interface WorkspaceView {
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  /** Annotations still to apply on top of the pages. Empty once compiled: they are in the PDF. */
  annotations: PageAnnotation[];
  /** True when the view is the compiled, redacted PDF. */
  compiled: boolean;
}

const NO_WATERMARK: WatermarkConfig = {
  enabled: false,
  text: '',
  opacity: 0,
  fontSize: 12,
  color: '#000000',
  angle: 0,
  position: 'center',
};

const EMPTY_METADATA = {
  title: '',
  author: '',
  subject: '',
  keywords: '',
  creator: 'Kaona Files',
  producer: 'Kaona Files',
} as DocumentMetadata;


let lastKey: [unknown, unknown, unknown] | null = null;
let lastView: Promise<WorkspaceView> | null = null;

/**
 * The workspace as the outputs must see it: unchanged when there is no redaction, otherwise the
 * compiled PDF (one page per workspace page, same page ids, no annotation left to apply).
 * Throws when compilation fails: callers must then produce nothing rather than the original.
 */
export function redactionSafeWorkspace(input: {
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  annotations: PageAnnotation[] | Record<string, PageAnnotation[]>;
  metadata?: DocumentMetadata;
}): Promise<WorkspaceView> {
  const annotations = flattenAnnotations(input.annotations);
  if (!workspaceHasRedactions(annotations, input.pages)) {
    return Promise.resolve({
      sourceDocs: input.sourceDocs,
      pages: input.pages,
      annotations,
      compiled: false,
    });
  }
  if (
    lastView &&
    lastKey &&
    lastKey[0] === input.sourceDocs &&
    lastKey[1] === input.pages &&
    lastKey[2] === input.annotations
  ) {
    return lastView;
  }
  const view = (async (): Promise<WorkspaceView> => {
    const bytes = await exportWorkspaceToPdfBytes({
      sourceDocs: input.sourceDocs,
      pages: input.pages,
      annotations,
      watermark: NO_WATERMARK,
      metadata: input.metadata ?? EMPTY_METADATA,
      exportSettings: {
        format: 'pdf',
        compressionPreset: 'lossless',
        imageQuality: 0.92,
        dpiScale: 2.4,
        flattenSignatures: false,
        pageNumbering: 'none',
      },
    });
    const { sourceDoc, pages } = await inspectPdfBytes(
      bytes,
      input.pages[0]?.sourceName ? `${input.pages[0].sourceName} (caviardé)` : 'document-caviarde.pdf'
    );
    if (pages.length !== input.pages.length) {
      throw new Error('Caviardage : le document compilé n’a pas le même nombre de pages.');
    }
    return {
      sourceDocs: [sourceDoc],
      // Same ids as the workspace pages, so callers keep their page selection.
      pages: pages.map((p, i) => ({ ...p, id: input.pages[i].id })),
      annotations: [],
      compiled: true,
    };
  })();
  lastKey = [input.sourceDocs, input.pages, input.annotations];
  lastView = view;
  view.catch(() => {
    if (lastView === view) {
      lastKey = null;
      lastView = null;
    }
  });
  return view;
}
