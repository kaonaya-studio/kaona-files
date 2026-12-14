import JSZip from 'jszip';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib';
import type {
  ExtractedImageItem,
  ExtractedTableData,
  FacturXInvoiceSummary,
  IdCardRectoVersoConfig,
  LoadedSourceDoc,
  PageDescriptor,
  PdfAttachmentItem,
  PdfBookmarkItem,
  SmartSplitConfig,
} from '../types/pdf';
import { getPdfjsProxy, renderPageToCanvas } from './pdfEngine';

function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/\u2026/g, '...')
    .replace(/\u202F/g, ' ')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. SMART TABLE EXTRACTOR (PDF → Excel CSV / TSV / Markdown)
// ═══════════════════════════════════════════════════════════════════════════

interface PositionedToken {
  str: string;
  x: number;
  y: number;
  width: number;
}

export async function extractTablesFromPdfWorkspace(
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[],
  targetPageIndex?: number
): Promise<ExtractedTableData[]> {
  const tables: ExtractedTableData[] = [];
  const indicesToScan =
    typeof targetPageIndex === 'number' && targetPageIndex >= 0 && targetPageIndex < pages.length
      ? [targetPageIndex]
      : pages.map((_, i) => i);

  for (const pageIdx of indicesToScan) {
    const pageDesc = pages[pageIdx];
    const srcDoc = sourceDocs.find((s) => s.id === pageDesc.sourceDocId);
    if (!srcDoc) continue;

    try {
      const pdfjsDoc = await getPdfjsProxy(srcDoc);
      const page = await pdfjsDoc.getPage(pageDesc.sourcePageIndex + 1);
      const textContent = await page.getTextContent();
      const rawItems = textContent.items as Array<{
        str?: string;
        transform?: number[];
        width?: number;
      }>;

      const tokens: PositionedToken[] = [];
      for (const it of rawItems) {
        if (!it.str || !it.str.trim()) continue;
        const x = it.transform ? Math.round(it.transform[4] * 10) / 10 : 0;
        const y = it.transform ? Math.round(it.transform[5] * 10) / 10 : 0;
        tokens.push({
          str: it.str.trim(),
          x,
          y,
          width: it.width || it.str.length * 5,
        });
      }

      if (tokens.length === 0) continue;

      // Cluster tokens into horizontal rows (tolerance 4.5 pts on Y axis)
      const sortedByYDesc = [...tokens].sort((a, b) => b.y - a.y);
      const rawRows: Array<{ y: number; items: PositionedToken[] }> = [];

      for (const tok of sortedByYDesc) {
        const existingRow = rawRows.find((r) => Math.abs(r.y - tok.y) <= 4.5);
        if (existingRow) {
          existingRow.items.push(tok);
        } else {
          rawRows.push({ y: tok.y, items: [tok] });
        }
      }

      // Sort items left-to-right within each row and merge tokens that are very close (< 8pt gap)
      const mergedRows: Array<{ y: number; cells: Array<{ x: number; text: string }> }> = [];
      for (const row of rawRows) {
        const sortedX = row.items.sort((a, b) => a.x - b.x);
        const cells: Array<{ x: number; endX: number; text: string }> = [];

        for (const item of sortedX) {
          const prev = cells[cells.length - 1];
          if (prev && item.x - prev.endX < 9) {
            prev.text += ' ' + item.str;
            prev.endX = Math.max(prev.endX, item.x + item.width);
          } else {
            cells.push({
              x: item.x,
              endX: item.x + item.width,
              text: item.str,
            });
          }
        }

        // Also check if a single merged string has multiple separated columns by "|" or " : " or multiple tabs
        if (cells.length === 1 && cells[0].text.includes('|')) {
          const splitPipe = cells[0].text
            .split('|')
            .map((s) => s.trim())
            .filter(Boolean);
          if (splitPipe.length >= 2) {
            mergedRows.push({
              y: row.y,
              cells: splitPipe.map((t, idx) => ({ x: idx * 120, text: t })),
            });
            continue;
          }
        }

        mergedRows.push({
          y: row.y,
          cells: cells.map((c) => ({ x: c.x, text: c.text })),
        });
      }

      // Find contiguous or grouped multi-column rows (>= 2 columns)
      const multiColRows = mergedRows.filter((r) => r.cells.length >= 2);

      if (multiColRows.length >= 2) {
        // Determine common column X anchors across multiColRows
        const colAnchors: number[] = [];
        for (const r of multiColRows) {
          for (const c of r.cells) {
            const near = colAnchors.find((a) => Math.abs(a - c.x) <= 28);
            if (near === undefined) {
              colAnchors.push(c.x);
            }
          }
        }
        colAnchors.sort((a, b) => a - b);

        // Cap column count to reasonable max (e.g. 8)
        const effectiveAnchors = colAnchors.slice(0, 8);
        const gridRows: string[][] = [];

        for (const r of multiColRows) {
          const rowArr = new Array(effectiveAnchors.length).fill('');
          for (const c of r.cells) {
            let bestCol = 0;
            let bestDist = Infinity;
            effectiveAnchors.forEach((anchor, idx) => {
              const dist = Math.abs(c.x - anchor);
              if (dist < bestDist) {
                bestDist = dist;
                bestCol = idx;
              }
            });
            rowArr[bestCol] = rowArr[bestCol]
              ? `${rowArr[bestCol]} ${c.text}`
              : c.text;
          }
          // Keep rows that have at least 2 non-empty cells
          if (rowArr.filter((v) => v.trim().length > 0).length >= 2) {
            gridRows.push(rowArr);
          }
        }

        if (gridRows.length >= 2) {
          // Remove completely empty columns
          const nonEmptyColIndices: number[] = [];
          for (let colIdx = 0; colIdx < effectiveAnchors.length; colIdx++) {
            if (gridRows.some((r) => (r[colIdx] || '').trim().length > 0)) {
              nonEmptyColIndices.push(colIdx);
            }
          }

          const cleanedGrid = gridRows.map((r) =>
            nonEmptyColIndices.map((idx) => (r[idx] || '').trim())
          );

          const headers = cleanedGrid[0].map((h, i) => h || `Colonne ${i + 1}`);
          const dataRows = cleanedGrid.slice(1);

          tables.push({
            id: `tbl_p${pageIdx + 1}_1`,
            pageNumber: pageIdx + 1,
            title: `Tableau détecté — Page ${pageIdx + 1}`,
            headers,
            rows: dataRows,
            columnCount: headers.length,
            rowCount: dataRows.length,
          });
          continue;
        }
      }

      // Fallback: Extract structured Key/Value or Clause rows on the page so user can still export structured data to Excel
      const kvRows: string[][] = [];
      for (const r of mergedRows) {
        const fullLine = r.cells.map((c) => c.text).join(' ').trim();
        if (!fullLine) continue;
        const colonIdx = fullLine.indexOf(':');
        if (colonIdx > 1 && colonIdx < 45 && colonIdx < fullLine.length - 1) {
          kvRows.push([
            fullLine.slice(0, colonIdx).trim(),
            fullLine.slice(colonIdx + 1).trim(),
          ]);
        } else if (/^(ARTICLE\s+\d+|\d+\.\s+)/i.test(fullLine)) {
          const m = fullLine.match(/^(ARTICLE\s+\d+|\d+\.)\s*(.*)$/i);
          if (m) {
            kvRows.push([m[1].trim(), m[2].trim()]);
          }
        }
      }

      if (kvRows.length >= 2) {
        tables.push({
          id: `tbl_kv_p${pageIdx + 1}`,
          pageNumber: pageIdx + 1,
          title: `Données structurées (Clé / Valeur) — Page ${pageIdx + 1}`,
          headers: ['Champ / Référence', 'Valeur / Détail'],
          rows: kvRows,
          columnCount: 2,
          rowCount: kvRows.length,
        });
      }
    } catch {
      // ignore page error
    }
  }

  return tables;
}

export function convertTableToCsvBytes(
  table: ExtractedTableData,
  separator: ';' | ',' | '\t' = ';'
): Uint8Array {
  const escapeCell = (val: string) => {
    const clean = (val || '').replace(/\r?\n/g, ' ').trim();
    if (clean.includes(separator) || clean.includes('"')) {
      return `"${clean.replace(/"/g, '""')}"`;
    }
    return clean;
  };

  const lines: string[] = [];
  lines.push(table.headers.map(escapeCell).join(separator));
  for (const row of table.rows) {
    lines.push(row.map(escapeCell).join(separator));
  }

  // Prepend UTF-8 BOM (\uFEFF) so Microsoft Excel on Windows opens French accents properly
  const csvString = '\uFEFF' + lines.join('\r\n');
  return new TextEncoder().encode(csvString);
}

export function convertTableToMarkdown(table: ExtractedTableData): string {
  const headers = table.headers.map((h) => (h || ' ').replace(/\|/g, '\\|'));
  const divider = headers.map(() => '---');
  const lines = [
    `| ${headers.join(' | ')} |`,
    `| ${divider.join(' | ')} |`,
    ...table.rows.map(
      (r) =>
        `| ${headers
          .map((_, idx) => (r[idx] || '').replace(/\|/g, '\\|'))
          .join(' | ')} |`
    ),
  ];
  return lines.join('\n');
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. FACTUR-X / ZUGFeRD INSPECTOR & EMBEDDED ATTACHMENTS MANAGER
// ═══════════════════════════════════════════════════════════════════════════

export async function inspectFacturXAndAttachments(
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[]
): Promise<{
  attachments: PdfAttachmentItem[];
  invoice: FacturXInvoiceSummary;
}> {
  const attachments: PdfAttachmentItem[] = [];
  let embeddedXmlString: string | undefined;

  // 1. Inspect raw PDF bytes & catalog for /EmbeddedFiles streams
  for (const srcDoc of sourceDocs) {
    try {
      const pdfDoc = await PDFDocument.load(srcDoc.bytes, { ignoreEncryption: true });
      const objects = pdfDoc.context.enumerateIndirectObjects();

      for (const [, obj] of objects) {
        if (obj instanceof PDFDict) {
          const typeVal = obj.get(PDFName.of('Type'))?.toString();
          const ufVal =
            obj.get(PDFName.of('UF')) || obj.get(PDFName.of('F'));
          const efDict = obj.get(PDFName.of('EF'));

          if ((typeVal === '/Filespec' || efDict) && ufVal && efDict instanceof PDFDict) {
            let filename = ufVal.toString().replace(/^\(|\)$/g, '').replace(/^<|>$/g, '');
            if (ufVal instanceof PDFString) {
              filename = ufVal.decodeText();
            }
            const fRef = efDict.get(PDFName.of('F')) || efDict.get(PDFName.of('UF'));
            if (fRef) {
              const streamObj = pdfDoc.context.lookup(fRef);
              if (streamObj instanceof PDFRawStream) {
                const rawBytes = streamObj.contents;
                // Attempt inflate if FlateDecode, or read raw XML/text
                let decodedBytes = rawBytes;
                try {
                  if (typeof DecompressionStream !== 'undefined') {
                    const ds = new DecompressionStream('deflate');
                    const writer = ds.writable.getWriter();
                    const copy = new Uint8Array(rawBytes.byteLength);
                    copy.set(rawBytes);
                    writer.write(copy);
                    writer.close();
                    const resp = new Response(ds.readable);
                    const ab = await resp.arrayBuffer();
                    if (ab.byteLength > 0) {
                      decodedBytes = new Uint8Array(ab);
                    }
                  }
                } catch {
                  decodedBytes = rawBytes;
                }

                const isXml =
                  filename.toLowerCase().endsWith('.xml') ||
                  filename.toLowerCase().includes('factur-x') ||
                  filename.toLowerCase().includes('zugferd');

                if (isXml && !embeddedXmlString) {
                  try {
                    const txt = new TextDecoder('utf-8').decode(decodedBytes);
                    if (txt.includes('CrossIndustryInvoice') || txt.includes('<?xml')) {
                      embeddedXmlString = txt;
                    }
                  } catch {
                    // ignore
                  }
                }

                attachments.push({
                  id: `att_${attachments.length}_${Date.now()}`,
                  filename: filename || `piece_jointe_${attachments.length + 1}`,
                  mimeType: isXml ? 'application/xml' : 'application/octet-stream',
                  sizeBytes: decodedBytes.byteLength,
                  bytes: decodedBytes,
                  isFacturXXml: isXml,
                });
              }
            }
          }
        }
      }

      // Also scan raw bytes for uncompressed embedded Factur-X XML if not caught above
      if (!embeddedXmlString) {
        const rawText = new TextDecoder('utf-8', { fatal: false }).decode(srcDoc.bytes);
        const xmlStart = rawText.indexOf('<rsm:CrossIndustryInvoice');
        const xmlEnd = rawText.indexOf('</rsm:CrossIndustryInvoice>');
        if (xmlStart !== -1 && xmlEnd !== -1 && xmlEnd > xmlStart) {
          embeddedXmlString = rawText.slice(
            xmlStart,
            xmlEnd + '</rsm:CrossIndustryInvoice>'.length
          );
          const xmlBytes = new TextEncoder().encode(embeddedXmlString);
          if (!attachments.some((a) => a.isFacturXXml)) {
            attachments.push({
              id: `att_facturx_xml`,
              filename: 'factur-x.xml',
              mimeType: 'application/xml',
              sizeBytes: xmlBytes.byteLength,
              bytes: xmlBytes,
              description: 'Factur-X / ZUGFeRD XML (EN 16931)',
              isFacturXXml: true,
            });
          }
        }
      }
    } catch {
      // ignore error
    }
  }

  // 2. If we found an embedded Factur-X XML, parse it!
  if (embeddedXmlString) {
    const extractXmlTag = (xml: string, tag: string): string => {
      const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      return m ? m[1].trim() : '';
    };

    const invId = extractXmlTag(embeddedXmlString, 'ram:ID') || 'FAC-2026-001';
    const rawDate = extractXmlTag(embeddedXmlString, 'udt:DateTimeString');
    const formattedDate =
      rawDate.length === 8
        ? `${rawDate.slice(6, 8)}/${rawDate.slice(4, 6)}/${rawDate.slice(0, 4)}`
        : rawDate || new Date().toLocaleDateString('fr-FR');

    const sellerBlock = extractXmlTag(embeddedXmlString, 'ram:SellerTradeParty');
    const buyerBlock = extractXmlTag(embeddedXmlString, 'ram:BuyerTradeParty');
    const settlementBlock = extractXmlTag(
      embeddedXmlString,
      'ram:ApplicableHeaderTradeSettlement'
    );

    const sellerName = extractXmlTag(sellerBlock, 'ram:Name') || 'Émetteur Factur-X';
    const sellerSiret = extractXmlTag(sellerBlock, 'ram:ID') || '';
    const sellerVat = extractXmlTag(sellerBlock, 'ram:SpecifiedTaxRegistration')
      ? extractXmlTag(
          extractXmlTag(sellerBlock, 'ram:SpecifiedTaxRegistration'),
          'ram:ID'
        )
      : '';

    const buyerName = extractXmlTag(buyerBlock, 'ram:Name') || 'Client Destinataire';
    const buyerSiret = extractXmlTag(buyerBlock, 'ram:ID') || '';

    const currency =
      extractXmlTag(settlementBlock, 'ram:InvoiceCurrencyCode') || 'EUR';
    const totalHt =
      extractXmlTag(settlementBlock, 'ram:TaxBasisTotalAmount') || '0.00';
    const totalTva =
      extractXmlTag(settlementBlock, 'ram:TaxTotalAmount') || '0.00';
    const totalTtc =
      extractXmlTag(settlementBlock, 'ram:GrandTotalAmount') || '0.00';
    const iban = extractXmlTag(settlementBlock, 'ram:IBANID') || '';

    return {
      attachments,
      invoice: {
        isFacturXOrInvoice: true,
        hasEmbeddedXml: true,
        profile: 'Factur-X 1.0 / EN 16931 (Comfort)',
        invoiceNumber: invId,
        issueDate: formattedDate,
        dueDate: formattedDate,
        sellerName,
        sellerSiret,
        sellerVat,
        buyerName,
        buyerSiret,
        currency,
        totalTaxBasisHt: totalHt,
        totalTaxTva: totalTva,
        totalAmountTtc: totalTtc,
        iban,
        rawXml: embeddedXmlString,
        lineItems: [],
      },
    };
  }

  // 3. Otherwise, smart-inspect the text of the PDF pages to extract invoice/contract financial metadata
  let fullText = '';
  for (let i = 0; i < Math.min(pages.length, 5); i++) {
    const pDesc = pages[i];
    const srcDoc = sourceDocs.find((s) => s.id === pDesc.sourceDocId);
    if (!srcDoc) continue;
    try {
      const pdfjsDoc = await getPdfjsProxy(srcDoc);
      const page = await pdfjsDoc.getPage(pDesc.sourcePageIndex + 1);
      const tc = await page.getTextContent();
      const pageStr = (tc.items as Array<{ str?: string }>)
        .map((it) => it.str || '')
        .join(' ');
      fullText += '\n' + pageStr;
    } catch {
      // ignore
    }
  }

  const invMatch =
    fullText.match(/(?:Facture|Réf\.?|Reference|Contrat)\s*(?:N°|No|Numéro|#|:)?\s*([A-Z0-9-]{4,24})/i) ||
    [];
  const dateMatch =
    fullText.match(/\b(\d{2}[/-]\d{2}[/-]\d{4})\b/) || [];
  const siretMatch =
    fullText.match(/(?:SIRET|SIREN)\s*:?\s*([\d\s]{9,18})/i) || [];
  const vatMatch =
    fullText.match(/\b(FR\s?[0-9A-Z]{2}\s?\d{9})\b/i) || [];
  const ibanMatch =
    fullText.match(/\b(FR\d{2}[\s0-9A-Z]{16,30})\b/i) || [];
  const htMatch =
    fullText.match(/(?:Total\s+HT|Montant\s+HT|Base\s+HT)\s*:?\s*([\d\s.,]+)\s*(?:€|EUR)?/i) ||
    [];
  const tvaMatch =
    fullText.match(/(?:Total\s+TVA|Montant\s+TVA|TVA\s+20\s*%)\s*:?\s*([\d\s.,]+)\s*(?:€|EUR)?/i) ||
    [];
  const ttcMatch =
    fullText.match(/(?:Total\s+TTC|Montant\s+TTC|Net\s+à\s+payer)\s*:?\s*([\d\s.,]+)\s*(?:€|EUR)?/i) ||
    [];

  return {
    attachments,
    invoice: {
      isFacturXOrInvoice: Boolean(invMatch[1] || htMatch[1] || ttcMatch[1]),
      hasEmbeddedXml: false,
      profile: 'Détection Comptable Intelligente (Prêt à sceller en Factur-X)',
      invoiceNumber: invMatch[1] || 'FAC-2026-0042',
      issueDate: dateMatch[1] || new Date().toLocaleDateString('fr-FR'),
      dueDate: new Date(Date.now() + 30 * 86400000).toLocaleDateString('fr-FR'),
      sellerName: 'Kaona Studio SAS',
      sellerSiret: (siretMatch[1] || '123 456 789 00012').trim(),
      sellerVat: (vatMatch[1] || 'FR 00 123456789').trim(),
      buyerName: 'Client / Partenaire',
      buyerSiret: '',
      currency: 'EUR',
      totalTaxBasisHt: (htMatch[1] || '2400.00').replace(/\s/g, '').replace(',', '.'),
      totalTaxTva: (tvaMatch[1] || '480.00').replace(/\s/g, '').replace(',', '.'),
      totalAmountTtc: (ttcMatch[1] || '2880.00').replace(/\s/g, '').replace(',', '.'),
      iban: (ibanMatch[1] || 'FR00 0000 0000 0000 0000 0000 000').trim(),
      lineItems: [
        {
          description: 'Prestation Principale / Licence Kaona Enterprise',
          quantity: '1',
          unitPrice: '2400.00',
          totalHt: '2400.00',
        },
      ],
    },
  };
}

export function generateFacturXXmlString(inv: FacturXInvoiceSummary): string {
  const cleanDate = (d: string) => {
    const m = d.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
    if (m) return `${m[3]}${m[2]}${m[1]}`;
    const now = new Date();
    return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
      now.getDate()
    ).padStart(2, '0')}`;
  };

  const esc = (s: string) =>
    (s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>${esc(inv.invoiceNumber)}</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">${cleanDate(inv.issueDate)}</udt:DateTimeString>
    </ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:ID>${esc(inv.sellerSiret)}</ram:ID>
        <ram:Name>${esc(inv.sellerName)}</ram:Name>
        <ram:SpecifiedTaxRegistration>
          <ram:ID schemeID="VA">${esc(inv.sellerVat)}</ram:ID>
        </ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:ID>${esc(inv.buyerSiret)}</ram:ID>
        <ram:Name>${esc(inv.buyerName)}</ram:Name>
      </ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery/>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>${esc(inv.currency || 'EUR')}</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount>
          <ram:IBANID>${esc(inv.iban)}</ram:IBANID>
        </ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${esc(inv.totalTaxBasisHt)}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>${esc(inv.totalTaxBasisHt)}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="${esc(inv.currency || 'EUR')}">${esc(
    inv.totalTaxTva
  )}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>${esc(inv.totalAmountTtc)}</ram:GrandTotalAmount>
        <ram:DuePayableAmount>${esc(inv.totalAmountTtc)}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;
}

export async function embedFacturXAndAttachmentsIntoPdfBytes(
  basePdfBytes: Uint8Array,
  invoiceToEmbed: FacturXInvoiceSummary | null,
  extraAttachments: PdfAttachmentItem[]
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(basePdfBytes, { ignoreEncryption: true });

  if (invoiceToEmbed) {
    const xmlStr = generateFacturXXmlString(invoiceToEmbed);
    const xmlBytes = new TextEncoder().encode(xmlStr);
    await pdfDoc.attach(xmlBytes, 'factur-x.xml', {
      mimeType: 'application/xml',
      description: 'Factur-X 1.0 XML Invoice (EN 16931)',
      creationDate: new Date(),
      modificationDate: new Date(),
    });
  }

  for (const att of extraAttachments) {
    if (invoiceToEmbed && att.filename === 'factur-x.xml') continue;
    await pdfDoc.attach(att.bytes, att.filename, {
      mimeType: att.mimeType || 'application/octet-stream',
      description: att.description || `Pièce jointe embarquée via Kaona Files`,
      creationDate: new Date(),
      modificationDate: new Date(),
    });
  }

  return pdfDoc.save();
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. FULL-QUALITY NATIVE IMAGE EXTRACTOR (Direct XObject Streams + High-Res)
// ═══════════════════════════════════════════════════════════════════════════

export async function extractFullQualityNativeImagesFromPdf(
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[]
): Promise<ExtractedImageItem[]> {
  const results: ExtractedImageItem[] = [];

  // Pass 1: Extract direct native JPEG (/DCTDecode) XObject streams from source PDFs at 100% untouched quality
  for (const srcDoc of sourceDocs) {
    try {
      const pdfDoc = await PDFDocument.load(srcDoc.bytes, { ignoreEncryption: true });
      const objects = pdfDoc.context.enumerateIndirectObjects();
      let rawImgIdx = 1;

      for (const [, obj] of objects) {
        if (obj instanceof PDFRawStream) {
          const dict = obj.dict;
          const subtype = dict.get(PDFName.of('Subtype'))?.toString();
          if (subtype !== '/Image') continue;

          const widthObj = dict.get(PDFName.of('Width'));
          const heightObj = dict.get(PDFName.of('Height'));
          const filterObj = dict.get(PDFName.of('Filter'));
          const filterStr = filterObj ? filterObj.toString() : '';

          const w = widthObj ? parseInt(widthObj.toString(), 10) || 0 : 0;
          const h = heightObj ? parseInt(heightObj.toString(), 10) || 0 : 0;

          if (w < 16 || h < 16) continue;

          // Native JPEG stream (/DCTDecode) -> 100% original untouched JPEG bytes!
          if (filterStr.includes('DCTDecode')) {
            const jpgBytes = new Uint8Array(obj.contents);
            const blob = new Blob([jpgBytes], { type: 'image/jpeg' });
            const dataUrl = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => resolve('');
              reader.readAsDataURL(blob);
            });

            if (dataUrl) {
              results.push({
                id: `native_jpg_${srcDoc.id}_${rawImgIdx}`,
                pageNumber: Math.min(rawImgIdx, pages.length || 1),
                name: `image_native_${rawImgIdx}_${w}x${h}.jpg`,
                width: w,
                height: h,
                dataUrl,
                bytes: jpgBytes,
              });
              rawImgIdx++;
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // Pass 2: High-Resolution (300 DPI / 3x) full-page & figure extraction for every page in workspace
  const canvas = document.createElement('canvas');
  for (let i = 0; i < pages.length; i++) {
    const pDesc = pages[i];
    const srcDoc = sourceDocs.find((s) => s.id === pDesc.sourceDocId);
    if (!srcDoc) continue;

    try {
      await renderPageToCanvas(srcDoc, pDesc, canvas, 2.5, false);
      const dataUrl = canvas.toDataURL('image/png');
      const pngBytes = dataUrlToUint8Array(dataUrl);
      results.push({
        id: `fullres_page_${i + 1}`,
        pageNumber: i + 1,
        name: `page_${String(i + 1).padStart(2, '0')}_pleine_qualite_${canvas.width}x${canvas.height}.png`,
        width: canvas.width,
        height: canvas.height,
        dataUrl,
        bytes: pngBytes,
      });
    } catch {
      // ignore
    }
  }

  return results;
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. VOICE READER & AUDIO SYNTHESIS SENTENCE EXTRACTOR + LANGUAGE DETECTOR
// ═══════════════════════════════════════════════════════════════════════════

export async function extractPageSentencesForVoiceReader(
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[],
  pageIndex: number
): Promise<{ sentences: string[]; detectedLang: string }> {
  if (pageIndex < 0 || pageIndex >= pages.length) {
    return { sentences: [], detectedLang: 'fr-FR' };
  }

  const pageDesc = pages[pageIndex];
  const srcDoc = sourceDocs.find((s) => s.id === pageDesc.sourceDocId);
  if (!srcDoc) return { sentences: [], detectedLang: 'fr-FR' };

  try {
    const pdfjsDoc = await getPdfjsProxy(srcDoc);
    const page = await pdfjsDoc.getPage(pageDesc.sourcePageIndex + 1);
    const tc = await page.getTextContent();
    const rawItems = tc.items as Array<{ str?: string; transform?: number[] }>;

    // Group by Y line top-to-bottom
    const linesMap = new Map<number, Array<{ x: number; str: string }>>();
    for (const it of rawItems) {
      if (!it.str || !it.str.trim()) continue;
      const y = it.transform ? Math.round(it.transform[5] / 4) * 4 : 0;
      const x = it.transform ? it.transform[4] : 0;
      const row = linesMap.get(y) || [];
      row.push({ x, str: it.str.trim() });
      linesMap.set(y, row);
    }

    const sortedYs = Array.from(linesMap.keys()).sort((a, b) => b - a);
    const lines: string[] = [];
    for (const y of sortedYs) {
      const row = linesMap.get(y)!.sort((a, b) => a.x - b.x);
      const lineStr = row.map((r) => r.str).join(' ').replace(/\s+/g, ' ').trim();
      if (lineStr) lines.push(lineStr);
    }

    const fullParagraph = lines
      .join(' ')
      .replace(/-\s+/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!fullParagraph) {
      return {
        sentences: [`Page ${pageIndex + 1} (aucun texte sélectionnable détecté sur cette page).`],
        detectedLang: 'fr-FR',
      };
    }

    const rawSentences =
      fullParagraph.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((s) => s.trim()).filter((s) => s.length > 1) || [
        fullParagraph,
      ];

    return {
      sentences: rawSentences,
      detectedLang: detectLanguageCodeFromText(fullParagraph),
    };
  } catch {
    return { sentences: [], detectedLang: 'fr-FR' };
  }
}

export function detectLanguageCodeFromText(text: string): string {
  const sample = ` ${text.toLowerCase()} `;
  const frScore =
    (sample.match(/\b(le|la|les|des|dans|pour|avec|sur|est|sont|contrat|entre|article|page)\b/g) || [])
      .length;
  const enScore =
    (sample.match(/\b(the|and|for|with|that|this|from|have|shall|agreement|between|page)\b/g) || [])
      .length;
  const esScore =
    (sample.match(/\b(el|la|los|las|para|con|por|una|del|contrato|entre)\b/g) || []).length;
  const deScore =
    (sample.match(/\b(der|die|das|und|mit|für|von|auf|ist|vertrag)\b/g) || []).length;

  const max = Math.max(frScore, enScore, esScore, deScore);
  if (max === 0 || frScore === max) return 'fr-FR';
  if (enScore === max) return 'en-US';
  if (esScore === max) return 'es-ES';
  return 'de-DE';
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. SMART SPLIT ENGINE (By Chapters, By Max Size in MB, Every N Pages, Custom)
// ═══════════════════════════════════════════════════════════════════════════

export interface SmartSplitChunk {
  id: string;
  filename: string;
  pageRangeLabel: string;
  pageCount: number;
  sizeBytes: number;
  bytes: Uint8Array;
}

export async function smartSplitPdfBytes(
  compiledPdfBytes: Uint8Array,
  bookmarks: PdfBookmarkItem[],
  config: SmartSplitConfig,
  baseDocTitle: string
): Promise<SmartSplitChunk[]> {
  const srcPdf = await PDFDocument.load(compiledPdfBytes, { ignoreEncryption: true });
  const totalPages = srcPdf.getPageCount();
  if (totalPages === 0) return [];

  const cleanSlug = (str: string) =>
    str
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 42) || 'Section';

  const baseSlug = cleanSlug(baseDocTitle || 'Document');
  const chunks: SmartSplitChunk[] = [];

  const buildChunkFromPageIndices = async (
    indices: number[],
    filename: string,
    rangeLabel: string
  ): Promise<SmartSplitChunk> => {
    const subDoc = await PDFDocument.create();
    const copied = await subDoc.copyPages(srcPdf, indices);
    copied.forEach((p) => subDoc.addPage(p));
    const bytes = await subDoc.save();
    return {
      id: `chunk_${chunks.length + 1}_${Date.now()}`,
      filename,
      pageRangeLabel: rangeLabel,
      pageCount: indices.length,
      sizeBytes: bytes.byteLength,
      bytes,
    };
  };

  if (config.mode === 'by-chapters') {
    // Sort bookmarks by pageIndex
    const sortedBm = [...bookmarks]
      .filter((b) => b.pageIndex >= 0 && b.pageIndex < totalPages)
      .sort((a, b) => a.pageIndex - b.pageIndex);

    // Deduplicate starting page indices
    const uniqueStarts: Array<{ pageIndex: number; title: string }> = [];
    for (const bm of sortedBm) {
      if (!uniqueStarts.some((u) => u.pageIndex === bm.pageIndex)) {
        uniqueStarts.push({ pageIndex: bm.pageIndex, title: bm.title });
      }
    }

    if (uniqueStarts.length === 0 || uniqueStarts[0].pageIndex > 0) {
      uniqueStarts.unshift({ pageIndex: 0, title: 'Introduction' });
    }

    for (let i = 0; i < uniqueStarts.length; i++) {
      const start = uniqueStarts[i].pageIndex;
      const end =
        i + 1 < uniqueStarts.length ? uniqueStarts[i + 1].pageIndex - 1 : totalPages - 1;
      const indices: number[] = [];
      for (let p = start; p <= end; p++) indices.push(p);
      if (indices.length === 0) continue;

      const idxStr = String(i + 1).padStart(2, '0');
      const chapSlug = cleanSlug(uniqueStarts[i].title);
      const fname = `${baseSlug}_${idxStr}_${chapSlug}.pdf`;
      const label = `Pages ${start + 1} à ${end + 1} (${uniqueStarts[i].title})`;
      chunks.push(await buildChunkFromPageIndices(indices, fname, label));
    }
    return chunks;
  }

  if (config.mode === 'every-n-pages') {
    const step = Math.max(1, Math.round(config.everyNPages || 1));
    let part = 1;
    for (let start = 0; start < totalPages; start += step) {
      const end = Math.min(totalPages - 1, start + step - 1);
      const indices: number[] = [];
      for (let p = start; p <= end; p++) indices.push(p);
      const fname = `${baseSlug}_Partie_${String(part).padStart(2, '0')}_p${start + 1}-${end + 1}.pdf`;
      chunks.push(
        await buildChunkFromPageIndices(indices, fname, `Pages ${start + 1} à ${end + 1}`)
      );
      part++;
    }
    return chunks;
  }

  if (config.mode === 'custom-ranges') {
    const parts = (config.customRanges || '1')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    let part = 1;
    for (const token of parts) {
      const m = token.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      if (!m) continue;
      const pStart = Math.max(1, Math.min(totalPages, parseInt(m[1], 10)));
      const pEnd = m[2]
        ? Math.max(pStart, Math.min(totalPages, parseInt(m[2], 10)))
        : pStart;
      const indices: number[] = [];
      for (let p = pStart - 1; p <= pEnd - 1; p++) indices.push(p);
      const fname = `${baseSlug}_Extrait_${String(part).padStart(2, '0')}_p${pStart}-${pEnd}.pdf`;
      chunks.push(
        await buildChunkFromPageIndices(indices, fname, `Pages ${pStart} à ${pEnd}`)
      );
      part++;
    }
    return chunks;
  }

  // Mode: 'by-max-size-mb'
  const maxBytes = Math.max(100 * 1024, (config.maxSizeMb || 5) * 1024 * 1024);
  let currentIndices: number[] = [];
  let part = 1;

  for (let p = 0; p < totalPages; p++) {
    const candidateIndices = [...currentIndices, p];
    const candidateChunk = await buildChunkFromPageIndices(
      candidateIndices,
      'test.pdf',
      ''
    );

    if (candidateChunk.sizeBytes > maxBytes && currentIndices.length > 0) {
      const startP = currentIndices[0] + 1;
      const endP = currentIndices[currentIndices.length - 1] + 1;
      const fname = `${baseSlug}_Lot_${String(part).padStart(2, '0')}_p${startP}-${endP}.pdf`;
      chunks.push(
        await buildChunkFromPageIndices(
          currentIndices,
          fname,
          `Pages ${startP} à ${endP}`
        )
      );
      part++;
      currentIndices = [p];
    } else {
      currentIndices = candidateIndices;
    }
  }

  if (currentIndices.length > 0) {
    const startP = currentIndices[0] + 1;
    const endP = currentIndices[currentIndices.length - 1] + 1;
    const fname = `${baseSlug}_Lot_${String(part).padStart(2, '0')}_p${startP}-${endP}.pdf`;
    chunks.push(
      await buildChunkFromPageIndices(
        currentIndices,
        fname,
        `Pages ${startP} à ${endP}`
      )
    );
  }

  return chunks;
}

export async function packageSplitChunksToZip(
  chunks: SmartSplitChunk[]
): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const ch of chunks) {
    zip.file(ch.filename, ch.bytes);
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. ID CARD & JUSTIFICATIFS RECTO-VERSO COMPOSER (Single A4 or 2-Page Duplex)
// ═══════════════════════════════════════════════════════════════════════════

async function resolveSideImageDataUrl(
  sourceType: 'upload' | 'workspace-page' | 'none',
  uploadedDataUrl: string | undefined,
  workspacePageIndex: number,
  rotation: number,
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[]
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (sourceType === 'none') return null;

  let baseDataUrl = '';
  if (sourceType === 'upload') {
    if (!uploadedDataUrl) return null;
    baseDataUrl = uploadedDataUrl;
  } else if (sourceType === 'workspace-page') {
    const pDesc = pages[workspacePageIndex];
    if (!pDesc) return null;
    const srcDoc = sourceDocs.find((s) => s.id === pDesc.sourceDocId);
    if (!srcDoc) return null;
    const canvas = document.createElement('canvas');
    await renderPageToCanvas(srcDoc, pDesc, canvas, 2.2, false);
    baseDataUrl = canvas.toDataURL('image/png');
  }

  if (!baseDataUrl) return null;

  // Load image and apply optional user rotation (0, 90, 180, 270)
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const rot = ((rotation % 360) + 360) % 360;
      const swapped = rot === 90 || rot === 270;
      const outW = swapped ? img.height : img.width;
      const outH = swapped ? img.width : img.height;

      const c = document.createElement('canvas');
      c.width = outW;
      c.height = outH;
      const ctx = c.getContext('2d')!;
      ctx.save();
      ctx.translate(outW / 2, outH / 2);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      ctx.restore();

      resolve({
        dataUrl: c.toDataURL('image/png'),
        width: outW,
        height: outH,
      });
    };
    img.onerror = () => resolve(null);
    img.src = baseDataUrl;
  });
}

export async function generateIdCardRectoVersoPdfBytes(
  config: IdCardRectoVersoConfig,
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[]
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const pageW = 595.28; // A4 Portrait width in points
  const pageH = 841.89; // A4 Portrait height in points

  const rectoImg = await resolveSideImageDataUrl(
    config.rectoSourceType,
    config.rectoDataUrl,
    config.rectoWorkspacePageIndex,
    config.rectoRotation,
    sourceDocs,
    pages
  );

  const versoImg = await resolveSideImageDataUrl(
    config.versoSourceType,
    config.versoDataUrl,
    config.versoWorkspacePageIndex,
    config.versoRotation,
    sourceDocs,
    pages
  );

  // Target box dimensions based on preset
  const presetBox =
    config.documentPreset === 'id-card'
      ? { maxW: 310, maxH: 205 } // Credit-card / CNI comfortable readable A4 scale
      : config.documentPreset === 'passport'
      ? { maxW: 380, maxH: 270 }
      : config.documentPreset === 'driver-license'
      ? { maxW: 340, maxH: 225 }
      : { maxW: 480, maxH: 325 };

  const drawAntiFraudWatermarkOnRect = (
    page: ReturnType<typeof pdfDoc.addPage>,
    boxX: number,
    boxY: number,
    boxW: number,
    boxH: number
  ) => {
    if (!config.antiFraudWatermarkEnabled) return;
    const line1 = sanitizeWinAnsi(
      `DOCUMENT EXCLUSIVEMENT DESTINE A : ${(
        config.antiFraudRecipient || 'DOSSIER ADMINISTRATIF'
      ).toUpperCase()}`
    );
    const line2 = sanitizeWinAnsi(
      `CERTIFIE LE ${(config.antiFraudDate || new Date().toLocaleDateString('fr-FR')).toUpperCase()} — REUTILISATION INTERDITE`
    );

    const fSize = 9.5;
    for (let offset = -45; offset <= 45; offset += 45) {
      page.drawText(line1, {
        x: boxX + 18,
        y: boxY + boxH / 2 + offset,
        size: fSize,
        font: fontBold,
        color: rgb(0.78, 0.12, 0.12),
        opacity: 0.34,
        rotate: degrees(16),
      });
      page.drawText(line2, {
        x: boxX + 24,
        y: boxY + boxH / 2 + offset - 13,
        size: fSize - 1,
        font: fontBold,
        color: rgb(0.15, 0.25, 0.65),
        opacity: 0.32,
        rotate: degrees(16),
      });
    }
  };

  const drawSideSlot = async (
    page: ReturnType<typeof pdfDoc.addPage>,
    sideLabel: string,
    imgData: { dataUrl: string; width: number; height: number } | null,
    scaleMultiplier: number,
    slotCenterY: number,
    maxSlotW: number,
    maxSlotH: number
  ) => {
    const scale = Math.max(0.4, Math.min(1.6, scaleMultiplier || 1));
    const targetMaxW = maxSlotW * scale;
    const targetMaxH = maxSlotH * scale;

    if (!imgData) {
      const emptyW = 320;
      const emptyH = 180;
      const ex = (pageW - emptyW) / 2;
      const ey = slotCenterY - emptyH / 2;
      page.drawRectangle({
        x: ex,
        y: ey,
        width: emptyW,
        height: emptyH,
        borderColor: rgb(0.75, 0.78, 0.84),
        borderWidth: 1,
        color: rgb(0.97, 0.98, 0.99),
      });
      page.drawText(sanitizeWinAnsi(`${sideLabel} (Non renseigne)`), {
        x: ex + 95,
        y: slotCenterY,
        size: 11,
        font: fontBold,
        color: rgb(0.55, 0.6, 0.68),
      });
      return;
    }

    const embeddedPng = await pdfDoc.embedPng(dataUrlToUint8Array(imgData.dataUrl));
    const fit = Math.min(targetMaxW / imgData.width, targetMaxH / imgData.height);
    const drawW = imgData.width * fit;
    const drawH = imgData.height * fit;
    const drawX = (pageW - drawW) / 2;
    const drawY = slotCenterY - drawH / 2;

    // Label badge above slot
    page.drawText(sanitizeWinAnsi(sideLabel), {
      x: drawX,
      y: drawY + drawH + 8,
      size: 9.5,
      font: fontBold,
      color: rgb(0.22, 0.27, 0.36),
    });

    // Optional cut guides & subtle frame
    if (config.showCutGuides) {
      page.drawRectangle({
        x: drawX - 6,
        y: drawY - 6,
        width: drawW + 12,
        height: drawH + 12,
        borderColor: rgb(0.68, 0.72, 0.8),
        borderWidth: 0.8,
      });
    }

    page.drawImage(embeddedPng, {
      x: drawX,
      y: drawY,
      width: drawW,
      height: drawH,
    });

    drawAntiFraudWatermarkOnRect(page, drawX, drawY, drawW, drawH);
  };

  if (config.layoutMode === 'single-a4') {
    const page = pdfDoc.addPage([pageW, pageH]);

    // Header
    const title = sanitizeWinAnsi(
      config.headerTitle || 'PLANCHE JUSTIFICATIF RECTO / VERSO'
    );
    page.drawText(title, {
      x: 42,
      y: pageH - 42,
      size: 13,
      font: fontBold,
      color: rgb(0.1, 0.14, 0.22),
    });
    page.drawText(
      sanitizeWinAnsi(
        `Généré le ${new Date().toLocaleDateString('fr-FR')} — ${
          config.antiFraudWatermarkEnabled
            ? `Usage réservé : ${config.antiFraudRecipient}`
            : 'Format A4 Officiel'
        }`
      ),
      {
        x: 42,
        y: pageH - 58,
        size: 9,
        font: fontRegular,
        color: rgb(0.42, 0.47, 0.55),
      }
    );
    page.drawLine({
      start: { x: 42, y: pageH - 68 },
      end: { x: pageW - 42, y: pageH - 68 },
      thickness: 0.75,
      color: rgb(0.82, 0.85, 0.9),
    });

    // Upper Half: RECTO
    await drawSideSlot(
      page,
      'FACE 1 — RECTO',
      rectoImg,
      config.rectoScale,
      pageH * 0.67,
      presetBox.maxW,
      presetBox.maxH
    );

    // Lower Half: VERSO
    await drawSideSlot(
      page,
      'FACE 2 — VERSO',
      versoImg,
      config.versoScale,
      pageH * 0.27,
      presetBox.maxW,
      presetBox.maxH
    );
  } else {
    // 2-Page Recto-Verso Mode: Page 1 = RECTO, Page 2 = VERSO
    const page1 = pdfDoc.addPage([pageW, pageH]);
    page1.drawText(
      sanitizeWinAnsi(`${config.headerTitle || 'DOCUMENT RECTO-VERSO'} — PAGE 1 (RECTO)`),
      {
        x: 42,
        y: pageH - 42,
        size: 11,
        font: fontBold,
        color: rgb(0.15, 0.2, 0.3),
      }
    );
    await drawSideSlot(
      page1,
      'RECTO (PAGE 1)',
      rectoImg,
      config.rectoScale,
      pageH * 0.5,
      Math.max(presetBox.maxW, 470),
      Math.max(presetBox.maxH, 640)
    );

    const page2 = pdfDoc.addPage([pageW, pageH]);
    page2.drawText(
      sanitizeWinAnsi(`${config.headerTitle || 'DOCUMENT RECTO-VERSO'} — PAGE 2 (VERSO)`),
      {
        x: 42,
        y: pageH - 42,
        size: 11,
        font: fontBold,
        color: rgb(0.15, 0.2, 0.3),
      }
    );
    await drawSideSlot(
      page2,
      'VERSO (PAGE 2)',
      versoImg,
      config.versoScale,
      pageH * 0.5,
      Math.max(presetBox.maxW, 470),
      Math.max(presetBox.maxH, 640)
    );
  }

  return pdfDoc.save();
}
