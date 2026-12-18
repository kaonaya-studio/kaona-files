import React from 'react';
import { EdgeGrip, readStoredWidth, storeWidth } from './EdgeGrip';
import { FileText, FileSignature, Minimize2, Info } from 'lucide-react';
import type { RecentDocumentEntry } from '../../types/pdf';
import type { AppLanguageCode } from '../../i18n/translations';
import { shellString } from '../../i18n/shellStrings';
import { formatBytes } from '../../utils/pdfEngine';

interface DocDetailsPanelProps {
  entry: RecentDocumentEntry | null;
  coverDataUrl?: string;
  language: AppLanguageCode;
  localeBcp47: string;
  onOpen: (entry: RecentDocumentEntry) => void;
  onSign: (entry: RecentDocumentEntry) => void;
  onCompress: () => void;
}

/** The last two folders of a path, as « Documents › Logement ». */
function shortFolder(filePath?: string): string {
  if (!filePath) return '';
  const parts = filePath.split(/[\\/]+/).filter(Boolean);
  parts.pop();
  return parts.slice(-2).join(' › ');
}

/** Right-hand island: the selected recent document, its actions and what is known about it. */
export const DocDetailsPanel: React.FC<DocDetailsPanelProps> = ({
  entry,
  coverDataUrl,
  language,
  localeBcp47,
  onOpen,
  onSign,
  onCompress,
}) => {
  const s = (k: Parameters<typeof shellString>[1]) => shellString(language, k);
  const [width, setWidth] = React.useState<number>(() => readStoredWidth('kaona:shell:inspW', 282, 240, 420));
  const changeWidth = (next: number) => {
    setWidth(next);
    storeWidth('kaona:shell:inspW', next);
  };

  if (!entry) {
    return (
      <aside
        className="k-island k-insp"
        aria-label={s('details')}
        style={{ '--k-insp-w': `${width}px` } as React.CSSProperties}
      >
        <EdgeGrip edge="start" width={width} min={240} max={420} initial={282} onChange={changeWidth} />
        <div className="k-insp__empty">
          <Info className="k-insp__empty-ic" aria-hidden="true" />
          <p>{s('noSelection')}</p>
        </div>
      </aside>
    );
  }

  const ext = (entry.ext || 'pdf').toLowerCase();
  const isPdf = ext === 'pdf';
  const folder = shortFolder(entry.filePath);
  const opened = new Date(entry.lastOpenedAt).toLocaleString(localeBcp47, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <aside
      className="k-island k-insp"
      aria-label={s('details')}
      style={{ '--k-insp-w': `${width}px` } as React.CSSProperties}
    >
      <EdgeGrip edge="start" width={width} min={240} max={420} initial={282} onChange={changeWidth} />
      <div className="k-insp__h">
        <b title={entry.name}>{entry.name}</b>
        {folder && <span>{folder}</span>}
      </div>

      <div className="k-insp__prev" aria-hidden="true">
        {coverDataUrl ? (
          <img src={coverDataUrl} alt="" className="k-insp__cover" />
        ) : (
          <div className="k-insp__page">
            <i style={{ width: '60%', height: 9, opacity: 0.55 }} />
            <i style={{ width: '90%' }} />
            <i style={{ width: '84%' }} />
            <i style={{ width: '88%' }} />
            <i style={{ width: '40%' }} />
            <i style={{ width: '90%', marginTop: 10 }} />
            <i style={{ width: '76%' }} />
            <i style={{ width: '86%' }} />
            <em>{ext.toUpperCase()}</em>
          </div>
        )}
      </div>

      <div className="k-insp__acts">
        <button type="button" className="k-liquid k-liquid--sm k-liquid--accent" onClick={() => onOpen(entry)}>
          <FileText aria-hidden="true" />
          <span className="k-lab">{s('open')}</span>
        </button>
        {isPdf && (
          <button type="button" className="k-liquid k-liquid--sm" onClick={() => onSign(entry)}>
            <FileSignature aria-hidden="true" />
            <span className="k-lab">{s('sign')}</span>
          </button>
        )}
        <button type="button" className="k-liquid k-liquid--sm" onClick={onCompress}>
          <Minimize2 aria-hidden="true" />
          <span className="k-lab">{s('compress')}</span>
        </button>
      </div>

      <dl className="k-insp__kv">
        {entry.pageCount > 0 && (
          <div>
            <dt>{s('pages')}</dt>
            <dd>{entry.pageCount.toLocaleString(localeBcp47)}</dd>
          </div>
        )}
        {entry.sizeBytes ? (
          <div>
            <dt>{s('size')}</dt>
            <dd>{formatBytes(entry.sizeBytes)}</dd>
          </div>
        ) : null}
        <div>
          <dt>{s('opened')}</dt>
          <dd>{opened}</dd>
        </div>
        <div>
          <dt>{s('type')}</dt>
          <dd>{ext.toUpperCase()}</dd>
        </div>
      </dl>
    </aside>
  );
};
