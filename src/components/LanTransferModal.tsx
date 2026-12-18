import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Send,
  X,
  Copy,
  Check,
  Radar,
  Link2,
  KeyRound,
  FolderUp,
  FileUp,
  Trash2,
  Pencil,
  ShieldCheck,
  AlertCircle,
  FolderOpen,
  Share2,
  Download,
} from 'lucide-react';
import type { LanEventPayload, LanPeerInfo, LanStatus } from '../types/pdf';
import { useI18n } from '../i18n/I18nContext';

// kaona-lan/1 (desktop, phase 1). This panel only starts actions: pairing confirmations,
// consent sheets and destination folders are native dialogs owned by the main process.
// Every name shown here is rendered as React text (never HTML).

interface LanTransferModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type PairPanel =
  | { mode: 'qr'; uri: string; qr: string; expiresAt: number }
  | { mode: 'code'; addresses: string[]; expiresAt: number }
  | null;

const ERRORS_FR: Record<string, string> = {
  'no-lan': 'Aucun réseau Wi-Fi ou Ethernet local détecté.',
  'bad-pair-uri': 'Lien d’appairage invalide ou expiré.',
  'bad-address': 'Adresse invalide : attendu 192.168.x.x:port.',
  'unexpected-identity': 'L’appareil qui a répondu n’est pas celui attendu (identité différente). Rien n’a été envoyé.',
  'pairing-declined': 'Appairage refusé.',
  'pairing-refused': 'Appairage refusé par l’autre appareil.',
  'peer-not-found': 'Appareil introuvable sur le réseau. Demandez-lui d’activer « Être visible ».',
  'not-paired': 'Cet appareil n’est pas appairé.',
  declined: 'Envoi refusé par le destinataire.',
  timeout: 'Le destinataire n’a pas répondu à temps.',
  busy: 'Le destinataire traite déjà une autre demande.',
  destination: 'Le destinataire n’a pas pu utiliser ce dossier.',
  'no-space': 'Pas assez d’espace libre chez le destinataire.',
  protected: 'Dossier système protégé : choisissez un autre dossier.',
  share_off: 'Le service de partage n’est pas configuré sur cet appareil.',
  'bad-link': 'Ce n’est pas un lien de partage Kaona valide.',
  type_refused: 'Ce type de fichier ne peut pas être partagé (programme, script, page web…).',
  'type-refused': 'Ce type de fichier ne peut pas être reçu (programme, script, page web…). Rien n’a été gardé.',
  'link-hash-mismatch': 'Le fichier reçu n’est pas celui du lien. Rien n’a été gardé.',
  link_hash_mismatch: 'Le fichier reçu n’est pas celui du lien. Rien n’a été gardé.',
  not_found: 'Fichier introuvable : l’appareil n’est pas sur ce réseau et le lien n’a pas (ou plus) de copie sur Internet.',
  quota: 'Le service de partage a atteint sa limite du jour. Réessayez plus tard, ou partagez en réseau local seulement.',
  unavailable: 'Le service de partage ne répond pas.',
};
const ERRORS_EN: Record<string, string> = {
  'no-lan': 'No local Wi-Fi or Ethernet network found.',
  'bad-pair-uri': 'Invalid or expired pairing link.',
  'bad-address': 'Invalid address: expected 192.168.x.x:port.',
  'unexpected-identity': 'The device that answered is not the expected one (different identity). Nothing was sent.',
  'pairing-declined': 'Pairing declined.',
  'pairing-refused': 'Pairing refused by the other device.',
  'peer-not-found': 'Device not found on the network. Ask it to turn on “Be visible”.',
  'not-paired': 'This device is not paired.',
  declined: 'The recipient declined.',
  timeout: 'The recipient did not answer in time.',
  busy: 'The recipient is busy with another request.',
  destination: 'The recipient could not use that folder.',
  'no-space': 'Not enough free space on the recipient.',
  protected: 'Protected system folder: pick another one.',
  share_off: 'The share service is not set up on this device.',
  'bad-link': 'This is not a valid Kaona share link.',
  type_refused: 'This type of file cannot be shared (program, script, web page…).',
  'type-refused': 'This type of file cannot be received (program, script, web page…). Nothing was kept.',
  'link-hash-mismatch': 'The file received is not the one of the link. Nothing was kept.',
  link_hash_mismatch: 'The file received is not the one of the link. Nothing was kept.',
  not_found: 'File not found: the device is not on this network and the link has no (or no longer an) Internet copy.',
  quota: 'The share service reached its limit for today. Try later, or share on the local network only.',
  unavailable: 'The share service does not answer.',
};

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = -1;
  do {
    v /= 1024;
    i += 1;
  } while (v >= 1024 && i < units.length - 1);
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}

export const LanTransferModal: React.FC<LanTransferModalProps> = ({ isOpen, onClose }) => {
  const { language } = useI18n();
  const isFr = language === 'fr';
  const api = typeof window !== 'undefined' ? window.kaonaDesktop?.lan : undefined;

  const [status, setStatus] = useState<LanStatus | null>(null);
  const [pairPanel, setPairPanel] = useState<PairPanel>(null);
  const [pasteUri, setPasteUri] = useState('');
  const [codeAddress, setCodeAddress] = useState('');
  const [sendAddress, setSendAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string; openDir?: string } | null>(null);
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [localOnly, setLocalOnly] = useState(false);
  const [single, setSingle] = useState(false);
  const [withAddress, setWithAddress] = useState(false);
  const [madeLink, setMadeLink] = useState<{ url: string; localOnly: boolean; r2Error?: string | null } | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [receiveUrl, setReceiveUrl] = useState('');

  const errorText = useCallback(
    (code?: string | null) => {
      const table = isFr ? ERRORS_FR : ERRORS_EN;
      return (code && table[code]) || (isFr ? `Échec (${code || 'inconnu'}).` : `Failed (${code || 'unknown'}).`);
    },
    [isFr]
  );

  const refresh = useCallback(async () => {
    if (!api) return;
    const s = await api.status();
    setStatus(s);
    if (!s.pairing) setPairPanel(null);
  }, [api]);

  useEffect(() => {
    if (!isOpen || !api) return;
    refresh();
    const unsub = api.onEvent((ev: LanEventPayload) => {
      if (ev.kind === 'status') refresh();
      else if (ev.kind === 'send-progress' || ev.kind === 'receive-progress') {
        setProgress({
          label: ev.kind === 'send-progress' ? (isFr ? 'Envoi' : 'Sending') : isFr ? 'Réception' : 'Receiving',
          done: ev.doneBytes || 0,
          total: ev.totalBytes || 0,
        });
      } else if (ev.kind === 'received') {
        setProgress(null);
        if (ev.error && ev.accepted) setMessage({ tone: 'error', text: isFr ? `Réception interrompue (${ev.error}). Les fichiers incomplets ont été supprimés.` : `Transfer interrupted (${ev.error}). Incomplete files were removed.` });
        else if (ev.accepted && ev.destDir)
          setMessage({ tone: 'ok', text: isFr ? `${ev.files} fichier(s) reçu(s).` : `${ev.files} file(s) received.`, openDir: ev.destDir });
      }
    });
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      unsub();
      clearInterval(tick);
    };
  }, [isOpen, api, refresh, isFr]);

  if (!isOpen) return null;

  const run = async <T,>(fn: () => Promise<T>) => {
    setBusy(true);
    setMessage(null);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  };

  const toggleVisible = () =>
    run(async () => {
      if (!api) return;
      const s = await api.setVisible(!status?.visibleUntil);
      if (!s.ok) setMessage({ tone: 'error', text: errorText(s.error) });
      await refresh();
    });

  const startPairing = (mode: 'qr' | 'code') =>
    run(async () => {
      if (!api) return;
      const r = await api.startPairing(mode);
      if (!r.ok || !r.expiresAt) {
        setMessage({ tone: 'error', text: errorText(r.error) });
        return;
      }
      if (mode === 'qr' && r.uri) {
        const qr = await QRCode.toDataURL(r.uri, { width: 240, margin: 2, color: { dark: '#09090b', light: '#ffffff' } });
        setPairPanel({ mode: 'qr', uri: r.uri, qr, expiresAt: r.expiresAt });
      } else {
        setPairPanel({ mode: 'code', addresses: r.addresses || [], expiresAt: r.expiresAt });
      }
      await refresh();
    });

  const cancelPairing = () =>
    run(async () => {
      await api?.cancelPairing();
      setPairPanel(null);
      await refresh();
    });

  const pairFromLink = () =>
    run(async () => {
      if (!api) return;
      const r = await api.pairWithUri(pasteUri);
      if (r.ok) {
        setPasteUri('');
        setMessage({ tone: 'ok', text: isFr ? 'Appareil appairé.' : 'Device paired.' });
      } else setMessage({ tone: 'error', text: errorText(r.error) });
      await refresh();
    });

  const pairByCode = () =>
    run(async () => {
      if (!api) return;
      const r = await api.pairWithCode(codeAddress);
      if (r.ok) {
        setCodeAddress('');
        setMessage({ tone: 'ok', text: isFr ? 'Appareil appairé.' : 'Device paired.' });
      } else setMessage({ tone: 'error', text: errorText(r.error) });
      await refresh();
    });

  const send = (peer: LanPeerInfo, kind: 'files' | 'folder') =>
    run(async () => {
      if (!api) return;
      const r = await api.send(peer.id, kind, sendAddress.trim() || undefined);
      setProgress(null);
      if (!r.ok) {
        if (r.error !== 'canceled') setMessage({ tone: 'error', text: errorText(r.error) });
      } else if (!r.accepted) setMessage({ tone: 'error', text: errorText(r.rejected) });
      else
        setMessage({
          tone: 'ok',
          text:
            (isFr ? `${r.sent} fichier(s) envoyé(s) à ${peer.nickname}.` : `${r.sent} file(s) sent to ${peer.nickname}.`) +
            (r.skipped ? (isFr ? ` ${r.skipped} élément(s) ignoré(s) (liens, noms non pris en charge).` : ` ${r.skipped} item(s) skipped (links, unsupported names).`) : ''),
        });
    });

  const createLink = () =>
    run(async () => {
      if (!api) return;
      setMadeLink(null);
      const r = await api.createShareLink({ localOnly, single, withAddress });
      setProgress(null);
      if (!r.ok || !r.url) {
        if (r.error !== 'canceled') setMessage({ tone: 'error', text: errorText(r.error) });
      } else setMadeLink({ url: r.url, localOnly: Boolean(r.localOnly), r2Error: r.r2Error });
      await refresh();
    });

  const receiveFromLink = () =>
    run(async () => {
      if (!api) return;
      const r = await api.receiveLink(receiveUrl.trim());
      setProgress(null);
      if (r.ok) {
        setReceiveUrl('');
        setMessage({
          tone: 'ok',
          text: r.via === 'lan' ? (isFr ? 'Fichier reçu en direct, sur ce réseau.' : 'File received directly, on this network.') : isFr ? 'Fichier téléchargé depuis le service de partage.' : 'File downloaded from the share service.',
          openDir: r.destDir,
        });
      } else if (r.error !== 'canceled') setMessage({ tone: 'error', text: errorText(r.error) });
    });

  const peers = status?.peers || [];
  const shares = status?.shares || [];
  const visibleLeft = status?.visibleUntil ? Math.max(0, Math.round((status.visibleUntil - now) / 1000)) : 0;
  const pairLeft = pairPanel ? Math.max(0, Math.round((pairPanel.expiresAt - now) / 1000)) : 0;
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const timeLeft = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}` : mmss(s));

  return (
    <div className="fixed inset-0 z-[125] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-fade-in" onClick={onClose}>
      <div
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border shadow-2xl"
        style={{ background: 'var(--k-bg-raised)', borderColor: 'var(--k-border-strong)', color: 'var(--k-fg)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: 'var(--k-border)' }}>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center border" style={{ background: 'var(--k-surface-2)', borderColor: 'var(--k-border-strong)', color: 'var(--k-accent)' }}>
              <Send className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight">{isFr ? 'Envoi entre appareils' : 'Send between devices'}</h2>
              <p className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                {isFr
                  ? 'Entre appareils appairés : chiffré (TLS 1.3), chaque appareil vérifié par sa clé, rien ne passe par Internet, chaque réception vous est demandée. Un lien de partage, lui, passe aussi par le service de partage, sauf en « réseau local seulement ».'
                  : 'Between paired devices: encrypted (TLS 1.3), each device checked by its key, nothing goes through the Internet, every incoming transfer asks you first. A share link also goes through the share service, unless “local network only”.'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="k-btn k-btn--icon-ghost w-8 h-8 rounded-lg flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
        </div>

        {!api ? (
          <div className="p-5 text-xs flex items-center gap-2" style={{ color: '#fca5a5' }}>
            <AlertCircle className="w-4 h-4" />
            {isFr ? 'Disponible dans l’application de bureau Kaona Files.' : 'Available in the Kaona Files desktop app.'}
          </div>
        ) : (
          <div className="p-5 space-y-4">
            {/* this device */}
            <section className="rounded-xl p-3 border space-y-1.5" style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs">
                  <span className="font-medium">{isFr ? 'Cet appareil' : 'This device'}</span>
                  <span style={{ color: 'var(--k-fg-muted)' }}> · {status?.device?.shortId || '…'}</span>
                </div>
                <button type="button" disabled={busy} onClick={toggleVisible} className="k-btn py-1.5 px-2.5 rounded-lg text-[11px] flex items-center gap-1.5">
                  <Radar className="w-3.5 h-3.5" />
                  {status?.visibleUntil
                    ? isFr
                      ? `Visible encore ${mmss(visibleLeft)} · Arrêter`
                      : `Visible for ${mmss(visibleLeft)} · Stop`
                    : isFr
                    ? 'Être visible 10 min'
                    : 'Be visible for 10 min'}
                </button>
              </div>
              <div className="text-[10px] font-mono break-all" style={{ color: 'var(--k-fg-subtle)' }}>
                {status?.device?.idText}
              </div>
              {status?.visibleUntil && status.listening && status.listening.length > 0 && (
                <div className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                  {isFr ? 'Adresse à saisir sur l’autre appareil si la découverte échoue : ' : 'Address to type on the other device if discovery fails: '}
                  <span className="font-mono" style={{ color: 'var(--k-fg)' }}>
                    {status.listening.join('   ')}
                  </span>
                </div>
              )}
              {status?.device?.unreadable && (
                <div className="text-[11px]" style={{ color: '#fcd34d' }}>
                  {isFr
                    ? 'L’identité enregistrée de cet appareil n’a pas pu être déchiffrée (coffre système verrouillé ?). Elle est conservée ; une identité temporaire est utilisée en attendant.'
                    : 'The stored identity of this device could not be decrypted (system keystore locked?). It is kept; a temporary identity is used meanwhile.'}
                </div>
              )}
              {status?.device && !status.device.persistent && !status.device.unreadable && (
                <div className="text-[11px]" style={{ color: '#fcd34d' }}>
                  {isFr
                    ? 'Aucun coffre système disponible : l’identité de cet appareil ne sera pas conservée au redémarrage (les appairages seront à refaire).'
                    : 'No system keystore: this device identity will not survive a restart (pairings will need to be redone).'}
                </div>
              )}
            </section>

            {/* share links */}
            {status?.shareOn && (
              <section className="rounded-xl p-3 border space-y-2.5" style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}>
                <div className="text-xs font-medium flex items-center gap-1.5">
                  <Share2 className="w-3.5 h-3.5" style={{ color: 'var(--k-accent)' }} />
                  {isFr ? 'Partager par lien' : 'Share by link'}
                </div>
                <p className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                  {isFr
                    ? 'Le lien marche partout. Une appli Kaona sur le même réseau récupère le fichier en direct, sinon il vient du service de partage. Qui a le lien a le fichier, y compris dans l’historique d’une messagerie. Tant que le partage est ouvert, cet appareil répond sur le réseau local.'
                    : 'The link works anywhere. A Kaona app on the same network fetches the file directly, otherwise it comes from the share service. Whoever has the link has the file, messaging history included. While the share is open, this device answers on the local network.'}
                </p>
                <div className="flex gap-3 flex-wrap items-center text-[11px]">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={localOnly || single} disabled={single} onChange={(e) => setLocalOnly(e.target.checked)} />
                    {isFr ? 'Réseau local seulement (rien sur Internet)' : 'Local network only (nothing on the Internet)'}
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={single} onChange={(e) => setSingle(e.target.checked)} />
                    {isFr ? 'Usage unique' : 'Single use'}
                  </label>
                  <label className="flex items-center gap-1.5" title={isFr ? 'Si la découverte est bloquée sur ce réseau. L’adresse locale de cet appareil sera lisible dans le lien.' : 'If discovery is blocked on this network. This device’s local address will be readable in the link.'}>
                    <input type="checkbox" checked={withAddress} onChange={(e) => setWithAddress(e.target.checked)} />
                    {isFr ? 'Mettre l’adresse de cet appareil dans le lien' : 'Put this device’s address in the link'}
                  </label>
                  <button type="button" disabled={busy} onClick={createLink} className="k-btn py-1.5 px-2.5 rounded-lg text-[11px] flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5" />
                    {isFr ? 'Créer un lien…' : 'Create a link…'}
                  </button>
                </div>
                {madeLink && (
                  <div className="space-y-1">
                    <div className="flex gap-1.5">
                      <input readOnly value={madeLink.url} className="k-input flex-1 rounded-lg px-2 py-1.5 text-[11px] font-mono" spellCheck={false} />
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(madeLink.url).catch(() => {});
                          setLinkCopied(true);
                          setTimeout(() => setLinkCopied(false), 1500);
                        }}
                        className="k-btn py-1 px-2 rounded-lg text-[11px] flex items-center gap-1"
                      >
                        {linkCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {isFr ? 'Copier' : 'Copy'}
                      </button>
                    </div>
                    {madeLink.localOnly && (
                      <div className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                        {madeLink.r2Error === 'too_large'
                          ? isFr
                            ? 'Trop gros pour le service de partage : ce lien ne marche que sur ce réseau, tant que cette appli reste ouverte.'
                            : 'Too large for the share service: this link only works on this network, while this app stays open.'
                          : madeLink.r2Error
                          ? isFr
                            ? 'Le service de partage n’a pas pris le fichier : ce lien ne marche que sur ce réseau, tant que cette appli reste ouverte.'
                            : 'The share service did not take the file: this link only works on this network, while this app stays open.'
                          : isFr
                          ? 'Ce lien ne marche que sur ce réseau, tant que cette appli reste ouverte.'
                          : 'This link only works on this network, while this app stays open.'}
                      </div>
                    )}
                  </div>
                )}
                {shares.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                      {isFr ? 'Mes partages en direct' : 'My direct shares'}
                    </div>
                    {shares.map((sh) => (
                      <div key={sh.key} className="rounded-lg border px-2 py-1 flex items-center gap-2 text-[11px]" style={{ borderColor: 'var(--k-border)' }}>
                        <span className="flex-1 truncate">{sh.name}</span>
                        <span style={{ color: 'var(--k-fg-subtle)' }}>
                          {formatBytes(sh.size)} · {isFr ? `${sh.fetched} récupération(s)` : `${sh.fetched} fetch(es)`} · {timeLeft(Math.max(0, Math.round((sh.expiresAt - now) / 1000)))}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => run(async () => { await api.closeShare(sh.key); await refresh(); })}
                          className="k-btn k-btn--icon-ghost p-1 rounded-lg"
                          title={isFr ? 'Arrêter ce partage en direct' : 'Stop this direct share'}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-1.5">
                  <input
                    value={receiveUrl}
                    onChange={(e) => setReceiveUrl(e.target.value)}
                    placeholder={isFr ? 'J’ai un lien de partage (https://…)' : 'I have a share link (https://…)'}
                    className="k-input flex-1 rounded-lg px-2 py-1.5 text-[11px]"
                    spellCheck={false}
                  />
                  <button type="button" disabled={busy || !receiveUrl.trim()} onClick={receiveFromLink} className="k-btn py-1.5 px-2.5 rounded-lg text-[11px] flex items-center gap-1">
                    <Download className="w-3 h-3" />
                    {isFr ? 'Récupérer' : 'Fetch'}
                  </button>
                </div>
              </section>
            )}

            {/* pairing */}
            <section className="rounded-xl p-3 border space-y-2.5" style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}>
              <div className="text-xs font-medium">{isFr ? 'Appairer un appareil (une seule fois)' : 'Pair a device (once)'}</div>
              {!pairPanel ? (
                <div className="flex gap-2 flex-wrap">
                  <button type="button" disabled={busy} onClick={() => startPairing('qr')} className="k-btn py-1.5 px-2.5 rounded-lg text-[11px] flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5" />
                    {isFr ? 'Afficher un QR / lien d’appairage' : 'Show a pairing QR / link'}
                  </button>
                  <button type="button" disabled={busy} onClick={() => startPairing('code')} className="k-btn py-1.5 px-2.5 rounded-lg text-[11px] flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" />
                    {isFr ? 'Attendre un appairage par code' : 'Wait for a code pairing'}
                  </button>
                </div>
              ) : (
                <div className="flex gap-3 items-start flex-wrap">
                  {pairPanel.mode === 'qr' ? (
                    <>
                      <img src={pairPanel.qr} alt="kaona-lan pairing QR" className="w-40 h-40 rounded-lg bg-white p-1" />
                      <div className="flex-1 min-w-[220px] space-y-1.5 text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                        <p>
                          {isFr
                            ? 'Sur un autre PC : copiez ce lien et collez-le dans Kaona Files, rubrique « J’ai un lien d’appairage ». L’app mobile Kaona scannera ce QR.'
                            : 'On another PC: copy this link and paste it in Kaona Files under “I have a pairing link”. The Kaona mobile app will scan this QR.'}
                        </p>
                        <p>
                          {isFr ? 'Valable une seule fois, ' : 'Single use, '}
                          {mmss(pairLeft)}
                          {isFr ? ' restantes. Ne le partagez pas : il est retiré du presse-papiers à la fin.' : ' left. Do not share it: it is removed from the clipboard at the end.'}
                        </p>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              api.copyPairLink().catch(() => {});
                              setCopied(true);
                              setTimeout(() => setCopied(false), 1500);
                            }}
                            className="k-btn py-1 px-2 rounded-lg text-[11px] flex items-center gap-1"
                          >
                            {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            {isFr ? 'Copier le lien' : 'Copy link'}
                          </button>
                          <button type="button" onClick={cancelPairing} className="k-btn-ghost py-1 px-2 rounded-lg text-[11px]">
                            {isFr ? 'Annuler' : 'Cancel'}
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-1.5 text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                      <p>
                        {isFr
                          ? 'Sur l’autre PC, choisissez « Se connecter par code » et saisissez une de ces adresses. Un code à 6 chiffres s’affichera sur les deux écrans : comparez-les avant d’accepter.'
                          : 'On the other PC, choose “Connect by code” and type one of these addresses. A 6-digit code will show on both screens: compare them before accepting.'}
                      </p>
                      <div className="font-mono text-xs" style={{ color: 'var(--k-fg)' }}>
                        {pairPanel.addresses.join('   ')}
                      </div>
                      <p>
                        {mmss(pairLeft)} {isFr ? 'restantes.' : 'left.'}{' '}
                        <button type="button" onClick={cancelPairing} className="underline">
                          {isFr ? 'Annuler' : 'Cancel'}
                        </button>
                      </p>
                    </div>
                  )}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <div className="flex gap-1.5">
                  <input
                    value={pasteUri}
                    onChange={(e) => setPasteUri(e.target.value)}
                    placeholder={isFr ? 'J’ai un lien d’appairage (kaona-lan://…)' : 'I have a pairing link (kaona-lan://…)'}
                    className="k-input flex-1 rounded-lg px-2 py-1.5 text-[11px]"
                    spellCheck={false}
                  />
                  <button type="button" disabled={busy || !pasteUri.trim()} onClick={pairFromLink} className="k-btn py-1.5 px-2.5 rounded-lg text-[11px]">
                    {isFr ? 'Appairer' : 'Pair'}
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    value={codeAddress}
                    onChange={(e) => setCodeAddress(e.target.value)}
                    placeholder={isFr ? 'Se connecter par code à 192.168.x.x:port' : 'Connect by code to 192.168.x.x:port'}
                    className="k-input flex-1 rounded-lg px-2 py-1.5 text-[11px]"
                    spellCheck={false}
                  />
                  <button type="button" disabled={busy || !codeAddress.trim()} onClick={pairByCode} className="k-btn py-1.5 px-2.5 rounded-lg text-[11px]">
                    {isFr ? 'Connecter' : 'Connect'}
                  </button>
                </div>
              </div>
            </section>

            {/* peers */}
            <section className="rounded-xl p-3 border space-y-2" style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}>
              <div className="text-xs font-medium flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--k-accent)' }} />
                {isFr ? 'Appareils appairés' : 'Paired devices'}
              </div>
              {peers.length > 0 && (
                <input
                  value={sendAddress}
                  onChange={(e) => setSendAddress(e.target.value)}
                  placeholder={
                    isFr
                      ? 'Adresse de l’appareil si introuvable (192.168.x.x:port), facultatif'
                      : 'Device address if not found (192.168.x.x:port), optional'
                  }
                  className="k-input w-full rounded-lg px-2 py-1.5 text-[11px]"
                  spellCheck={false}
                />
              )}
              {peers.length === 0 ? (
                <div className="text-[11px]" style={{ color: 'var(--k-fg-subtle)' }}>
                  {isFr ? 'Aucun appareil appairé pour l’instant.' : 'No paired device yet.'}
                </div>
              ) : (
                peers.map((p) => (
                  <div key={p.id} className="rounded-lg border p-2 flex items-center gap-2 flex-wrap" style={{ borderColor: 'var(--k-border)' }}>
                    <div className="flex-1 min-w-[160px]">
                      {renaming?.id === p.id ? (
                        <input
                          autoFocus
                          value={renaming.value}
                          maxLength={60}
                          onChange={(e) => setRenaming({ id: p.id, value: e.target.value })}
                          onKeyDown={async (e) => {
                            if (e.key === 'Enter') {
                              await api.rename(p.id, renaming.value);
                              setRenaming(null);
                              refresh();
                            } else if (e.key === 'Escape') setRenaming(null);
                          }}
                          className="k-input rounded px-1.5 py-0.5 text-xs w-full"
                        />
                      ) : (
                        <div className="text-xs font-medium truncate">{p.nickname}</div>
                      )}
                      <div className="text-[10px]" style={{ color: 'var(--k-fg-subtle)' }}>
                        {p.shortId}
                        {p.autoAccept.enabled ? (isFr ? ' · acceptation automatique' : ' · auto-accept') : ''}
                      </div>
                    </div>
                    <button type="button" disabled={busy} onClick={() => send(p, 'files')} className="k-btn py-1 px-2 rounded-lg text-[11px] flex items-center gap-1">
                      <FileUp className="w-3 h-3" />
                      {isFr ? 'Fichiers' : 'Files'}
                    </button>
                    <button type="button" disabled={busy} onClick={() => send(p, 'folder')} className="k-btn py-1 px-2 rounded-lg text-[11px] flex items-center gap-1">
                      <FolderUp className="w-3 h-3" />
                      {isFr ? 'Dossier' : 'Folder'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run(async () => { await api.setAutoAccept(p.id, !p.autoAccept.enabled); await refresh(); })}
                      className="k-btn-ghost py-1 px-2 rounded-lg text-[10.5px]"
                      title={isFr ? 'Accepter automatiquement de cet appareil vers un dossier' : 'Auto-accept from this device into a folder'}
                    >
                      {p.autoAccept.enabled ? (isFr ? 'Auto : oui' : 'Auto: on') : isFr ? 'Auto : non' : 'Auto: off'}
                    </button>
                    <button type="button" onClick={() => setRenaming({ id: p.id, value: p.nickname })} className="k-btn k-btn--icon-ghost p-1 rounded-lg" title={isFr ? 'Renommer' : 'Rename'}>
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run(async () => { await api.revoke(p.id); await refresh(); })}
                      className="k-btn k-btn--icon-ghost p-1 rounded-lg"
                      title={isFr ? 'Révoquer' : 'Revoke'}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))
              )}
            </section>

            {progress && (
              <div className="space-y-1">
                <div className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                  {progress.label} · {formatBytes(progress.done)} / {formatBytes(progress.total)}
                </div>
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--k-surface-2)' }}>
                  <div className="h-full" style={{ width: `${progress.total ? Math.min(100, (progress.done / progress.total) * 100) : 0}%`, background: 'var(--k-accent)' }} />
                </div>
              </div>
            )}

            {message && (
              <div className="text-[11px] flex items-center gap-2" style={{ color: message.tone === 'ok' ? '#6ee7b7' : '#fca5a5' }}>
                {message.tone === 'error' && <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
                <span>{message.text}</span>
                {message.openDir && (
                  <button type="button" onClick={() => api.openReceived(message.openDir!)} className="k-btn py-0.5 px-2 rounded-lg text-[11px] flex items-center gap-1">
                    <FolderOpen className="w-3 h-3" />
                    {isFr ? 'Ouvrir le dossier' : 'Open folder'}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
