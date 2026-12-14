/**
 * Vérification réelle des signatures PDF « PKCS#7 / CMS détachées » (adbe.pkcs7.detached, ETSI.CAdES.detached).
 *
 * Ce qui est réellement calculé :
 *  1. le /ByteRange doit commencer à 0, finir à la taille du fichier et n'exclure QUE la valeur
 *     hexadécimale de /Contents ;
 *  2. le condensat des octets couverts est recalculé et comparé à l'attribut signé messageDigest ;
 *  3. la signature RSA (PKCS#1 v1.5) du SignerInfo est vérifiée sur les attributs signés avec la clé
 *     publique du certificat embarqué désigné par le SignerInfo.
 *
 * Ce qui N'EST PAS vérifié : la chaîne de confiance (aucun magasin d'autorités), la révocation,
 * l'horodatage. Le nom de l'émetteur affiché vient du certificat et n'est donc qu'une déclaration.
 */
import forge from 'node-forge';
import type { DigitalSignatureEntry, SignatureCheckStatus } from '../types/pdf';

export const SIGNATURE_STATUS_LABELS: Record<SignatureCheckStatus, string> = {
  'integrity-ok': 'Intégrité vérifiée — émetteur non vérifié (aucun magasin de confiance)',
  'revision-ok': 'Version signée intacte — le document a été complété après cette signature',
  modified: 'Document modifié après signature',
  unreadable: 'Signature illisible ou format non pris en charge',
  'seal-unverified': 'Sceau Kaona détecté, non vérifié',
};

export interface DetachedSignatureCheck {
  status: 'integrity-ok' | 'modified' | 'unreadable';
  detail: string;
  certificateSubject: string;
  certificateIssuer: string;
  certificateFingerprint?: string;
  certificateSelfSigned?: boolean;
  digestAlgorithm?: string;
}

const asn1 = forge.asn1;
type Asn1 = forge.asn1.Asn1;

const OID_SIGNED_DATA = '1.2.840.113549.1.7.2';
const OID_MESSAGE_DIGEST = '1.2.840.113549.1.9.4';
const OID_RSA_ENCRYPTION = '1.2.840.113549.1.1.1';

const DIGESTS: Record<string, { label: string; subtle: string; md: () => forge.md.MessageDigest }> = {
  '1.3.14.3.2.26': { label: 'SHA-1', subtle: 'SHA-1', md: () => forge.md.sha1.create() },
  '2.16.840.1.101.3.4.2.1': { label: 'SHA-256', subtle: 'SHA-256', md: () => forge.md.sha256.create() },
  '2.16.840.1.101.3.4.2.2': { label: 'SHA-384', subtle: 'SHA-384', md: () => forge.md.sha384.create() },
  '2.16.840.1.101.3.4.2.3': { label: 'SHA-512', subtle: 'SHA-512', md: () => forge.md.sha512.create() },
};

/** Algorithmes de signature « shaXWithRSAEncryption » acceptés, avec le condensat qu'ils imposent. */
const RSA_WITH_DIGEST: Record<string, string> = {
  '1.2.840.113549.1.1.5': '1.3.14.3.2.26',
  '1.2.840.113549.1.1.11': '2.16.840.1.101.3.4.2.1',
  '1.2.840.113549.1.1.12': '2.16.840.1.101.3.4.2.2',
  '1.2.840.113549.1.1.13': '2.16.840.1.101.3.4.2.3',
};

class Unreadable extends Error {}

function bytesToBinary(bytes: Uint8Array): string {
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return out;
}

function children(node: Asn1 | undefined): Asn1[] {
  if (!node || !Array.isArray(node.value)) throw new Unreadable('structure ASN.1 inattendue');
  return node.value as Asn1[];
}

function isUniversal(node: Asn1 | undefined, type: number): boolean {
  return Boolean(node) && node!.tagClass === asn1.Class.UNIVERSAL && node!.type === type;
}

function isContext(node: Asn1 | undefined, tag: number): boolean {
  return Boolean(node) && node!.tagClass === asn1.Class.CONTEXT_SPECIFIC && node!.type === tag;
}

// Les types publiés de node-forge ne connaissent pas l'option parseAllBytes (pourtant gérée par asn1.js).
const fromDerLenient = asn1.fromDer as unknown as (
  bytes: forge.util.ByteStringBuffer,
  options: { parseAllBytes: boolean }
) => Asn1;

function oidOf(node: Asn1 | undefined): string {
  if (!isUniversal(node, asn1.Type.OID)) throw new Unreadable('identifiant d’algorithme attendu');
  return asn1.derToOid(node!.value as string);
}

function algorithmOid(node: Asn1 | undefined): string {
  if (!isUniversal(node, asn1.Type.SEQUENCE)) throw new Unreadable('AlgorithmIdentifier attendu');
  return oidOf(children(node)[0]);
}

function der(node: Asn1): string {
  return asn1.toDer(node).getBytes();
}

function fieldValue(attrs: forge.pki.CertificateField[], shortName: string): string {
  const found = attrs.find((a) => a.shortName === shortName);
  if (!found || typeof found.value !== 'string') return '';
  if ((found.valueTagClass as unknown as number) === asn1.Type.UTF8) {
    try {
      return forge.util.decodeUtf8(found.value);
    } catch {
      return found.value;
    }
  }
  return found.value;
}

function displayName(attrs: forge.pki.CertificateField[]): string {
  return fieldValue(attrs, 'CN') || fieldValue(attrs, 'O') || '';
}

/** Champs bruts d'un certificat X.509 (sans dépendre du type de clé) : série, émetteur et sujet en DER. */
function rawIssuerAndSerial(certAsn1: Asn1): { issuerDer: string; subjectDer: string; serialHex: string } {
  const tbs = children(certAsn1)[0];
  const tbsFields = children(tbs);
  const offset = isContext(tbsFields[0], 0) ? 1 : 0;
  const serial = tbsFields[offset];
  const issuer = tbsFields[offset + 2];
  const subject = tbsFields[offset + 4];
  if (
    !isUniversal(serial, asn1.Type.INTEGER) ||
    !isUniversal(issuer, asn1.Type.SEQUENCE) ||
    !isUniversal(subject, asn1.Type.SEQUENCE)
  ) {
    throw new Unreadable('certificat mal formé');
  }
  return {
    issuerDer: der(issuer),
    subjectDer: der(subject),
    serialHex: forge.util.bytesToHex(serial.value as string),
  };
}

function stripLeadingZeros(hex: string): string {
  return hex.replace(/^(00)+(?=..)/, '').toLowerCase();
}

/**
 * Vérifie une signature CMS détachée sur les octets couverts par le /ByteRange.
 * `contentsDer` : la valeur binaire de /Contents (DER, éventuellement suivi de zéros de remplissage).
 * Ne lève jamais : tout échec de lecture donne 'unreadable'.
 */
export async function verifyDetachedCmsSignature(
  fileBytes: Uint8Array,
  byteRange: [number, number, number, number],
  contentsDer: Uint8Array
): Promise<DetachedSignatureCheck> {
  const result: DetachedSignatureCheck = {
    status: 'unreadable',
    detail: SIGNATURE_STATUS_LABELS.unreadable,
    certificateSubject: '',
    certificateIssuer: '',
  };
  try {
    // ── 1. Lecture du CMS ──
    const root = fromDerLenient(forge.util.createBuffer(bytesToBinary(contentsDer)), {
      parseAllBytes: false, // /Contents est complété par des zéros après la structure DER
    });
    const ci = children(root);
    if (oidOf(ci[0]) !== OID_SIGNED_DATA || !isContext(ci[1], 0)) {
      throw new Unreadable('ce n’est pas une structure CMS SignedData');
    }
    const signedData = children(ci[1])[0];
    const sd = children(signedData);
    const encap = sd[2];
    if (!isUniversal(encap, asn1.Type.SEQUENCE)) throw new Unreadable('encapContentInfo absent');
    if (children(encap).length > 1) {
      throw new Unreadable('signature non détachée (contenu encapsulé), format non pris en charge');
    }
    let certsNode: Asn1 | undefined;
    let signerInfos: Asn1 | undefined;
    for (let i = 3; i < sd.length; i++) {
      if (isContext(sd[i], 0)) certsNode = sd[i];
      else if (isUniversal(sd[i], asn1.Type.SET)) signerInfos = sd[i];
    }
    const signers = children(signerInfos);
    if (signers.length !== 1) throw new Unreadable('un seul signataire est pris en charge');
    const si = children(signers[0]);

    // SignerInfo ::= version, sid, digestAlgorithm, [0] signedAttrs?, signatureAlgorithm, signature, [1]?
    const sid = si[1];
    const digestOid = algorithmOid(si[2]);
    let idx = 3;
    let signedAttrs: Asn1 | undefined;
    if (isContext(si[idx], 0)) {
      signedAttrs = si[idx];
      idx++;
    }
    const sigAlgOid = algorithmOid(si[idx]);
    const sigNode = si[idx + 1];
    if (!isUniversal(sigNode, asn1.Type.OCTETSTRING)) throw new Unreadable('valeur de signature absente');
    const signatureBin = sigNode.value as string;

    const digest = DIGESTS[digestOid];
    if (!digest) throw new Unreadable('algorithme de condensat non pris en charge');
    if (sigAlgOid !== OID_RSA_ENCRYPTION && RSA_WITH_DIGEST[sigAlgOid] !== digestOid) {
      throw new Unreadable('algorithme de signature non pris en charge (seul RSA PKCS#1 v1.5 est vérifié)');
    }
    result.digestAlgorithm = digest.label;

    // ── 2. Certificat du signataire (désigné par le SignerInfo) ──
    const certNodes = certsNode ? children(certsNode) : [];
    let signerCertAsn1: Asn1 | undefined;
    if (isUniversal(sid, asn1.Type.SEQUENCE)) {
      const [sidIssuer, sidSerial] = children(sid);
      if (!isUniversal(sidSerial, asn1.Type.INTEGER)) throw new Unreadable('identifiant du signataire illisible');
      const wantIssuer = der(sidIssuer);
      const wantSerial = stripLeadingZeros(forge.util.bytesToHex(sidSerial.value as string));
      signerCertAsn1 = certNodes.find((c) => {
        try {
          const raw = rawIssuerAndSerial(c);
          return raw.issuerDer === wantIssuer && stripLeadingZeros(raw.serialHex) === wantSerial;
        } catch {
          return false;
        }
      });
    } else if (isContext(sid, 0)) {
      const wantSki = forge.util.bytesToHex(sid.value as string).toLowerCase();
      signerCertAsn1 = certNodes.find((c) => {
        try {
          const cert = forge.pki.certificateFromAsn1(c);
          const ext = cert.getExtension('subjectKeyIdentifier') as { subjectKeyIdentifier?: string } | null;
          return Boolean(ext?.subjectKeyIdentifier) && ext!.subjectKeyIdentifier!.toLowerCase() === wantSki;
        } catch {
          return false;
        }
      });
    }
    if (!signerCertAsn1) throw new Unreadable('certificat du signataire absent de la signature');

    let cert: forge.pki.Certificate;
    try {
      cert = forge.pki.certificateFromAsn1(signerCertAsn1);
    } catch {
      throw new Unreadable('certificat non pris en charge (seules les clés RSA sont vérifiées)');
    }
    result.certificateSubject = displayName(cert.subject.attributes);
    result.certificateIssuer = displayName(cert.issuer.attributes);
    const rawCert = rawIssuerAndSerial(signerCertAsn1);
    result.certificateSelfSigned = rawCert.issuerDer === rawCert.subjectDer;
    const certMd = forge.md.sha256.create();
    certMd.update(der(signerCertAsn1));
    result.certificateFingerprint = certMd.digest().toHex().toUpperCase();

    // ── 3. Condensat des octets couverts par le /ByteRange ──
    const [b0, l0, b1, l1] = byteRange;
    const covered = new Uint8Array(l0 + l1);
    covered.set(fileBytes.subarray(b0, b0 + l0), 0);
    covered.set(fileBytes.subarray(b1, b1 + l1), l0);
    const docDigestBin = bytesToBinary(
      new Uint8Array(await crypto.subtle.digest(digest.subtle, covered.buffer as ArrayBuffer))
    );

    // ── 4. Attributs signés : messageDigest, puis données réellement signées ──
    let signedBin: string;
    if (signedAttrs) {
      let messageDigest: string | null = null;
      for (const attr of children(signedAttrs)) {
        const [typeNode, valuesNode] = children(attr);
        if (oidOf(typeNode) !== OID_MESSAGE_DIGEST) continue;
        const v = children(valuesNode)[0];
        if (!isUniversal(v, asn1.Type.OCTETSTRING)) throw new Unreadable('attribut messageDigest illisible');
        if (messageDigest !== null) throw new Unreadable('attribut messageDigest en double');
        messageDigest = v.value as string;
      }
      if (messageDigest === null) throw new Unreadable('attribut messageDigest absent');
      if (messageDigest !== docDigestBin) {
        result.status = 'modified';
        result.detail = `${SIGNATURE_STATUS_LABELS.modified} : le condensat ${digest.label} des octets signés ne correspond plus.`;
        return result;
      }
      // Les attributs signés sont signés sous forme de SET (balise universelle), pas sous la balise [0].
      const asSet = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SET, true, children(signedAttrs));
      const attrsMd = digest.md();
      attrsMd.update(der(asSet));
      signedBin = attrsMd.digest().getBytes();
    } else {
      signedBin = docDigestBin;
    }

    // ── 5. Signature RSA sur les attributs signés ──
    let rsaOk = false;
    try {
      rsaOk = (cert.publicKey as forge.pki.rsa.PublicKey).verify(signedBin, signatureBin);
    } catch {
      rsaOk = false;
    }
    if (!rsaOk) {
      result.status = 'modified';
      result.detail = `${SIGNATURE_STATUS_LABELS.modified} : la signature ne correspond pas aux données signées.`;
      return result;
    }

    result.status = 'integrity-ok';
    result.detail = result.certificateSelfSigned
      ? `${SIGNATURE_STATUS_LABELS['integrity-ok']}. Certificat auto-signé : n’importe qui peut en créer un à n’importe quel nom.`
      : `${SIGNATURE_STATUS_LABELS['integrity-ok']}. Les noms du certificat ne sont que déclarés.`;
    return result;
  } catch (err) {
    result.status = 'unreadable';
    result.detail =
      err instanceof Unreadable
        ? `${SIGNATURE_STATUS_LABELS.unreadable} (${err.message}).`
        : `${SIGNATURE_STATUS_LABELS.unreadable}.`;
    return result;
  }
}

function decodePdfStringToken(raw: string): string {
  const t = raw.trim();
  if (t.startsWith('<') && t.endsWith('>')) {
    const hex = t.slice(1, -1).replace(/\s+/g, '');
    if (/^feff/i.test(hex)) {
      let s = '';
      for (let i = 4; i + 4 <= hex.length; i += 4) s += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
      return s;
    }
    let s = '';
    for (let i = 0; i + 2 <= hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
    return s;
  }
  if (t.startsWith('(') && t.endsWith(')')) return t.slice(1, -1);
  return t;
}

function declaredField(dict: string, key: string): string | undefined {
  const m = dict.match(new RegExp(`\\/${key}\\s*(\\([^\\)]{0,200}\\)|<[0-9A-Fa-f\\s]{0,800}>)`));
  if (!m) return undefined;
  const v = decodePdfStringToken(m[1]).trim();
  return v || undefined;
}

function formatPdfDate(raw: string): string {
  const m = raw.match(/D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/);
  if (!m) return raw;
  return `${m[3] || '01'}/${m[2] || '01'}/${m[1]} à ${m[4] || '00'}:${m[5] || '00'}`;
}

const SUPPORTED_SUBFILTERS = new Set(['adbe.pkcs7.detached', 'ETSI.CAdES.detached']);

const latin1Decoder = new TextDecoder('latin1');

/** Décode une portion du fichier, un caractère par octet (les index restent des positions d'octets). */
function latin1At(bytes: Uint8Array, start: number, end: number): string {
  return latin1Decoder.decode(bytes.subarray(Math.max(0, start), Math.min(bytes.byteLength, end)));
}

/** Toutes les positions d'un motif ASCII dans le fichier, sans décoder le fichier entier. */
function findAllAscii(bytes: Uint8Array, pattern: string): number[] {
  const pat = Array.from(pattern, (c) => c.charCodeAt(0));
  const hits: number[] = [];
  let i = bytes.indexOf(pat[0]);
  while (i !== -1 && i + pat.length <= bytes.byteLength) {
    let ok = true;
    for (let k = 1; k < pat.length; k++) {
      if (bytes[i + k] !== pat[k]) {
        ok = false;
        break;
      }
    }
    if (ok) hits.push(i);
    i = bytes.indexOf(pat[0], i + 1);
  }
  return hits;
}

/**
 * Repère les signatures (/ByteRange + /Contents) et le marqueur texte du sceau Kaona, puis vérifie
 * réellement chaque signature. Aucune « autorité » n'est déduite du texte du document.
 */
export async function scanAndVerifyPdfSignatures(bytes: Uint8Array): Promise<DigitalSignatureEntry[]> {
  const entries: DigitalSignatureEntry[] = [];
  const size = bytes.byteLength;

  // Marqueur texte du sceau Kaona : la clé publique n'est pas conservée, il est donc invérifiable.
  const sealHit = findAllAscii(bytes, 'KAONA_CRYPTO_SEAL_JSON:')[0];
  const sealMatch =
    sealHit !== undefined ? latin1At(bytes, sealHit, sealHit + 4096).match(/^KAONA_CRYPTO_SEAL_JSON:(\{[^\n\r>]+\})/) : null;
  if (sealMatch) {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(sealMatch[1]) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
    const str = (k: string) => (typeof parsed[k] === 'string' && (parsed[k] as string).trim()) || undefined;
    entries.push({
      id: 'sig_kaona_seal',
      kind: 'kaona-seal',
      status: 'seal-unverified',
      statusDetail: `${SIGNATURE_STATUS_LABELS['seal-unverified']} : ce marqueur texte ne contient pas de clé publique permettant de le vérifier, n’importe qui peut l’écrire.`,
      certificateSubject: '',
      certificateIssuer: '',
      declaredName: str('signer'),
      declaredReason: str('reason'),
      declaredLocation: str('location'),
      declaredDate: str('date'),
      subFilter: 'Sceau Kaona (marqueur texte)',
      publicKeyFingerprint: str('pubThumbprint'),
    });
  }

  let idx = 0;
  for (const hit of findAllAscii(bytes, '/ByteRange')) {
    const match = latin1At(bytes, hit, hit + 120).match(/^\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/);
    if (!match) continue;
    idx++;
    const [b0, l0, b1, l1] = [1, 2, 3, 4].map((i) => Number(match[i]));
    // Voisinage du dictionnaire de signature : on n'y lit que des champs déclaratifs, jamais une preuve.
    const windowSlice = latin1At(bytes, hit - 1200, hit + 2400);
    const subFilterMatch = windowSlice.match(/\/SubFilter\s*\/([A-Za-z0-9._-]+)/);
    const subFilter = subFilterMatch ? subFilterMatch[1] : 'inconnu';
    const dateRaw = windowSlice.match(/\/M\s*\((D:[^)]{6,40})\)/);

    const entry: DigitalSignatureEntry = {
      id: `sig_pdf_${idx}`,
      kind: 'pdf-signature',
      status: 'unreadable',
      statusDetail: `${SIGNATURE_STATUS_LABELS.unreadable}.`,
      certificateSubject: '',
      certificateIssuer: '',
      declaredName: declaredField(windowSlice, 'Name'),
      declaredReason: declaredField(windowSlice, 'Reason'),
      declaredLocation: declaredField(windowSlice, 'Location'),
      declaredDate: dateRaw ? formatPdfDate(dateRaw[1]) : undefined,
      subFilter,
    };
    entries.push(entry);

    const setUnreadable = (why: string) => {
      entry.status = 'unreadable';
      entry.statusDetail = `${SIGNATURE_STATUS_LABELS.unreadable} (${why}).`;
    };

    if (!SUPPORTED_SUBFILTERS.has(subFilter)) {
      setUnreadable(`format « ${subFilter} » non pris en charge`);
      continue;
    }
    // Le /ByteRange doit être cohérent et désigner exactement la valeur hexadécimale de /Contents.
    const coherent =
      [b0, l0, b1, l1].every((n) => Number.isSafeInteger(n) && n >= 0) &&
      b0 === 0 &&
      l0 > 0 &&
      b1 > l0 &&
      b1 + l1 <= size;
    if (!coherent) {
      setUnreadable('plage d’octets signés incohérente');
      continue;
    }
    if (bytes[l0] !== 0x3c /* < */ || bytes[b1 - 1] !== 0x3e /* > */) {
      setUnreadable('la zone exclue ne correspond pas à /Contents');
      continue;
    }
    const hex = latin1At(bytes, l0 + 1, b1 - 1);
    if (!/\/Contents\s*$/.test(latin1At(bytes, l0 - 40, l0)) || !/^[0-9A-Fa-f\s]*$/.test(hex)) {
      setUnreadable('la zone exclue ne correspond pas à /Contents');
      continue;
    }
    const cleanHex = hex.replace(/\s+/g, '');
    if (cleanHex.length < 2 || cleanHex.length % 2 !== 0) {
      setUnreadable('valeur /Contents vide ou tronquée');
      continue;
    }
    const contentsDer = new Uint8Array(cleanHex.length / 2);
    for (let i = 0; i < contentsDer.length; i++) contentsDer[i] = parseInt(cleanHex.slice(i * 2, i * 2 + 2), 16);

    const check = await verifyDetachedCmsSignature(bytes, [b0, l0, b1, l1], contentsDer);
    entry.status = check.status;
    entry.statusDetail = check.detail;
    entry.certificateSubject = check.certificateSubject;
    entry.certificateIssuer = check.certificateIssuer;
    entry.certificateFingerprint = check.certificateFingerprint;
    entry.digestAlgorithm = check.digestAlgorithm;

    // A signature that does not reach the end of the file signed an earlier revision: what was added
    // afterwards (another signature, a filled form… or any change) is covered by nothing. Never
    // green, but not "modified" either: that is routine for a document signed by several people.
    if (check.status === 'integrity-ok' && b1 + l1 !== size) {
      entry.status = 'revision-ok';
      entry.statusDetail = `${SIGNATURE_STATUS_LABELS['revision-ok']} : ${size - (b1 + l1)} octet(s) ajoutés après la zone signée, non vérifiés.`;
    }
  }

  return entries;
}
