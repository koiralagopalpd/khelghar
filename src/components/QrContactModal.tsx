import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { QrCode, ScanLine, X, Download, Share2, Upload, UserPlus, Check, Copy } from 'lucide-react';
import type { UserProfile } from '../types/game';
import { findUserByUsername, sendFriendRequest } from '../lib/cloudflareService';
import { triggerHaptic } from '../lib/haptics';

type Props = {
  open: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  initialTab?: 'my_qr' | 'scan';
  onFriendAdded?: (friend: UserProfile) => void;
};

function extractUsernameFromQr(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    const param = parsed.searchParams.get('addFriend') || parsed.searchParams.get('u') || parsed.searchParams.get('username');
    if (param) {
      const cleaned = param.trim().replace(/^@/, '');
      if (/^[a-zA-Z0-9_]{3,24}$/.test(cleaned)) return cleaned.toLowerCase();
    }
    const seg = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/').pop() || '';
    if (parsed.protocol === 'gchautari:' && parsed.hostname === 'add' && /^[a-zA-Z0-9_]{3,24}$/.test(seg)) {
      return seg.toLowerCase();
    }
  } catch {}
  const plain = value.replace(/^@/, '');
  if (/^[a-zA-Z0-9_]{3,24}$/.test(plain)) return plain.toLowerCase();
  return null;
}

export const QrContactModal: React.FC<Props> = ({ open, onClose, currentUser, initialTab = 'my_qr', onFriendAdded }) => {
  const [tab, setTab] = useState<'my_qr' | 'scan'>(initialTab);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [scanError, setScanError] = useState('');
  const [foundUser, setFoundUser] = useState<UserProfile | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [requestStatus, setRequestStatus] = useState('');
  const [sending, setSending] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const shareUrl = `https://khelghar-b8z.pages.dev/?addFriend=${encodeURIComponent(currentUser.username)}`;

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setFoundUser(null);
    setRequestStatus('');
    setScanError('');
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    void QRCode.toDataURL(shareUrl, {
      width: 340,
      margin: 2,
      color: { dark: '#0B131E', light: '#FFFFFF' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [open, shareUrl]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const lookupDecoded = async (raw: string) => {
    const uname = extractUsernameFromQr(raw);
    if (!uname) {
      setScanError('यो QR कोड G CHAUTARI को मान्य साथी कोड होइन।');
      return;
    }
    if (uname === currentUser.usernameLower) {
      setScanError('यो तपाईंको आफ्नै QR कोड हो।');
      return;
    }
    triggerHaptic('success');
    stopCamera();
    setScanError('');
    try {
      const profile = await findUserByUsername(uname);
      if (!profile) {
        setScanError(`@${uname} प्रयोगकर्ता भेटिएन।`);
        return;
      }
      setFoundUser(profile);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : 'प्रयोगकर्ता खोज्न सकिएन।');
    }
  };

  useEffect(() => {
    if (!open || tab !== 'scan' || foundUser) {
      stopCamera();
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    const detector = typeof (window as any).BarcodeDetector === 'function'
      ? new (window as any).BarcodeDetector({ formats: ['qr_code'] })
      : null;

    const start = async () => {
      setScanError('');
      if (!navigator.mediaDevices?.getUserMedia) {
        setScanError('क्यामेरा स्क्यान उपलब्ध छैन। तलको "फोटोबाट QR छान्नुहोस्" प्रयोग गर्नुहोस्।');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 720 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        timer = setInterval(async () => {
          const vid = videoRef.current;
          if (!vid || vid.readyState < 2 || cancelled) return;
          try {
            if (detector) {
              const codes = await detector.detect(vid);
              if (Array.isArray(codes) && codes[0]?.rawValue) {
                void lookupDecoded(String(codes[0].rawValue));
                return;
              }
            }
            if (!canvasRef.current) canvasRef.current = document.createElement('canvas');
            const canvas = canvasRef.current;
            const w = Math.min(480, vid.videoWidth || 320);
            const h = Math.min(480, vid.videoHeight || 320);
            if (!w || !h) return;
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.drawImage(vid, 0, 0, w, h);
            const imgData = ctx.getImageData(0, 0, w, h);
            const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
            if (decoded?.data) {
              void lookupDecoded(decoded.data);
            }
          } catch {}
        }, 250);
      } catch {
        if (!cancelled) {
          setScanError('क्यामेरा अनुमति खुलेन। ग्यालरीको QR फोटो छान्नुहोस् वा Username टाइप गर्नुहोस्।');
        }
      }
    };

    void start();
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      stopCamera();
    };
  }, [open, tab, foundUser]);

  const handleImageFile = (file: File | undefined) => {
    if (!file) return;
    setScanError('');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 900 / Math.max(img.width, img.height, 1));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imgData.data, canvas.width, canvas.height);
        if (decoded?.data) {
          void lookupDecoded(decoded.data);
        } else {
          setScanError('यो फोटोमा स्पष्ट QR कोड फेला परेन।');
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleAddFriend = async () => {
    if (!foundUser || sending) return;
    setSending(true);
    setRequestStatus('');
    try {
      await sendFriendRequest(currentUser, foundUser);
      triggerHaptic('success');
      setRequestStatus(`✓ ${foundUser.displayName} लाई साथी अनुरोध पठाइयो!`);
      onFriendAdded?.(foundUser);
    } catch (e) {
      setRequestStatus(e instanceof Error ? e.message : 'अनुरोध पठाउन सकिएन।');
    } finally {
      setSending(false);
    }
  };

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[15700] flex items-end justify-center bg-black/80 sm:items-center sm:p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="animate-sheet-up flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-emerald-400/25 bg-[#121B26] text-white shadow-2xl sm:rounded-3xl">
        <header className="flex items-center justify-between border-b border-white/10 bg-[#162130] px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <QrCode className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-bold">QR मार्फत साथी थप्नुहोस्</h2>
              <p className="text-[11px] text-slate-400">स्क्यान वा सेयर गरेर तुरुन्त जोडिनुहोस्</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-slate-300 hover:bg-white/10"
            aria-label="बन्द गर्नुहोस्"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex border-b border-white/10 bg-[#0E1621] p-1.5">
          <button
            type="button"
            onClick={() => setTab('my_qr')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
              tab === 'my_qr' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <QrCode className="h-4 w-4" /> मेरो QR कार्ड
          </button>
          <button
            type="button"
            onClick={() => {
              setFoundUser(null);
              setRequestStatus('');
              setTab('scan');
            }}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
              tab === 'scan' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <ScanLine className="h-4 w-4" /> QR स्क्यान गर्नुहोस्
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {tab === 'my_qr' ? (
            <div className="flex flex-col items-center text-center">
              <div className="w-full max-w-[300px] rounded-3xl border border-emerald-400/25 bg-gradient-to-b from-[#162736] to-[#0E1621] p-5 shadow-xl">
                <div className="mb-3 flex items-center justify-center gap-2">
                  <div
                    className="flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold text-white"
                    style={{ backgroundColor: currentUser.avatarColor || '#059669' }}
                  >
                    {currentUser.displayName.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="text-left">
                    <div className="text-sm font-bold text-white">{currentUser.displayName}</div>
                    <div className="text-xs text-emerald-300">@{currentUser.username}</div>
                  </div>
                </div>
                <div className="mx-auto flex aspect-square w-56 items-center justify-center overflow-hidden rounded-2xl bg-white p-2.5 shadow-inner">
                  {qrDataUrl ? (
                    <img src={qrDataUrl} alt="My QR Code" className="h-full w-full object-contain" />
                  ) : (
                    <span className="text-xs text-slate-500">तयार हुँदैछ…</span>
                  )}
                </div>
                <p className="mt-3 text-[11px] text-slate-400">साथीको G CHAUTARI वा फोन क्यामेराबाट स्क्यान गर्नुहोस्</p>
              </div>

              <div className="mt-4 grid w-full max-w-[300px] grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!qrDataUrl) return;
                    const a = document.createElement('a');
                    a.href = qrDataUrl;
                    a.download = `gchautari-${currentUser.username}-qr.png`;
                    a.click();
                  }}
                  className="flex items-center justify-center gap-1 rounded-xl border border-white/10 bg-white/5 py-2.5 text-xs font-semibold text-slate-100 hover:bg-white/10"
                >
                  <Download className="h-3.5 w-3.5" /> सेभ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(shareUrl).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    });
                  }}
                  className="flex items-center justify-center gap-1 rounded-xl border border-white/10 bg-white/5 py-2.5 text-xs font-semibold text-slate-100 hover:bg-white/10"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'कपी भयो' : 'लिंक'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (navigator.share) {
                      void navigator.share({ title: 'G CHAUTARI साथी लिंक', text: `@${currentUser.username} लाई G CHAUTARI मा थप्नुहोस्`, url: shareUrl }).catch(() => {});
                    } else {
                      void navigator.clipboard?.writeText(shareUrl);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    }
                  }}
                  className="flex items-center justify-center gap-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  <Share2 className="h-3.5 w-3.5" /> सेयर
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {!foundUser ? (
                <>
                  <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-emerald-400/30 bg-black">
                    <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="h-48 w-48 rounded-2xl border-2 border-emerald-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
                    </div>
                  </div>
                  {scanError && (
                    <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                      {scanError}
                    </div>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImageFile(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-semibold text-slate-100 hover:bg-white/10"
                  >
                    <Upload className="h-4 w-4 text-emerald-400" /> ग्यालरीको QR फोटोबाट स्क्यान गर्नुहोस्
                  </button>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={manualInput}
                      onChange={(e) => setManualInput(e.target.value)}
                      placeholder="वा @username / लिंक पेस्ट गर्नुहोस्"
                      className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0E1621] px-3 py-2 text-xs text-white placeholder:text-slate-500"
                    />
                    <button
                      type="button"
                      onClick={() => void lookupDecoded(manualInput)}
                      className="shrink-0 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white"
                    >
                      खोज्नुहोस्
                    </button>
                  </div>
                </>
              ) : (
                <div className="rounded-2xl border border-emerald-400/30 bg-[#152230] p-4 text-center">
                  <div
                    className="mx-auto flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold text-white"
                    style={{ backgroundColor: foundUser.avatarColor || '#059669' }}
                  >
                    {foundUser.displayName.slice(0, 1).toUpperCase()}
                  </div>
                  <h3 className="mt-3 text-base font-bold text-white">{foundUser.displayName}</h3>
                  <p className="text-xs text-emerald-300">@{foundUser.username}</p>

                  {requestStatus && (
                    <p className="mt-3 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">{requestStatus}</p>
                  )}

                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setFoundUser(null);
                        setRequestStatus('');
                      }}
                      className="flex-1 rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-semibold text-slate-200"
                    >
                      फेरि स्क्यान
                    </button>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => void handleAddFriend()}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white disabled:opacity-40"
                    >
                      <UserPlus className="h-4 w-4" /> {sending ? 'पठाउँदैछ…' : 'साथी थप्नुहोस्'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>,
    document.body
  );
};
