import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Browser } from '@capacitor/browser';
import { Download, ExternalLink, RefreshCw, ShieldAlert, Sparkles, X } from 'lucide-react';
import { apiUrl, isNativePlatform } from '../lib/cloudflareAuth';
import { triggerHaptic } from '../lib/haptics';

type UpdateManifest = {
  available: boolean;
  versionCode?: number;
  versionName?: string;
  channel?: string;
  signingSha256?: string;
  downloadUrl?: string;
  notes?: string;
  updatedAt?: string;
};

type DownloadStatus = {
  state: 'idle' | 'downloading' | 'ready' | 'installing' | 'error';
  progress: number;
  error: string;
};

type AndroidUpdaterBridge = {
  getAppVersionCode?: () => number;
  getAppVersionName?: () => string;
  getSigningSha256?: () => string;
  canRequestPackageInstalls?: () => boolean;
  openUnknownAppSourcesSettings?: () => void;
  startApkUpdate?: (downloadUrl: string) => void;
  getApkUpdateStatus?: () => string;
  installDownloadedApk?: () => boolean;
};

const SNOOZE_KEY = 'gchautari.update.snooze';
const SNOOZE_MS = 12 * 60 * 60 * 1000;

function getBridge(): AndroidUpdaterBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { GChautariAndroid?: AndroidUpdaterBridge }).GChautariAndroid || null;
}

export const AppUpdateChecker: React.FC = () => {
  const [modalOpen, setModalOpen] = useState(false);
  const [manifest, setManifest] = useState<UpdateManifest | null>(null);
  const [currentVersionName, setCurrentVersionName] = useState('1.0.0');
  const [currentVersionCode, setCurrentVersionCode] = useState(0);
  const [signatureMismatch, setSignatureMismatch] = useState(false);
  const [installAllowed, setInstallAllowed] = useState(true);
  const [dlStatus, setDlStatus] = useState<DownloadStatus>({ state: 'idle', progress: 0, error: '' });
  const [upToDateBanner, setUpToDateBanner] = useState('');
  const pendingInstallAfterPermRef = useRef(false);

  const refreshInstallPerm = useCallback(() => {
    const bridge = getBridge();
    if (!bridge || typeof bridge.canRequestPackageInstalls !== 'function') {
      setInstallAllowed(true);
      return true;
    }
    const allowed = Boolean(bridge.canRequestPackageInstalls());
    setInstallAllowed(allowed);
    return allowed;
  }, []);

  const checkForUpdate = useCallback(async (manual: boolean) => {
    if (!isNativePlatform()) return;
    const bridge = getBridge();
    if (!bridge || typeof bridge.getAppVersionCode !== 'function') return;

    const code = Number(bridge.getAppVersionCode() || 0);
    const name = String(bridge.getAppVersionName?.() || '1.0.0');
    const localSig = String(bridge.getSigningSha256?.() || '').trim().toLowerCase();
    setCurrentVersionCode(code);
    setCurrentVersionName(name);
    refreshInstallPerm();

    try {
      const res = await fetch(apiUrl('/api/app/latest'), { cache: 'no-store' });
      if (!res.ok) {
        if (manual) setUpToDateBanner('अपडेट सर्भरसँग जडान हुन सकेन। पछि प्रयास गर्नुहोस्।');
        return;
      }
      const data = (await res.json().catch(() => null)) as UpdateManifest | null;
      if (!data?.available || !data.versionCode || !data.downloadUrl) {
        if (manual) setUpToDateBanner(`तपाईंको एप (${name}) पहिले नै सबैभन्दा नयाँ अवस्थामा छ।`);
        return;
      }

      if (data.versionCode <= code) {
        if (manual) setUpToDateBanner(`तपाईंको एप (v${name}) पहिले नै सबैभन्दा नयाँ संस्करणमा छ।`);
        return;
      }

      const remoteSig = String(data.signingSha256 || '').trim().toLowerCase();
      setSignatureMismatch(Boolean(localSig && remoteSig && localSig !== remoteSig));
      setManifest(data);

      if (!manual) {
        try {
          const rawSnooze = localStorage.getItem(SNOOZE_KEY);
          if (rawSnooze) {
            const parsed = JSON.parse(rawSnooze) as { versionCode?: number; until?: number };
            if (parsed.versionCode === data.versionCode && Number(parsed.until || 0) > Date.now()) {
              return;
            }
          }
        } catch {}
      }

      setDlStatus({ state: 'idle', progress: 0, error: '' });
      setModalOpen(true);
    } catch {
      if (manual) setUpToDateBanner('अपडेट जाँच गर्न इन्टरनेट जडान मिलेन।');
    }
  }, [refreshInstallPerm]);

  useEffect(() => {
    if (!isNativePlatform()) return;
    const startupTimer = setTimeout(() => {
      void checkForUpdate(false);
    }, 1500);

    const onManualCheck = () => {
      void checkForUpdate(true);
    };
    window.addEventListener('khelghar:check-app-update', onManualCheck);
    return () => {
      clearTimeout(startupTimer);
      window.removeEventListener('khelghar:check-app-update', onManualCheck);
    };
  }, [checkForUpdate]);

  useEffect(() => {
    if (!upToDateBanner) return;
    const t = setTimeout(() => setUpToDateBanner(''), 3500);
    return () => clearTimeout(t);
  }, [upToDateBanner]);

  const startUpdateNow = useCallback(() => {
    if (!manifest?.downloadUrl) return;
    const bridge = getBridge();
    if (!bridge) return;
    triggerHaptic('medium');

    if (!refreshInstallPerm()) {
      pendingInstallAfterPermRef.current = true;
      bridge.openUnknownAppSourcesSettings?.();
      return;
    }

    setDlStatus({ state: 'downloading', progress: 1, error: '' });
    bridge.startApkUpdate?.(manifest.downloadUrl);
  }, [manifest?.downloadUrl, refreshInstallPerm]);

  const openBrowserDownload = useCallback(async () => {
    if (!manifest?.downloadUrl) return;
    triggerHaptic('medium');
    try {
      await Browser.open({ url: manifest.downloadUrl });
    } catch {
      window.location.assign(manifest.downloadUrl);
    }
  }, [manifest?.downloadUrl]);

  // Poll native download progress while downloading and re-check install permission when returning from settings
  useEffect(() => {
    if (!modalOpen) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const allowed = refreshInstallPerm();
      if (allowed && pendingInstallAfterPermRef.current) {
        pendingInstallAfterPermRef.current = false;
        startUpdateNow();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    let pollTimer: ReturnType<typeof setInterval> | null = null;
    if (dlStatus.state === 'downloading' || dlStatus.state === 'ready') {
      pollTimer = setInterval(() => {
        try {
          const raw = getBridge()?.getApkUpdateStatus?.();
          if (!raw) return;
          const parsed = JSON.parse(raw) as DownloadStatus;
          setDlStatus(parsed);
        } catch {}
      }, 350);
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [modalOpen, dlStatus.state, refreshInstallPerm, startUpdateNow]);

  const handleUpdateLater = () => {
    pendingInstallAfterPermRef.current = false;
    if (manifest?.versionCode) {
      try {
        localStorage.setItem(
          SNOOZE_KEY,
          JSON.stringify({ versionCode: manifest.versionCode, until: Date.now() + SNOOZE_MS })
        );
      } catch {}
    }
    setModalOpen(false);
  };

  return (
    <>
      {upToDateBanner && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 z-[15200] w-[min(92vw,380px)] -translate-x-1/2 rounded-2xl border border-emerald-400/30 bg-[#141E2B]/95 px-4 py-3 text-center text-xs font-medium text-emerald-100 shadow-2xl backdrop-blur-md"
        >
          {upToDateBanner}
        </div>
      )}

      {modalOpen && manifest && (
        <div className="fixed inset-0 z-[15500] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4">
          <section className="animate-sheet-up w-full max-w-md overflow-hidden rounded-t-3xl border border-emerald-400/30 bg-[#121B26] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-white shadow-2xl sm:max-w-sm sm:rounded-3xl sm:pb-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">नयाँ अपडेट उपलब्ध छ!</h2>
                  <p className="text-xs text-emerald-300">
                    v{currentVersionName} ({currentVersionCode}) → v{manifest.versionName} ({manifest.versionCode})
                  </p>
                </div>
              </div>
              {dlStatus.state !== 'downloading' && (
                <button
                  type="button"
                  onClick={handleUpdateLater}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                  aria-label="बन्द गर्नुहोस्"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-300">
              {manifest.notes || 'G CHAUTARI को नयाँ सुधार र सुविधासहितको अपडेट तयार छ।'}
            </p>

            {signatureMismatch && (
              <div className="mt-3 flex items-start gap-2 rounded-2xl border border-amber-400/35 bg-amber-500/15 p-3 text-xs leading-relaxed text-amber-100">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span>
                  पुरानो एप फरक साइन कुञ्जी (Signature) मा बनेको छ। माथिबाट इन्स्टल नहुने भएकाले पहिले{' '}
                  <strong>Browser बाट APK डाउनलोड</strong> गर्नुहोस्, अनि पुरानो एप हटाएर (Uninstall) नयाँ APK
                  इन्स्टल गर्नुहोस्। त्यसपछिका सबै अपडेट सिधै एपभित्रैबाट हुनेछन्।
                </span>
              </div>
            )}

            {!signatureMismatch && !installAllowed && (
              <div className="mt-3 flex items-start gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span>एपभित्रैबाट इन्स्टल गर्न पहिलोपटक "Install unknown apps" अनुमति अन गर्नुहोस्।</span>
              </div>
            )}

            {dlStatus.state === 'downloading' && (
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-emerald-200">
                  <span>नयाँ APK डाउनलोड हुँदैछ…</span>
                  <span className="font-bold tabular-nums">{dlStatus.progress}%</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-200"
                    style={{ width: `${Math.max(4, dlStatus.progress)}%` }}
                  />
                </div>
              </div>
            )}

            {(dlStatus.state === 'ready' || dlStatus.state === 'installing') && (
              <div className="mt-4 space-y-2 rounded-2xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-2.5 text-xs text-emerald-100">
                <p>
                  डाउनलोड पूरा भयो! अब स्क्रिनमा आएको <strong>Update / Install</strong> बटन थिच्नुहोस्।
                </p>
                <button
                  type="button"
                  onClick={() => void openBrowserDownload()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-200 underline"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>इन्स्टलमा error आए Browser बाट डाउनलोड गरी पुरानो हटाएर इन्स्टल गर्नुहोस्</span>
                </button>
              </div>
            )}

            {dlStatus.state === 'error' && dlStatus.error && (
              <div className="mt-4 space-y-2 rounded-2xl border border-rose-400/30 bg-rose-500/15 px-3 py-2.5 text-xs text-rose-200">
                <p>{dlStatus.error}</p>
                <button
                  type="button"
                  onClick={() => void openBrowserDownload()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-200 underline"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>Browser बाट APK डाउनलोड गर्नुहोस्</span>
                </button>
              </div>
            )}

            <div className="mt-5 flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleUpdateLater}
                disabled={dlStatus.state === 'downloading'}
                className="flex-1 rounded-2xl border border-white/15 bg-white/5 px-3 py-3 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40"
              >
                पछि गरौँला
              </button>

              {signatureMismatch ? (
                <button
                  type="button"
                  onClick={() => void openBrowserDownload()}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-amber-400 px-3 py-3 text-xs font-bold text-slate-950 hover:bg-amber-300"
                >
                  <ExternalLink className="h-4 w-4" />
                  Browser बाट डाउनलोड
                </button>
              ) : dlStatus.state === 'ready' || dlStatus.state === 'installing' ? (
                <button
                  type="button"
                  onClick={() => {
                    getBridge()?.installDownloadedApk?.();
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 px-3 py-3 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Download className="h-4 w-4" />
                  Install खोल्नुहोस्
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startUpdateNow}
                  disabled={dlStatus.state === 'downloading'}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 px-3 py-3 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {dlStatus.state === 'downloading' ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      डाउनलोड हुँदैछ…
                    </>
                  ) : !installAllowed ? (
                    'अनुमति दिनुहोस्'
                  ) : (
                    <>
                      <Download className="h-4 w-4" />
                      अहिले अपडेट गर्नुहोस्
                    </>
                  )}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
};
