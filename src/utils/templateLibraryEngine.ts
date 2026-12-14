import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type {
  AutofillProfile,
  DocumentMetadata,
  LoadedSourceDoc,
  PageAnnotation,
  PageDecorConfig,
  PageDescriptor,
  PresentationDeckState,
} from '../types/pdf';
import { inspectPdfBytes } from './pdfEngine';

export type TemplateCategory =
  | 'all'
  | 'commercial'
  | 'legal'
  | 'presentation'
  | 'admin';

export type TemplateId =
  | 'quote-pro'
  | 'invoice-pro'
  | 'nda-bilateral'
  | 'freelance-contract'
  | 'executive-cover'
  | 'keynote-deck-16x9'
  | 'meeting-minutes'
  | 'sworn-statement';

export interface TemplateLineItem {
  description: string;
  quantity: number;
  unitPriceHt: number;
}

export interface TemplateCustomVariables {
  documentNumber: string;
  documentTitle: string;
  documentSubtitle: string;
  counterpartyName: string;
  counterpartyCompany: string;
  counterpartyAddress: string;
  counterpartyEmail: string;
  vatRatePercent: number; // 20, 10, 5.5, or 0 (Franchise TVA art. 293 B)
  accentHex: string;
  customBodyNote: string;
  lineItems: TemplateLineItem[];
}

export interface TemplateCatalogEntry {
  id: TemplateId;
  category: Exclude<TemplateCategory, 'all'>;
  title: string;
  subtitle: string;
  formatBadge: string;
  pageCountLabel: string;
  hasInteractiveFields: boolean;
  isPresentationDeck?: boolean;
}

export const TEMPLATE_CATALOG: TemplateCatalogEntry[] = [
  {
    id: 'quote-pro',
    category: 'commercial',
    title: 'Devis Commercial Pro',
    subtitle:
      'Tableau chiffré avec calcul auto HT / TVA / TTC, acompte, validité et cartouche « Bon pour accord » interactif.',
    formatBadge: 'A4',
    pageCountLabel: '1 page',
    hasInteractiveFields: true,
  },
  {
    id: 'invoice-pro',
    category: 'commercial',
    title: 'Facture Conforme',
    subtitle:
      'Numérotation structurée, échéance, détail HT/TVA/TTC et mentions légales obligatoires (pénalités & indemnité 40 €).',
    formatBadge: 'A4',
    pageCountLabel: '1 page',
    hasInteractiveFields: false,
  },
  {
    id: 'keynote-deck-16x9',
    category: 'presentation',
    title: 'Deck Présentation Minimaliste 16:9',
    subtitle:
      '5 slides grand écran décorées (Aura Violet, grain argentique & cartes en verre dépoli) prêtes pour F5, .pptx ou .webm.',
    formatBadge: '16:9',
    pageCountLabel: '5 slides',
    hasInteractiveFields: false,
    isPresentationDeck: true,
  },
  {
    id: 'nda-bilateral',
    category: 'legal',
    title: 'Accord de Confidentialité (NDA)',
    subtitle:
      'NDA bilatéral complet pré-rempli avec vos coordonnées, clauses de protection, durée et double bloc signature.',
    formatBadge: 'A4',
    pageCountLabel: '2 pages',
    hasInteractiveFields: true,
  },
  {
    id: 'freelance-contract',
    category: 'legal',
    title: 'Contrat de Prestation de Services',
    subtitle:
      'Périmètre de mission, livrables, calendrier, rémunération, propriété intellectuelle et signatures croisées.',
    formatBadge: 'A4',
    pageCountLabel: '2 pages',
    hasInteractiveFields: true,
  },
  {
    id: 'executive-cover',
    category: 'presentation',
    title: 'Page de Garde Éditoriale / Dossier',
    subtitle:
      'Couverture sobre façon studio/cabinet avec filet d’accentuation, cartouche auteur auto-rempli et cadre Ivoire Galerie.',
    formatBadge: 'A4',
    pageCountLabel: '1 page',
    hasInteractiveFields: false,
  },
  {
    id: 'meeting-minutes',
    category: 'admin',
    title: 'Compte-Rendu de Réunion & Actions',
    subtitle:
      'Participants, synthèse des décisions et tableau de suivi des actions avec cases à cocher AcroForm.',
    formatBadge: 'A4',
    pageCountLabel: '1 page',
    hasInteractiveFields: true,
  },
  {
    id: 'sworn-statement',
    category: 'admin',
    title: 'Attestation sur l’Honneur / Courrier',
    subtitle:
      'Mise en page officielle pré-remplie (« Je soussigné(e)… Fait à … le … ») prête à signer en 1 clic.',
    formatBadge: 'A4',
    pageCountLabel: '1 page',
    hasInteractiveFields: true,
  },
];

export interface GeneratedTemplateResult {
  sourceDoc: LoadedSourceDoc;
  pages: PageDescriptor[];
  annotations: PageAnnotation[];
  metadata: DocumentMetadata;
  deckState?: PresentationDeckState | null;
}

/**
 * Ensures strings never throw WinAnsi encoding errors in pdf-lib StandardFonts.
 */
function safeWinAnsi(input: string): string {
  return (input || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\u2192\u2794\u27A1]/g, '->')
    .replace(/[\u2713\u2714]/g, '[x]')
    .replace(/\u00A0/g, ' ')
    // Strip characters outside WinAnsi / Latin-1 + Euro + Oe/oe + common punctuation
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u20AC\u0152\u0153\u2013\u2014\u2022]/g, '');
}

function hexToPdfRgb(hex: string) {
  const m = (hex || '').trim().match(/^#?([0-9a-fA-F]{6})$/);
  if (!m) return rgb(0.15, 0.39, 0.92);
  const v = m[1];
  const r = parseInt(v.slice(0, 2), 16) / 255;
  const g = parseInt(v.slice(2, 4), 16) / 255;
  const b = parseInt(v.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

function formatEuro(amount: number): string {
  const fixed = amount.toFixed(2).replace('.', ',');
  const [intPart, decPart] = fixed.split(',');
  const spaced = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${spaced},${decPart} €`;
}

function wrapTextLines(
  text: string,
  maxCharsPerLine: number
): string[] {
  const out: string[] = [];
  for (const rawPara of text.split(/\r?\n/)) {
    const words = rawPara.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      if ((cur + ' ' + words[i]).length <= maxCharsPerLine) {
        cur += ' ' + words[i];
      } else {
        out.push(cur);
        cur = words[i];
      }
    }
    out.push(cur);
  }
  return out;
}

export function getDefaultTemplateVariables(
  templateId: TemplateId
): TemplateCustomVariables {
  const year = new Date().getFullYear();
  const shortNum = String(Math.floor(100 + Math.random() * 899));
  return {
    documentNumber:
      templateId === 'invoice-pro' ? `FAC-${year}-${shortNum}` : `DEV-${year}-${shortNum}`,
    documentTitle:
      templateId === 'keynote-deck-16x9'
        ? 'Stratégie Produit & Feuille de Route'
        : templateId === 'executive-cover'
        ? 'Dossier de Synthèse Stratégique'
        : templateId === 'meeting-minutes'
        ? 'Point d’Avancement Projet & Décisions'
        : ' Refonte & Accompagnement Numérique',
    documentSubtitle:
      templateId === 'keynote-deck-16x9'
        ? 'Architecture, indicateurs de performance et prochaines étapes'
        : 'Document confidentiel préparé avec Kaona Files Studio',
    counterpartyName: 'Camille Exemple',
    counterpartyCompany: 'Société Exemple SAS',
    counterpartyAddress: '1 rue de l’Exemple, 75000 Paris',
    counterpartyEmail: 'contact@example.fr',
    vatRatePercent: 20,
    accentHex: '#4f46e5',
    customBodyNote:
      'certifie résider à l’adresse indiquée ci-dessus et atteste l’exactitude des éléments communiqués dans le cadre de ce dossier administratif.',
    lineItems: [
      {
        description: 'Audit, architecture technique & cadrage fonctionnel',
        quantity: 2,
        unitPriceHt: 650,
      },
      {
        description: 'Conception UI/UX, prototypage & développement sur mesure',
        quantity: 5,
        unitPriceHt: 720,
      },
      {
        description: 'Recette qualité, déploiement en production & formation',
        quantity: 1,
        unitPriceHt: 550,
      },
    ],
  };
}

export async function generateTemplateWorkspace(
  templateId: TemplateId,
  profile: AutofillProfile,
  vars: TemplateCustomVariables,
  localeBcp47 = 'fr-FR'
): Promise<GeneratedTemplateResult> {
  const issuerName = profile.fullName.trim() || 'Votre Nom / Responsable';
  const issuerCompany = profile.company.trim() || issuerName;
  const issuerRole = profile.role.trim() || 'Direction';
  const issuerCity = profile.city.trim() || 'Paris';
  const issuerAddress = profile.address.trim() || `${issuerCity}, France`;
  const issuerEmail = profile.email.trim() || 'contact@domaine.fr';
  const issuerPhone = profile.phone.trim() || '+33 6 00 00 00 00';
  const issuerWebsite = profile.website.trim() || '';

  const todayStr = new Date().toLocaleDateString(localeBcp47);
  const dueDate = new Date(Date.now() + 30 * 86400 * 1000).toLocaleDateString(localeBcp47);
  const accent = hexToPdfRgb(vars.accentHex);
  const darkInk = rgb(0.06, 0.09, 0.16);
  const mutedInk = rgb(0.39, 0.45, 0.55);
  const lightBg = rgb(0.965, 0.972, 0.985);
  const borderGray = rgb(0.86, 0.89, 0.93);

  // Special case: 16:9 Keynote Presentation Deck (5 slides)
  if (templateId === 'keynote-deck-16x9') {
    const pdfDoc = await PDFDocument.create();
    const slideW = 960;
    const slideH = 540;
    for (let i = 0; i < 5; i++) {
      const p = pdfDoc.addPage([slideW, slideH]);
      // Subtle dark slate slide base with accent bar
      p.drawRectangle({ x: 0, y: 0, width: slideW, height: slideH, color: rgb(0.07, 0.08, 0.13) });
      p.drawRectangle({ x: 0, y: slideH - 6, width: slideW, height: 6, color: accent });
      p.drawCircle({
        x: slideW * 0.85,
        y: slideH * 0.78,
        size: 150,
        color: accent,
        opacity: 0.09,
      });
    }

    const deckTitle = vars.documentTitle.trim() || 'Présentation Stratégique';
    pdfDoc.setTitle(safeWinAnsi(deckTitle));
    pdfDoc.setCreator('Kaona Files Template Studio');
    const bytes = await pdfDoc.save();
    const inspected = await inspectPdfBytes(bytes, `${deckTitle}.pdf`);

    const slideDecor: PageDecorConfig = {
      backdropStyle: 'violet-aura',
      contentScale: 0.92,
      cornerRadius: 18,
      shadow: true,
      textureOverlay: 'film-grain',
      textureOpacity: 0.2,
    };
    const decoratedPages = inspected.pages.map((pg) => ({
      ...pg,
      pageDecor: slideDecor,
    }));

    const anns: PageAnnotation[] = [];
    const slideNotes: Record<string, string> = {};

    // Slide 1: Cover
    const s1 = decoratedPages[0];
    anns.push(
      {
        id: `tpl_s1_badge_${Date.now()}`,
        pageId: s1.id,
        type: 'text',
        x: 0.08,
        y: 0.2,
        width: 0.5,
        height: 0.06,
        text: issuerCompany.toUpperCase(),
        fontSize: 13,
        fontWeight: 'bold',
        fontFamily: 'Inter',
        color: '#a5b4fc',
        letterSpacing: 2.5,
      },
      {
        id: `tpl_s1_title_${Date.now()}`,
        pageId: s1.id,
        type: 'text',
        x: 0.08,
        y: 0.3,
        width: 0.82,
        height: 0.22,
        text: deckTitle,
        fontSize: 36,
        fontWeight: 'bold',
        fontFamily: 'Inter',
        color: '#ffffff',
        lineHeight: 1.18,
      },
      {
        id: `tpl_s1_sub_${Date.now()}`,
        pageId: s1.id,
        type: 'text',
        x: 0.08,
        y: 0.55,
        width: 0.72,
        height: 0.12,
        text: vars.documentSubtitle,
        fontSize: 17,
        fontFamily: 'Inter',
        color: '#cbd5e1',
      },
      {
        id: `tpl_s1_card_${Date.now()}`,
        pageId: s1.id,
        type: 'blur-card',
        x: 0.08,
        y: 0.74,
        width: 0.52,
        height: 0.14,
        text: `${issuerName} — ${issuerRole}\n${todayStr} • ${issuerEmail}`,
        fontSize: 13,
        fontFamily: 'Inter',
        color: '#f8fafc',
        backgroundColor: 'rgba(255, 255, 255, 0.09)',
        borderColor: 'rgba(255, 255, 255, 0.22)',
        blurRadius: 16,
        borderRadius: 14,
        padding: 12,
      }
    );
    slideNotes[s1.id] = `Introduction par ${issuerName} (${issuerCompany}). Objectif de la session : présenter ${deckTitle}.`;

    // Slide 2: Contexte & Enjeux
    const s2 = decoratedPages[1];
    anns.push(
      {
        id: `tpl_s2_h_${Date.now()}`,
        pageId: s2.id,
        type: 'text',
        x: 0.08,
        y: 0.11,
        width: 0.8,
        height: 0.1,
        text: '01 • Contexte & Enjeux Prioritaires',
        fontSize: 26,
        fontWeight: 'bold',
        fontFamily: 'Inter',
        color: '#ffffff',
      },
      {
        id: `tpl_s2_c1_${Date.now()}`,
        pageId: s2.id,
        type: 'blur-card',
        x: 0.08,
        y: 0.27,
        width: 0.4,
        height: 0.56,
        text: 'Constat Actuel\n\n• Processus fragmentés entre plusieurs outils\n• Besoin de lisibilité immédiate pour les équipes\n• Exigence élevée de confidentialité locale',
        fontSize: 15,
        fontFamily: 'Inter',
        color: '#f1f5f9',
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        borderColor: 'rgba(255, 255, 255, 0.18)',
        blurRadius: 14,
        borderRadius: 16,
        padding: 16,
      },
      {
        id: `tpl_s2_c2_${Date.now()}`,
        pageId: s2.id,
        type: 'blur-card',
        x: 0.52,
        y: 0.27,
        width: 0.4,
        height: 0.56,
        text: 'Ambition Cible\n\n• Expérience unifiée, fluide et instantanée\n• Automatisation des tâches à faible valeur\n• Livrables prêts pour la direction & les clients',
        fontSize: 15,
        fontFamily: 'Inter',
        color: '#f1f5f9',
        backgroundColor: 'rgba(99, 102, 241, 0.16)',
        borderColor: 'rgba(165, 180, 252, 0.32)',
        blurRadius: 14,
        borderRadius: 16,
        padding: 16,
      }
    );
    slideNotes[s2.id] = 'Mettre en parallèle la situation de départ et les gains immédiats attendus.';

    // Slide 3: 3 Piliers
    const s3 = decoratedPages[2];
    anns.push({
      id: `tpl_s3_h_${Date.now()}`,
      pageId: s3.id,
      type: 'text',
      x: 0.08,
      y: 0.11,
      width: 0.84,
      height: 0.1,
      text: '02 • Architecture de la Solution en 3 Piliers',
      fontSize: 26,
      fontWeight: 'bold',
      fontFamily: 'Inter',
      color: '#ffffff',
    });
    const pillars = [
      {
        t: '1. Conception & Design',
        b: 'Interfaces épurées, hiérarchie typographique claire et parcours sans friction.',
      },
      {
        t: '2. Socle Technique',
        b: 'Exécution rapide 100 % maîtrise locale, sécurité native et interopérabilité ouverte.',
      },
      {
        t: '3. Déploiement & Suivi',
        b: 'Accompagnement progressif, indicateurs mesurables et itérations continues.',
      },
    ];
    pillars.forEach((pil, pIdx) => {
      anns.push({
        id: `tpl_s3_p_${pIdx}_${Date.now()}`,
        pageId: s3.id,
        type: 'blur-card',
        x: 0.08 + pIdx * 0.29,
        y: 0.28,
        width: 0.26,
        height: 0.54,
        text: `${pil.t}\n\n${pil.b}`,
        fontSize: 14.5,
        fontFamily: 'Inter',
        color: '#f8fafc',
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        borderColor: 'rgba(255, 255, 255, 0.2)',
        blurRadius: 14,
        borderRadius: 16,
        padding: 15,
      });
    });
    slideNotes[s3.id] = 'Détailler chacun des trois piliers méthodologiques.';

    // Slide 4: Indicateurs & Roadmap
    const s4 = decoratedPages[3];
    anns.push(
      {
        id: `tpl_s4_h_${Date.now()}`,
        pageId: s4.id,
        type: 'text',
        x: 0.08,
        y: 0.11,
        width: 0.84,
        height: 0.1,
        text: '03 • Indicateurs Clés & Feuille de Route',
        fontSize: 26,
        fontWeight: 'bold',
        fontFamily: 'Inter',
        color: '#ffffff',
      },
      {
        id: `tpl_s4_kpi_${Date.now()}`,
        pageId: s4.id,
        type: 'blur-card',
        x: 0.08,
        y: 0.27,
        width: 0.84,
        height: 0.24,
        text: 'Objectifs Chiffrés :   -60 % de temps de traitement   •   100 % souveraineté locale   •   Déploiement en 4 semaines',
        fontSize: 17,
        fontWeight: 'bold',
        fontFamily: 'Inter',
        color: '#e0e7ff',
        backgroundColor: 'rgba(99, 102, 241, 0.18)',
        borderColor: 'rgba(165, 180, 252, 0.35)',
        blurRadius: 14,
        borderRadius: 14,
        padding: 16,
      },
      {
        id: `tpl_s4_steps_${Date.now()}`,
        pageId: s4.id,
        type: 'text',
        x: 0.08,
        y: 0.57,
        width: 0.84,
        height: 0.28,
        text: 'Phase 1 (Semaine 1) : Cadrage & validation des maquettes\nPhase 2 (Semaines 2–3) : Réalisation, intégration & tests qualité\nPhase 3 (Semaine 4) : Mise en service & passation complète',
        fontSize: 16,
        fontFamily: 'Inter',
        color: '#cbd5e1',
        lineHeight: 1.55,
      }
    );
    slideNotes[s4.id] = 'Valider le jalonnement calendaire avec les parties prenantes.';

    // Slide 5: Contact & Next Steps
    const s5 = decoratedPages[4];
    anns.push(
      {
        id: `tpl_s5_h_${Date.now()}`,
        pageId: s5.id,
        type: 'text',
        x: 0.08,
        y: 0.22,
        width: 0.84,
        height: 0.16,
        text: 'Merci de votre attention.\nPassons à la prochaine étape.',
        fontSize: 32,
        fontWeight: 'bold',
        fontFamily: 'Inter',
        color: '#ffffff',
        lineHeight: 1.22,
      },
      {
        id: `tpl_s5_contact_${Date.now()}`,
        pageId: s5.id,
        type: 'blur-card',
        x: 0.08,
        y: 0.52,
        width: 0.62,
        height: 0.28,
        text: `${issuerName} — ${issuerCompany}\n${issuerEmail}  •  ${issuerPhone}${
          issuerWebsite ? `\n${issuerWebsite}` : ''
        }\n${issuerAddress}`,
        fontSize: 15,
        fontFamily: 'Inter',
        color: '#f8fafc',
        backgroundColor: 'rgba(255, 255, 255, 0.1)',
        borderColor: 'rgba(255, 255, 255, 0.24)',
        blurRadius: 16,
        borderRadius: 16,
        padding: 16,
      }
    );
    slideNotes[s5.id] = 'Questions / Réponses et validation du lancement.';

    return {
      sourceDoc: inspected.sourceDoc,
      pages: decoratedPages,
      annotations: anns,
      metadata: {
        ...inspected.metadata,
        title: deckTitle,
        author: issuerName,
      },
      deckState: {
        sourceFormat: 'keynote',
        originalFileName: `${deckTitle}.key`,
        hasEmbeddedPreviewPdf: true,
        extractedAssets: [],
        slideNotes,
      },
    };
  }

  // A4 Templates (595.28 x 841.89 pt)
  const pdfDoc = await PDFDocument.create();
  const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const W = 595.28;
  const H = 841.89;

  // 1 & 2: Devis Commercial Pro & Facture Conforme
  if (templateId === 'quote-pro' || templateId === 'invoice-pro') {
    const isInvoice = templateId === 'invoice-pro';
    const docLabel = isInvoice ? 'FACTURE' : 'DEVIS COMMERCIAL';
    const page = pdfDoc.addPage([W, H]);

    // Top accent bar
    page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: accent });

    // Issuer block (top-left)
    page.drawText(safeWinAnsi(issuerCompany), {
      x: 46,
      y: H - 52,
      size: 16,
      font: fontBold,
      color: darkInk,
    });
    const issuerSubLines = [
      profile.fullName && profile.company && profile.fullName !== profile.company
        ? `${issuerName} (${issuerRole})`
        : issuerRole,
      issuerAddress,
      `${issuerEmail} • ${issuerPhone}`,
      issuerWebsite,
    ].filter(Boolean);
    issuerSubLines.forEach((ln, idx) => {
      page.drawText(safeWinAnsi(ln), {
        x: 46,
        y: H - 70 - idx * 13,
        size: 9.2,
        font: fontReg,
        color: mutedInk,
      });
    });

    // Document Badge (top-right)
    page.drawRectangle({
      x: W - 225,
      y: H - 96,
      width: 179,
      height: 58,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 0.8,
    });
    page.drawText(safeWinAnsi(docLabel), {
      x: W - 213,
      y: H - 58,
      size: 13,
      font: fontBold,
      color: accent,
    });
    page.drawText(safeWinAnsi(`N° ${vars.documentNumber}`), {
      x: W - 213,
      y: H - 73,
      size: 10,
      font: fontBold,
      color: darkInk,
    });
    page.drawText(
      safeWinAnsi(
        isInvoice
          ? `Date : ${todayStr} • Échéance : ${dueDate}`
          : `Date : ${todayStr} • Validité : 30j`
      ),
      {
        x: W - 213,
        y: H - 87,
        size: 8.2,
        font: fontReg,
        color: mutedInk,
      }
    );

    // Recipient Client Card
    page.drawRectangle({
      x: 310,
      y: H - 200,
      width: 239,
      height: 82,
      color: rgb(0.985, 0.988, 0.995),
      borderColor: borderGray,
      borderWidth: 0.8,
    });
    page.drawText('ADRESSÉ À :', {
      x: 322,
      y: H - 134,
      size: 8,
      font: fontBold,
      color: accent,
    });
    page.drawText(safeWinAnsi(vars.counterpartyCompany || vars.counterpartyName), {
      x: 322,
      y: H - 150,
      size: 11,
      font: fontBold,
      color: darkInk,
    });
    if (vars.counterpartyName) {
      page.drawText(safeWinAnsi(`À l'attention de ${vars.counterpartyName}`), {
        x: 322,
        y: H - 164,
        size: 9,
        font: fontReg,
        color: mutedInk,
      });
    }
    page.drawText(safeWinAnsi(vars.counterpartyAddress), {
      x: 322,
      y: H - 178,
      size: 8.8,
      font: fontReg,
      color: mutedInk,
    });
    page.drawText(safeWinAnsi(vars.counterpartyEmail), {
      x: 322,
      y: H - 191,
      size: 8.5,
      font: fontReg,
      color: mutedInk,
    });

    // Object line
    page.drawText(safeWinAnsi(`Objet : ${vars.documentTitle.trim()}`), {
      x: 46,
      y: H - 232,
      size: 11,
      font: fontBold,
      color: darkInk,
    });

    // Table Header
    let curY = H - 264;
    page.drawRectangle({
      x: 46,
      y: curY - 6,
      width: W - 92,
      height: 24,
      color: accent,
    });
    page.drawText('DÉSIGNATION DES PRESTATIONS', {
      x: 56,
      y: curY + 2,
      size: 8.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    page.drawText('QTÉ', {
      x: 356,
      y: curY + 2,
      size: 8.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    page.drawText('P.U. HT', {
      x: 408,
      y: curY + 2,
      size: 8.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    page.drawText('TOTAL HT', {
      x: 484,
      y: curY + 2,
      size: 8.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    });

    curY -= 30;
    let totalHt = 0;
    const validItems = vars.lineItems.filter((it) => it.description.trim());

    validItems.forEach((item, idx) => {
      const lineTotal = item.quantity * item.unitPriceHt;
      totalHt += lineTotal;
      if (idx % 2 === 1) {
        page.drawRectangle({
          x: 46,
          y: curY - 8,
          width: W - 92,
          height: 26,
          color: lightBg,
        });
      }
      page.drawText(safeWinAnsi(item.description.slice(0, 62)), {
        x: 56,
        y: curY + 1,
        size: 9.5,
        font: fontReg,
        color: darkInk,
      });
      page.drawText(safeWinAnsi(String(item.quantity)), {
        x: 360,
        y: curY + 1,
        size: 9.5,
        font: fontReg,
        color: darkInk,
      });
      page.drawText(safeWinAnsi(formatEuro(item.unitPriceHt)), {
        x: 405,
        y: curY + 1,
        size: 9.5,
        font: fontReg,
        color: darkInk,
      });
      page.drawText(safeWinAnsi(formatEuro(lineTotal)), {
        x: 482,
        y: curY + 1,
        size: 9.5,
        font: fontBold,
        color: darkInk,
      });
      curY -= 26;
    });

    page.drawLine({
      start: { x: 46, y: curY + 12 },
      end: { x: W - 46, y: curY + 12 },
      thickness: 0.8,
      color: borderGray,
    });

    // Totals Box
    const vatAmount = totalHt * (vars.vatRatePercent / 100);
    const totalTtc = totalHt + vatAmount;
    const totalsTopY = curY - 12;

    page.drawRectangle({
      x: 340,
      y: totalsTopY - 76,
      width: 209,
      height: 84,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 0.8,
    });
    page.drawText('Total HT :', {
      x: 352,
      y: totalsTopY - 14,
      size: 9.5,
      font: fontReg,
      color: mutedInk,
    });
    page.drawText(safeWinAnsi(formatEuro(totalHt)), {
      x: 462,
      y: totalsTopY - 14,
      size: 9.5,
      font: fontBold,
      color: darkInk,
    });

    page.drawText(
      safeWinAnsi(
        vars.vatRatePercent > 0 ? `TVA (${vars.vatRatePercent}%) :` : 'TVA (0% - Franchise) :'
      ),
      {
        x: 352,
        y: totalsTopY - 32,
        size: 9.2,
        font: fontReg,
        color: mutedInk,
      }
    );
    page.drawText(safeWinAnsi(formatEuro(vatAmount)), {
      x: 462,
      y: totalsTopY - 32,
      size: 9.2,
      font: fontReg,
      color: darkInk,
    });

    page.drawRectangle({
      x: 340,
      y: totalsTopY - 76,
      width: 209,
      height: 30,
      color: accent,
    });
    page.drawText(isInvoice ? 'NET À PAYER TTC :' : 'TOTAL TTC :', {
      x: 352,
      y: totalsTopY - 65,
      size: 10,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    page.drawText(safeWinAnsi(formatEuro(totalTtc)), {
      x: 458,
      y: totalsTopY - 65,
      size: 10.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    });

    if (vars.vatRatePercent === 0) {
      page.drawText('TVA non applicable, article 293 B du Code général des impôts.', {
        x: 46,
        y: totalsTopY - 24,
        size: 8.5,
        font: fontItalic,
        color: mutedInk,
      });
    }

    // Legal conditions & Signature box for Quote
    if (!isInvoice) {
      page.drawText(
        safeWinAnsi(
          `Conditions : Acompte de 30 % (${formatEuro(totalTtc * 0.3)}) à la commande, solde à livraison.`
        ),
        {
          x: 46,
          y: 205,
          size: 9,
          font: fontReg,
          color: darkInk,
        }
      );

      page.drawRectangle({
        x: 300,
        y: 84,
        width: 249,
        height: 108,
        color: rgb(1, 1, 1),
        borderColor: borderGray,
        borderWidth: 1,
      });
      page.drawText('BON POUR ACCORD DU CLIENT', {
        x: 312,
        y: 176,
        size: 8.5,
        font: fontBold,
        color: accent,
      });
      page.drawText('Date, qualité et signature précédées de « Bon pour accord » :', {
        x: 312,
        y: 162,
        size: 7.8,
        font: fontReg,
        color: mutedInk,
      });
    } else {
      const legalLines = [
        `Modalités de règlement : Virement bancaire à échéance du ${dueDate}. Pas d'escompte pour paiement anticipé.`,
        'En cas de retard de paiement, pénalités exigibles au taux légal majoré ainsi qu’une indemnité forfaitaire',
        'pour frais de recouvrement de 40,00 € (articles L.441-10 et D.441-5 du Code de commerce).',
      ];
      legalLines.forEach((ln, idx) => {
        page.drawText(safeWinAnsi(ln), {
          x: 46,
          y: 132 - idx * 13,
          size: 8.2,
          font: fontReg,
          color: mutedInk,
        });
      });
    }

    // Footer
    page.drawLine({
      start: { x: 46, y: 52 },
      end: { x: W - 46, y: 52 },
      thickness: 0.6,
      color: borderGray,
    });
    page.drawText(
      safeWinAnsi(`${issuerCompany} • ${issuerAddress} • ${issuerEmail}`),
      {
        x: 46,
        y: 36,
        size: 8,
        font: fontReg,
        color: mutedInk,
      }
    );

    const fileTitle = `${isInvoice ? 'Facture' : 'Devis'}-${vars.documentNumber}`;
    pdfDoc.setTitle(safeWinAnsi(fileTitle));
    const pdfBytes = await pdfDoc.save();
    const inspected = await inspectPdfBytes(pdfBytes, `${fileTitle}.pdf`);

    const annotations: PageAnnotation[] = [];
    if (!isInvoice && inspected.pages[0]) {
      const pid = inspected.pages[0].id;
      annotations.push(
        {
          id: `tpl_q_date_${Date.now()}`,
          pageId: pid,
          type: 'form-field',
          x: 0.525,
          y: 0.825,
          width: 0.18,
          height: 0.028,
          formFieldType: 'date',
          formFieldName: 'date_accord_client',
          formFieldPlaceholder: `Fait le ${todayStr}`,
          signerColor: '#2563eb',
        },
        {
          id: `tpl_q_sig_${Date.now()}`,
          pageId: pid,
          type: 'form-field',
          x: 0.525,
          y: 0.86,
          width: 0.39,
          height: 0.052,
          formFieldType: 'signature',
          formFieldName: 'signature_client',
          formFieldPlaceholder: 'Signature Client (« Bon pour accord »)',
          signerColor: '#2563eb',
        }
      );
    }

    return {
      sourceDoc: inspected.sourceDoc,
      pages: inspected.pages,
      annotations,
      metadata: { ...inspected.metadata, title: fileTitle, author: issuerName },
    };
  }

  // 3 & 4: NDA Bilatéral & Contrat de Prestation de Services (2 pages)
  if (templateId === 'nda-bilateral' || templateId === 'freelance-contract') {
    const isNda = templateId === 'nda-bilateral';
    const docHeading = isNda
      ? 'ACCORD DE CONFIDENTIALITÉ BILATÉRAL (NDA)'
      : 'CONTRAT DE PRESTATION DE SERVICES';

    const p1 = pdfDoc.addPage([W, H]);
    const p2 = pdfDoc.addPage([W, H]);

    [p1, p2].forEach((pg, idx) => {
      pg.drawRectangle({ x: 0, y: H - 7, width: W, height: 7, color: accent });
      pg.drawText(
        safeWinAnsi(`${docHeading} — Page ${idx + 1} / 2`),
        {
          x: 50,
          y: 34,
          size: 8,
          font: fontReg,
          color: mutedInk,
        }
      );
    });

    p1.drawText(safeWinAnsi(docHeading), {
      x: 50,
      y: H - 58,
      size: 15.5,
      font: fontBold,
      color: darkInk,
    });
    p1.drawText(safeWinAnsi(`Réf. ${vars.documentNumber} • Établi le ${todayStr}`), {
      x: 50,
      y: H - 75,
      size: 9.5,
      font: fontReg,
      color: accent,
    });

    // Parties Box
    p1.drawRectangle({
      x: 50,
      y: H - 210,
      width: W - 100,
      height: 118,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 0.8,
    });
    const partiesText = [
      'ENTRE LES SOUSSIGNÉS :',
      `1. ${issuerCompany}, représenté(e) par ${issuerName} (${issuerRole}), sis ${issuerAddress} (${issuerEmail}),`,
      `   ci-après dénommé(e) « ${isNda ? 'La Première Partie' : 'Le Prestataire'} », d'une part ;`,
      '',
      `2. ${vars.counterpartyCompany || vars.counterpartyName}, représenté(e) par ${vars.counterpartyName}, sis ${vars.counterpartyAddress},`,
      `   ci-après dénommé(e) « ${isNda ? 'La Seconde Partie' : 'Le Client'} », d'autre part.`,
    ];
    partiesText.forEach((ln, idx) => {
      p1.drawText(safeWinAnsi(ln), {
        x: 62,
        y: H - 110 - idx * 15,
        size: idx === 0 ? 8.8 : 9.2,
        font: idx === 0 ? fontBold : fontReg,
        color: idx === 0 ? accent : darkInk,
      });
    });

    const totalHt = vars.lineItems.reduce(
      (acc, it) => acc + it.quantity * it.unitPriceHt,
      0
    );

    const articlesP1 = isNda
      ? [
          {
            t: 'ARTICLE 1 — OBJET DE L’ACCORD',
            b: `Les Parties souhaitent échanger certaines informations techniques, commerciales, financières ou stratégiques dans le cadre du projet « ${vars.documentTitle.trim()} ». Le présent Accord fixe les règles de protection et de non-divulgation applicables à ces échanges.`,
          },
          {
            t: 'ARTICLE 2 — DÉFINITION DES INFORMATIONS CONFIDENTIELLES',
            b: 'Est considérée comme Information Confidentielle toute donnée écrite, orale, graphique, logicielle, financière ou méthodologique communiquée par l’une des Parties à l’autre, directement ou indirectement, avant ou après la signature des présentes.',
          },
          {
            t: 'ARTICLE 3 — ENGAGEMENTS DE NON-DIVULGATION',
            b: 'Chaque Partie s’engage à préserver la stricte confidentialité des Informations Confidentielles reçues, à ne les utiliser qu’aux seules fins de l’évaluation ou de la réalisation du projet, et à ne les communiquer qu’aux collaborateurs tenus à une obligation équivalente.',
          },
        ]
      : [
          {
            t: 'ARTICLE 1 — OBJET DE LA MISSION',
            b: `Le Client confie au Prestataire, qui accepte, la réalisation de la mission suivante : « ${vars.documentTitle.trim()} ». Le Prestataire exécute sa mission en toute indépendance avec une obligation de moyens renforcée conformément aux usages professionnels.`,
          },
          {
            t: 'ARTICLE 2 — PÉRIMÈTRE & LIVRABLES CONVENUS',
            b: vars.lineItems
              .map(
                (it, i) =>
                  `${i + 1}) ${it.description} (${it.quantity} unité(s) — ${formatEuro(
                    it.quantity * it.unitPriceHt
                  )} HT)`
              )
              .join(' ; '),
          },
          {
            t: 'ARTICLE 3 — RÉMUNÉRATION & MODALITÉS DE RÈGLEMENT',
            b: `En contrepartie de la bonne exécution des prestations, le Client versera au Prestataire la somme globale forfaitaire de ${formatEuro(
              totalHt
            )} HT (TVA ${vars.vatRatePercent}% en sus le cas échéant), payable selon l’échéancier suivant : 30 % à la signature et 70 % à la livraison.`,
          },
        ];

    let ay = H - 242;
    for (const art of articlesP1) {
      p1.drawText(safeWinAnsi(art.t), {
        x: 50,
        y: ay,
        size: 10.5,
        font: fontBold,
        color: accent,
      });
      ay -= 16;
      const wrapped = wrapTextLines(art.b, 86);
      for (const wln of wrapped) {
        p1.drawText(safeWinAnsi(wln), {
          x: 50,
          y: ay,
          size: 9.5,
          font: fontReg,
          color: darkInk,
        });
        ay -= 14;
      }
      ay -= 14;
    }

    // Page 2 Articles + Dual Signature Blocks
    const articlesP2 = isNda
      ? [
          {
            t: 'ARTICLE 4 — EXCLUSIONS LÉGALES',
            b: 'Les obligations ne s’appliquent pas aux informations tombées dans le domaine public sans faute de la Partie réceptrice, déjà détenues légitimement avant leur communication, ou divulguées en vertu d’une injonction judiciaire impérative.',
          },
          {
            t: 'ARTICLE 5 — DURÉE & RESTITUTION',
            b: 'Le présent Accord entre en vigueur à sa date de signature pour une durée de trois (3) ans. À première demande, chaque Partie détruira ou restituera l’ensemble des supports contenant des Informations Confidentielles.',
          },
          {
            t: 'ARTICLE 6 — DROIT APPLICABLE & JURIDICTION',
            b: `Le présent Accord est régi par le droit français. Tout différend relatif à sa validité, son interprétation ou son exécution relèvera des tribunaux compétents du ressort de ${issuerCity}.`,
          },
        ]
      : [
          {
            t: 'ARTICLE 4 — PROPRIÉTÉ INTELLECTUELLE',
            b: 'Sous réserve du parfait paiement intégral des sommes dues au titre du présent contrat, le Prestataire cède au Client, à titre non exclusif ou selon périmètre convenu, les droits patrimoniaux d’exploitation sur les livrables spécifiquement développés.',
          },
          {
            t: 'ARTICLE 5 — CONFIDENTIALITÉ & LOYAUTÉ',
            b: 'Chacune des Parties s’engage à conserver strictement confidentiels les documents, savoir-faire, codes sources et informations commerciales échangés pendant toute la durée du contrat et durant deux (2) ans après son terme.',
          },
          {
            t: 'ARTICLE 6 — DROIT APPLICABLE & DIFFÉRENDS',
            b: `Le présent contrat est soumis au droit français. En l’absence de résolution amiable sous trente (30) jours, compétence expresse est attribuée aux juridictions compétentes de ${issuerCity}.`,
          },
        ];

    let ay2 = H - 64;
    for (const art of articlesP2) {
      p2.drawText(safeWinAnsi(art.t), {
        x: 50,
        y: ay2,
        size: 10.5,
        font: fontBold,
        color: accent,
      });
      ay2 -= 16;
      const wrapped = wrapTextLines(art.b, 86);
      for (const wln of wrapped) {
        p2.drawText(safeWinAnsi(wln), {
          x: 50,
          y: ay2,
          size: 9.5,
          font: fontReg,
          color: darkInk,
        });
        ay2 -= 14;
      }
      ay2 -= 14;
    }

    p2.drawText(
      safeWinAnsi(`Fait en deux exemplaires originaux à ${issuerCity}, le ${todayStr}.`),
      {
        x: 50,
        y: 268,
        size: 9.8,
        font: fontItalic,
        color: darkInk,
      }
    );

    // Left & Right signature boxes
    p2.drawRectangle({
      x: 50,
      y: 110,
      width: 235,
      height: 138,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 0.9,
    });
    p2.drawText(
      safeWinAnsi(`POUR ${issuerCompany.toUpperCase().slice(0, 28)}`),
      {
        x: 62,
        y: 230,
        size: 8.5,
        font: fontBold,
        color: accent,
      }
    );
    p2.drawText(safeWinAnsi(`${issuerName} (${issuerRole})`), {
      x: 62,
      y: 215,
      size: 9,
      font: fontReg,
      color: darkInk,
    });

    p2.drawRectangle({
      x: 310,
      y: 110,
      width: 235,
      height: 138,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 0.9,
    });
    p2.drawText(
      safeWinAnsi(
        `POUR ${(vars.counterpartyCompany || vars.counterpartyName).toUpperCase().slice(0, 28)}`
      ),
      {
        x: 322,
        y: 230,
        size: 8.5,
        font: fontBold,
        color: accent,
      }
    );
    p2.drawText(safeWinAnsi(vars.counterpartyName), {
      x: 322,
      y: 215,
      size: 9,
      font: fontReg,
      color: darkInk,
    });

    const docTitle = isNda
      ? `NDA-${vars.counterpartyCompany || 'Partenaire'}`
      : `Contrat-Prestation-${vars.counterpartyCompany || 'Client'}`;
    pdfDoc.setTitle(safeWinAnsi(docTitle));
    const bytes = await pdfDoc.save();
    const inspected = await inspectPdfBytes(bytes, `${docTitle}.pdf`);

    const p2Id = inspected.pages[1]?.id || inspected.pages[0].id;
    const annotations: PageAnnotation[] = [
      {
        id: `tpl_sig_left_${Date.now()}`,
        pageId: p2Id,
        type: 'form-field',
        x: 0.105,
        y: 0.775,
        width: 0.35,
        height: 0.075,
        formFieldType: 'signature',
        formFieldName: 'signature_partie_1',
        formFieldPlaceholder: `Signature ${issuerName}`,
        signerColor: '#059669',
      },
      {
        id: `tpl_sig_right_${Date.now()}`,
        pageId: p2Id,
        type: 'form-field',
        x: 0.54,
        y: 0.775,
        width: 0.35,
        height: 0.075,
        formFieldType: 'signature',
        formFieldName: 'signature_partie_2',
        formFieldPlaceholder: `Signature ${vars.counterpartyName}`,
        signerColor: '#2563eb',
      },
    ];

    return {
      sourceDoc: inspected.sourceDoc,
      pages: inspected.pages,
      annotations,
      metadata: { ...inspected.metadata, title: docTitle, author: issuerName },
    };
  }

  // 5: Page de Garde Éditoriale / Dossier Exécutif
  if (templateId === 'executive-cover') {
    const page = pdfDoc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: 0, width: 18, height: H, color: accent });
    page.drawRectangle({
      x: 64,
      y: H - 110,
      width: 150,
      height: 24,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 0.8,
    });
    page.drawText('DOSSIER CONFIDENTIEL', {
      x: 76,
      y: H - 101,
      size: 8.5,
      font: fontBold,
      color: accent,
    });

    const titleLines = wrapTextLines(vars.documentTitle.trim() || 'Dossier Stratégique', 28);
    titleLines.forEach((ln, idx) => {
      page.drawText(safeWinAnsi(ln), {
        x: 64,
        y: H - 210 - idx * 38,
        size: 30,
        font: fontBold,
        color: darkInk,
      });
    });

    const subY = H - 225 - titleLines.length * 38;
    page.drawRectangle({ x: 64, y: subY, width: 72, height: 4, color: accent });
    const subLines = wrapTextLines(vars.documentSubtitle, 58);
    subLines.forEach((ln, idx) => {
      page.drawText(safeWinAnsi(ln), {
        x: 64,
        y: subY - 28 - idx * 18,
        size: 13,
        font: fontReg,
        color: mutedInk,
      });
    });

    // Bottom author & recipient card
    page.drawRectangle({
      x: 64,
      y: 86,
      width: W - 118,
      height: 112,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 0.8,
    });
    page.drawText('PRÉPARÉ PAR', {
      x: 82,
      y: 174,
      size: 8,
      font: fontBold,
      color: accent,
    });
    page.drawText(safeWinAnsi(`${issuerName} — ${issuerCompany}`), {
      x: 82,
      y: 156,
      size: 11,
      font: fontBold,
      color: darkInk,
    });
    page.drawText(safeWinAnsi(`${issuerRole} • ${issuerEmail}`), {
      x: 82,
      y: 140,
      size: 9.2,
      font: fontReg,
      color: mutedInk,
    });
    page.drawText(
      safeWinAnsi(`Destinataire : ${vars.counterpartyCompany} (${vars.counterpartyName}) • ${todayStr}`),
      {
        x: 82,
        y: 108,
        size: 9.2,
        font: fontReg,
        color: darkInk,
      }
    );

    const coverTitle = vars.documentTitle.trim() || 'Couverture-Dossier';
    pdfDoc.setTitle(safeWinAnsi(coverTitle));
    const bytes = await pdfDoc.save();
    const inspected = await inspectPdfBytes(bytes, `${coverTitle}.pdf`);
    const decorated = inspected.pages.map((p) => ({
      ...p,
      pageDecor: {
        backdropStyle: 'ivory-warm' as const,
        contentScale: 0.92,
        cornerRadius: 12,
        shadow: true,
        textureOverlay: 'paper-linen' as const,
        textureOpacity: 0.16,
      },
    }));

    return {
      sourceDoc: inspected.sourceDoc,
      pages: decorated,
      annotations: [],
      metadata: { ...inspected.metadata, title: coverTitle, author: issuerName },
    };
  }

  // 7: Compte-Rendu de Réunion & Plan d'Action
  if (templateId === 'meeting-minutes') {
    const page = pdfDoc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: accent });
    page.drawText('COMPTE-RENDU DE RÉUNION & PLAN D’ACTION', {
      x: 48,
      y: H - 52,
      size: 15,
      font: fontBold,
      color: darkInk,
    });
    page.drawText(safeWinAnsi(vars.documentTitle), {
      x: 48,
      y: H - 72,
      size: 11,
      font: fontBold,
      color: accent,
    });

    page.drawRectangle({
      x: 48,
      y: H - 150,
      width: W - 96,
      height: 62,
      color: lightBg,
      borderColor: borderGray,
      borderWidth: 0.8,
    });
    page.drawText(safeWinAnsi(`Date : ${todayStr}    •    Lieu : ${issuerCity} / Visio`), {
      x: 60,
      y: H - 110,
      size: 9.5,
      font: fontBold,
      color: darkInk,
    });
    page.drawText(
      safeWinAnsi(
        `Participants : ${issuerName} (${issuerCompany}), ${vars.counterpartyName} (${vars.counterpartyCompany})`
      ),
      {
        x: 60,
        y: H - 130,
        size: 9.2,
        font: fontReg,
        color: mutedInk,
      }
    );

    page.drawText('1. SYNTHÈSE DES DÉCISIONS ACTÉES', {
      x: 48,
      y: H - 182,
      size: 10.5,
      font: fontBold,
      color: accent,
    });
    const decisions = [
      '• Validation du périmètre fonctionnel prioritaire et du calendrier de déploiement.',
      '• Adoption des standards de qualité visuelle et de sécurité documentaire.',
      '• Prochain point de synchronisation fixé à J+7 pour revue intermédiaire.',
    ];
    decisions.forEach((d, idx) => {
      page.drawText(safeWinAnsi(d), {
        x: 54,
        y: H - 204 - idx * 18,
        size: 9.5,
        font: fontReg,
        color: darkInk,
      });
    });

    page.drawText('2. PLAN D’ACTION OPÉRATIONNEL', {
      x: 48,
      y: H - 280,
      size: 10.5,
      font: fontBold,
      color: accent,
    });

    let ty = H - 308;
    page.drawRectangle({ x: 48, y: ty - 6, width: W - 96, height: 24, color: accent });
    page.drawText('FAIT', { x: 56, y: ty + 2, size: 8, font: fontBold, color: rgb(1, 1, 1) });
    page.drawText('ACTION À MENER', {
      x: 96,
      y: ty + 2,
      size: 8,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    page.drawText('RESPONSABLE', {
      x: 375,
      y: ty + 2,
      size: 8,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    page.drawText('ÉCHÉANCE', {
      x: 482,
      y: ty + 2,
      size: 8,
      font: fontBold,
      color: rgb(1, 1, 1),
    });

    const actions = vars.lineItems.map((it, idx) => ({
      task: it.description,
      owner: idx % 2 === 0 ? issuerName : vars.counterpartyName,
      due: `J+${(idx + 1) * 5}`,
    }));

    actions.forEach((act, idx) => {
      const rowY = ty - 32 - idx * 32;
      if (idx % 2 === 1) {
        page.drawRectangle({ x: 48, y: rowY - 8, width: W - 96, height: 28, color: lightBg });
      }
      page.drawText(safeWinAnsi(act.task.slice(0, 52)), {
        x: 96,
        y: rowY + 2,
        size: 9.2,
        font: fontReg,
        color: darkInk,
      });
      page.drawText(safeWinAnsi(act.owner.slice(0, 20)), {
        x: 375,
        y: rowY + 2,
        size: 9.2,
        font: fontReg,
        color: mutedInk,
      });
      page.drawText(safeWinAnsi(act.due), {
        x: 485,
        y: rowY + 2,
        size: 9.2,
        font: fontBold,
        color: darkInk,
      });
    });

    const crTitle = `Compte-Rendu-${todayStr.replace(/\//g, '-')}`;
    pdfDoc.setTitle(safeWinAnsi(crTitle));
    const bytes = await pdfDoc.save();
    const inspected = await inspectPdfBytes(bytes, `${crTitle}.pdf`);

    const pid = inspected.pages[0].id;
    const annotations: PageAnnotation[] = actions.map((_, idx) => {
      const rowY = ty - 32 - idx * 32;
      const normY = (H - rowY - 14) / H;
      return {
        id: `tpl_chk_${idx}_${Date.now()}`,
        pageId: pid,
        type: 'form-field',
        x: 0.098,
        y: normY,
        width: 0.028,
        height: 0.022,
        formFieldType: 'checkbox',
        formFieldName: `action_faite_${idx + 1}`,
        signerColor: '#059669',
      };
    });

    return {
      sourceDoc: inspected.sourceDoc,
      pages: inspected.pages,
      annotations,
      metadata: { ...inspected.metadata, title: crTitle, author: issuerName },
    };
  }

  // 8: Attestation sur l'Honneur & Courrier Officiel
  const page = pdfDoc.addPage([W, H]);
  page.drawRectangle({ x: 0, y: H - 7, width: W, height: 7, color: accent });

  // Sender top-left
  page.drawText(safeWinAnsi(issuerName), {
    x: 54,
    y: H - 58,
    size: 12,
    font: fontBold,
    color: darkInk,
  });
  [issuerCompany !== issuerName ? issuerCompany : '', issuerAddress, `${issuerEmail} • ${issuerPhone}`]
    .filter(Boolean)
    .forEach((ln, idx) => {
      page.drawText(safeWinAnsi(ln), {
        x: 54,
        y: H - 74 - idx * 14,
        size: 9.5,
        font: fontReg,
        color: mutedInk,
      });
    });

  // City & Date right
  page.drawText(safeWinAnsi(`À ${issuerCity}, le ${todayStr}`), {
    x: 360,
    y: H - 140,
    size: 10.5,
    font: fontReg,
    color: darkInk,
  });

  // Title centered
  page.drawText('ATTESTATION SUR L’HONNEUR', {
    x: 175,
    y: H - 210,
    size: 15,
    font: fontBold,
    color: accent,
  });
  page.drawLine({
    start: { x: 175, y: H - 218 },
    end: { x: 420, y: H - 218 },
    thickness: 1.2,
    color: accent,
  });

  const bodyParas = [
    `Je soussigné(e), ${issuerName}, demeurant ${issuerAddress}, agissant en pleine capacité juridique,`,
    '',
    `Atteste sur l'honneur par la présente que :`,
    `${issuerName} ${vars.customBodyNote.trim()}`,
    '',
    'J’ai pleinement connaissance des sanctions pénales encourues par l’auteur d’une fausse attestation sur l’honneur (article 441-7 du Code pénal).',
    '',
    'Fait pour servir et valoir ce que de droit.',
  ];

  let by = H - 268;
  for (const para of bodyParas) {
    if (!para) {
      by -= 12;
      continue;
    }
    const wrapped = wrapTextLines(para, 78);
    for (const ln of wrapped) {
      page.drawText(safeWinAnsi(ln), {
        x: 54,
        y: by,
        size: 11,
        font: fontReg,
        color: darkInk,
      });
      by -= 18;
    }
  }

  page.drawText(safeWinAnsi(`Fait à ${issuerCity}, le ${todayStr}`), {
    x: 330,
    y: 250,
    size: 10.5,
    font: fontItalic,
    color: darkInk,
  });
  page.drawText('Signature :', {
    x: 330,
    y: 230,
    size: 10,
    font: fontBold,
    color: darkInk,
  });

  const attTitle = `Attestation-Honneur-${issuerName.replace(/\s+/g, '-')}`;
  pdfDoc.setTitle(safeWinAnsi(attTitle));
  const bytes = await pdfDoc.save();
  const inspected = await inspectPdfBytes(bytes, `${attTitle}.pdf`);
  const pid = inspected.pages[0].id;

  return {
    sourceDoc: inspected.sourceDoc,
    pages: inspected.pages,
    annotations: [
      {
        id: `tpl_att_sig_${Date.now()}`,
        pageId: pid,
        type: 'form-field',
        x: 0.55,
        y: 0.745,
        width: 0.34,
        height: 0.08,
        formFieldType: 'signature',
        formFieldName: 'signature_attestant',
        formFieldPlaceholder: `Signature de ${issuerName}`,
        signerColor: '#2563eb',
      },
    ],
    metadata: { ...inspected.metadata, title: attTitle, author: issuerName },
  };
}
