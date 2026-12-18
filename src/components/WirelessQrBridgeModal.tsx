import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Smartphone,
  Wifi,
  PenTool,
  Camera,
  Sliders,
  X,
  Copy,
  Check,
  RefreshCw,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { QrBridgeEventPayload, QrBridgeServerInfo } from '../types/pdf';
import { useI18n } from '../i18n/I18nContext';
import { KaonaSelect } from './KaonaSelect';

interface WirelessQrBridgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onReceiveSignature: (dataUrl: string, inkColor: string, saveToVault: boolean) => void;
  onReceiveScanPhoto: (dataUrl: string, scanTarget: 'scan-modal' | 'append-page') => void;
  onRemoteNavigate: (direction: 'prev' | 'next') => void;
  onReceiveQuickNote: (noteText: string) => void;
}

interface ActivityEntry {
  id: string;
  time: string;
  label: string;
}

export const WirelessQrBridgeModal: React.FC<WirelessQrBridgeModalProps> = ({
  isOpen,
  onClose,
  onReceiveSignature,
  onReceiveScanPhoto,
  onRemoteNavigate,
  onReceiveQuickNote,
}) => {
  const { language } = useI18n();
  const isFr = language === 'fr';

  const [serverInfo, setServerInfo] = useState<QrBridgeServerInfo | null>(null);
  const [selectedUrl, setSelectedUrl] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [phoneConnected, setPhoneConnected] = useState(false);
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const [endedReason, setEndedReason] = useState<string | null>(null);
  // A signature received from the network waits here until the user places it. The phone
  // can only ask for the vault; the box stays unchecked until the user ticks it on the PC.
  const [pendingSig, setPendingSig] = useState<{
    dataUrl: string;
    inkColor: string;
    saveToVault: boolean;
    askedToSave: boolean;
  } | null>(null);

  const startSession = async () => {
    setIsLoading(true);
    setPhoneConnected(false);
    setPendingSig(null);
    setEndedReason(null);
    try {
      if (window.kaonaDesktop?.startQrBridge) {
        const info = await window.kaonaDesktop.startQrBridge();
        setServerInfo(info);
        if (info.ok && info.primaryUrl) {
          setSelectedUrl(info.primaryUrl);
        }
      } else {
        setServerInfo({
          ok: false,
          error: isFr
            ? 'Le serveur Wi-Fi local nécessite l’application de bureau Kaona Files.'
            : 'Local Wi-Fi server requires the Kaona Files desktop app.',
        });
      }
    } catch (err) {
      setServerInfo({
        ok: false,
        error: err instanceof Error ? err.message : 'Server error',
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    startSession();
    return () => {
      window.kaonaDesktop?.stopQrBridge?.().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!selectedUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(selectedUrl, {
      width: 280,
      margin: 2,
      color: { dark: '#09090b', light: '#ffffff' },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [selectedUrl]);

  useEffect(() => {
    if (!isOpen || !window.kaonaDesktop?.onQrBridgeEvent) return;
    const unsub = window.kaonaDesktop.onQrBridgeEvent((ev: QrBridgeEventPayload) => {
      const time = new Date(ev.timestamp || Date.now()).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const pushLog = (label: string) =>
        setActivities((prev) => [
          { id: `${Date.now()}_${Math.random()}`, time, label },
          ...prev.slice(0, 7),
        ]);

      if (ev.kind === 'session-ended') {
        // The PC ended the session by itself (timeout, idle, abuse)
        setPhoneConnected(false);
        setEndedReason(ev.reason || 'ended');
        setSelectedUrl('');
        pushLog(isFr ? 'Session terminée automatiquement' : 'Session ended automatically');
      } else if (ev.kind === 'connected') {
        setPhoneConnected(true);
        pushLog(isFr ? 'Smartphone connecté en Wi-Fi local' : 'Smartphone connected over local Wi-Fi');
      } else if (ev.kind === 'signature' && ev.dataUrl) {
        setPhoneConnected(true);
        const received = { dataUrl: ev.dataUrl, inkColor: ev.inkColor || '#09090b', saveToVault: false, askedToSave: Boolean(ev.saveToVault) };
        // The first one stays on screen: a later message must not swap the image under the cursor.
        setPendingSig((current) => current ?? received);
        pushLog(
          isFr
            ? 'Signature tactile reçue : à valider'
            : 'Touch signature received: awaiting your approval'
        );
      } else if (ev.kind === 'scan-photo' && ev.dataUrl) {
        setPhoneConnected(true);
        onReceiveScanPhoto(ev.dataUrl, ev.scanTarget || 'scan-modal');
        pushLog(
          isFr
            ? 'Photo A4 smartphone transférée vers Kaona Files'
            : 'Smartphone A4 photo transferred to Kaona Files'
        );
      } else if (ev.kind === 'remote-nav' && ev.direction) {
        setPhoneConnected(true);
        onRemoteNavigate(ev.direction);
        pushLog(
          ev.direction === 'prev'
            ? isFr
              ? 'Télécommande : Page précédente'
              : 'Remote: Previous page'
            : isFr
            ? 'Télécommande : Page suivante'
            : 'Remote: Next page'
        );
      } else if (ev.kind === 'quick-note' && ev.noteText) {
        setPhoneConnected(true);
        onReceiveQuickNote(ev.noteText);
        pushLog(
          isFr
            ? `Note rapide reçue : « ${ev.noteText.slice(0, 32)} »`
            : `Quick note placed: "${ev.noteText.slice(0, 32)}"`
        );
      }
    });
    return unsub;
  }, [
    isOpen,
    isFr,
    onReceiveScanPhoto,
    onRemoteNavigate,
    onReceiveQuickNote,
  ]);

  if (!isOpen) return null;

  const placePendingSignature = () => {
    if (!pendingSig) return;
    onReceiveSignature(pendingSig.dataUrl, pendingSig.inkColor, pendingSig.saveToVault);
    setPendingSig(null);
  };

  const handleClose = () => {
    setPendingSig(null);
    window.kaonaDesktop?.stopQrBridge?.().catch(() => {});
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[125] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-fade-in"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border overflow-hidden shadow-2xl"
        style={{
          background: 'var(--k-bg-raised)',
          borderColor: 'var(--k-border-strong)',
          color: 'var(--k-fg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4 border-b"
          style={{ borderColor: 'var(--k-border)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center border"
              style={{
                background: 'var(--k-surface-2)',
                borderColor: 'var(--k-border-strong)',
                color: 'var(--k-accent)',
              }}
            >
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold tracking-tight">
                  {isFr
                    ? 'Pont Smartphone Sans-Fil par Code QR'
                    : 'Wireless Smartphone QR Bridge'}
                </h2>
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium border"
                  style={{
                    background: phoneConnected
                      ? 'rgba(16, 185, 129, 0.14)'
                      : 'var(--k-surface-2)',
                    borderColor: phoneConnected
                      ? 'rgba(16, 185, 129, 0.35)'
                      : 'var(--k-border)',
                    color: phoneConnected ? '#6ee7b7' : 'var(--k-fg-muted)',
                  }}
                >
                  <Wifi className="w-2.5 h-2.5" />
                  {phoneConnected
                    ? isFr
                      ? 'Mobile connecté'
                      : 'Phone connected'
                    : isFr
                    ? 'En attente de scan Wi-Fi'
                    : 'Waiting on local Wi-Fi'}
                </span>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                {isFr
                  ? '100 % réseau local Wi-Fi entre votre PC et votre téléphone — aucun serveur cloud externe.'
                  : '100% direct local Wi-Fi between your PC and phone — zero external cloud.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="k-btn k-btn--icon-ghost w-8 h-8 rounded-lg flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {pendingSig && (
          <div
            className="mx-5 mt-5 rounded-xl p-3 border flex flex-wrap items-center gap-3"
            style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border-strong)' }}
          >
            <img
              src={pendingSig.dataUrl}
              alt={isFr ? 'Signature reçue' : 'Received signature'}
              className="h-16 w-40 object-contain rounded-lg bg-white"
            />
            <div className="flex-1 min-w-[12rem] text-xs space-y-1">
              <div className="font-medium">
                {isFr ? 'Signature reçue du téléphone. La poser ?' : 'Signature received from the phone. Place it?'}
              </div>
              {pendingSig.askedToSave && (
                <label className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                  <input
                    type="checkbox"
                    checked={pendingSig.saveToVault}
                    onChange={(e) => setPendingSig({ ...pendingSig, saveToVault: e.target.checked })}
                  />
                  {isFr ? 'Enregistrer aussi dans le coffre de signatures' : 'Also save to the signature vault'}
                </label>
              )}
            </div>
            <button type="button" onClick={() => setPendingSig(null)} className="k-btn-ghost py-1.5 px-3 rounded-lg text-xs">
              {isFr ? 'Refuser' : 'Reject'}
            </button>
            <button type="button" onClick={placePendingSignature} className="k-btn py-1.5 px-3 rounded-lg text-xs">
              {isFr ? 'Poser' : 'Place'}
            </button>
          </div>
        )}

        {/* Body */}
        <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Left Column: QR Code */}
          <div className="md:col-span-5 flex flex-col items-center justify-center">
            {endedReason ? (
              <div
                className="w-full rounded-xl p-4 border text-xs flex flex-col items-start gap-2"
                style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
              >
                <span>
                  {endedReason === 'pair-timeout'
                    ? isFr
                      ? 'Aucun téléphone ne s’est connecté dans les 5 minutes : la session est fermée.'
                      : 'No phone connected within 5 minutes: the session is closed.'
                    : endedReason === 'too-many-invalid'
                    ? isFr
                      ? 'Trop de messages invalides reçus : la session a été fermée par sécurité.'
                      : 'Too many invalid messages: the session was closed for safety.'
                    : isFr
                    ? 'La session a expiré et a été fermée.'
                    : 'The session expired and was closed.'}
                </span>
                <button
                  type="button"
                  onClick={startSession}
                  className="k-btn py-1.5 px-2.5 rounded-lg text-[11px] flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3 h-3" />
                  {isFr ? 'Nouveau code QR' : 'New QR code'}
                </button>
              </div>
            ) : serverInfo && !serverInfo.ok ? (
              <div
                className="w-full rounded-xl p-4 border text-xs flex items-start gap-2"
                style={{
                  background: 'rgba(239,68,68,0.08)',
                  borderColor: 'rgba(239,68,68,0.28)',
                  color: '#fca5a5',
                }}
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{serverInfo.error}</span>
              </div>
            ) : (
              <>
                <div className="rounded-2xl bg-white p-3 shadow-xl border border-white/20">
                  {qrDataUrl && !isLoading ? (
                    <img
                      src={qrDataUrl}
                      alt="Kaona Smartphone QR Bridge"
                      className="w-52 h-52 block"
                    />
                  ) : (
                    <div className="w-52 h-52 flex items-center justify-center text-xs text-zinc-500">
                      {isFr ? 'Génération du code QR…' : 'Generating QR…'}
                    </div>
                  )}
                </div>

                {/* Network adapter selector if multiple LAN IPs exist */}
                {serverInfo?.interfaces && serverInfo.interfaces.length > 1 && (
                  <div className="w-full mt-3">
                    <label
                      className="block text-[10px] mb-1"
                      style={{ color: 'var(--k-fg-muted)' }}
                    >
                      {isFr ? 'Interface réseau du PC :' : 'PC Network Interface:'}
                    </label>
                    <KaonaSelect
                      value={selectedUrl}
                      onChange={(e) => setSelectedUrl(e.target.value)}
                      className="k-input w-full rounded-lg px-2.5 py-1.5 text-[11px]"
                    >
                      {serverInfo.interfaces.map((iface) => (
                        <option key={iface.url} value={iface.url}>
                          {iface.name} ({iface.ip})
                        </option>
                      ))}
                    </KaonaSelect>
                  </div>
                )}

                {selectedUrl && (
                  <div className="w-full mt-2.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(selectedUrl).catch(() => {});
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1600);
                      }}
                      className="k-btn flex-1 py-1.5 px-2.5 rounded-lg text-[11px] flex items-center justify-center gap-1.5"
                    >
                      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copied
                        ? isFr
                          ? 'Lien copié'
                          : 'Copied'
                        : isFr
                        ? 'Copier l’URL locale'
                        : 'Copy LAN URL'}
                    </button>
                    <button
                      type="button"
                      onClick={startSession}
                      title={isFr ? 'Régénérer un jeton de session neuf' : 'Regenerate session token'}
                      className="k-btn k-btn--icon p-1.5 rounded-lg"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right Column: 3 Capabilities + Live Feed */}
          <div className="md:col-span-7 flex flex-col justify-between space-y-4">
            <div className="space-y-2.5">
              <div className="text-xs font-semibold">
                {isFr
                  ? 'Scannez avec l’appareil photo de votre téléphone (même Wi-Fi) :'
                  : 'Scan with your phone camera (same Wi-Fi network):'}
              </div>

              <div
                className="rounded-xl p-2.5 border flex items-start gap-2.5"
                style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
              >
                <PenTool className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--k-accent)' }} />
                <div>
                  <div className="text-xs font-medium">
                    {isFr ? '1. Pavé de Signature Tactile' : '1. Live Touch Signature Pad'}
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                    {isFr
                      ? 'Signez au doigt ou au stylet sur votre écran mobile : la signature détourée arrive immédiatement sur la page PDF active.'
                      : 'Sign with your finger or stylus on mobile: cropped transparent ink lands right on the active PDF page.'}
                  </div>
                </div>
              </div>

              <div
                className="rounded-xl p-2.5 border flex items-start gap-2.5"
                style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
              >
                <Camera className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--k-accent)' }} />
                <div>
                  <div className="text-xs font-medium">
                    {isFr ? '2. Scanner Photo A4 Sans Câble' : '2. Cordless Rear-Camera A4 Scanner'}
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                    {isFr
                      ? 'Photographiez un justificatif ou contrat papier et envoyez-le directement dans l’atelier de redressement A4.'
                      : 'Snap a paper document and beam it straight into Kaona Files’s 4-corner A4 scan studio.'}
                  </div>
                </div>
              </div>

              <div
                className="rounded-xl p-2.5 border flex items-start gap-2.5"
                style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
              >
                <Sliders className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--k-accent)' }} />
                <div>
                  <div className="text-xs font-medium">
                    {isFr ? '3. Télécommande & Mentions Rapides' : '3. Presentation Remote & Quick Notes'}
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                    {isFr
                      ? 'Changez de page à distance et envoyez une note texte directement sur le document.'
                      : 'Flip PDF pages remotely and send quick text notes onto the active page.'}
                  </div>
                </div>
              </div>
            </div>

            <p className="text-[11px]" style={{ color: 'var(--k-fg-subtle)' }}>
              {isFr
                ? 'Lien navigateur : protégé contre l’écoute, pas contre un réseau malveillant. À utiliser sur un Wi-Fi de confiance.'
                : 'Browser link: protected against eavesdropping, not against a hostile network. Use it on a Wi-Fi you trust.'}
            </p>

            {/* Live Events Feed */}
            <div
              className="rounded-xl p-3 border space-y-1.5"
              style={{ background: 'var(--k-bg-elevated)', borderColor: 'var(--k-border)' }}
            >
              <div className="flex items-center justify-between text-[10.5px] font-medium">
                <span style={{ color: 'var(--k-fg-muted)' }}>
                  {isFr ? 'Journal en direct de la session' : 'Live session feed'}
                </span>
                <span
                  className="inline-flex items-center gap-1 text-[10px]"
                  style={{ color: 'var(--k-fg-subtle)' }}
                >
                  <ShieldCheck className="w-3 h-3" />
                  {isFr ? 'Lien navigateur, éphémère' : 'Browser link, short-lived'}
                </span>
              </div>

              {activities.length === 0 ? (
                <div className="text-[11px] py-1.5" style={{ color: 'var(--k-fg-subtle)' }}>
                  {isFr
                    ? 'En attente du smartphone… Le lien expire au bout de 5 minutes, ne sert qu’au premier téléphone connecté et se coupe à la fermeture de cette fenêtre.'
                    : 'Waiting for the phone… The link expires after 5 minutes, only serves the first phone that connects, and stops when you close this window.'}
                </div>
              ) : (
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {activities.map((act) => (
                    <div key={act.id} className="flex items-center gap-2 text-[11px]">
                      <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-400" />
                      <span
                        className="tabular-nums text-[10px] shrink-0"
                        style={{ color: 'var(--k-fg-subtle)' }}
                      >
                        {act.time}
                      </span>
                      <span className="truncate">{act.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Honest label */}
            <p className="text-[10.5px] leading-snug" style={{ color: 'var(--k-fg-subtle)' }}>
              {isFr
                ? 'Lien navigateur, protégé contre l’écoute passive du Wi-Fi mais pas contre un appareil malveillant actif sur le même réseau. Utilisez-le sur un réseau de confiance (maison, bureau), pas sur un Wi-Fi public.'
                : 'Browser link, protected against passive Wi-Fi eavesdropping but not against an active malicious device on the same network. Use it on a trusted network (home, office), not on public Wi-Fi.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
