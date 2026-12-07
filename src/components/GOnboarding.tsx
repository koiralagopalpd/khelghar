import React, { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { apiUrl, getCloudflareAccessToken } from '../lib/cloudflareAuth';

const childApi = async (action: string, data: Record<string, unknown> = {}) => {
  const response = await fetch(apiUrl('/api/family'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json', ...(getCloudflareAccessToken() ? { Authorization: `Bearer ${getCloudflareAccessToken()}` } : {}) },
    body: JSON.stringify({ action, ...data }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'अनुरोध पूरा भएन।');
  return result;
};

export const GOnboarding: React.FC<{
  onComplete?: (complete: boolean) => void;
  onChildModeChange?: (active: boolean) => void;
}> = ({ onComplete, onChildModeChange }) => {
  const [hasLockedSession, setHasLockedSession] = useState(() =>
    Boolean(sessionStorage.getItem('gchautari.childSession'))
  );
  const [childName, setChildName] = useState('');
  const [remaining, setRemaining] = useState(0);
  const [showExit, setShowExit] = useState(false);
  const [exitPin, setExitPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    onComplete?.(true);
  }, [onComplete]);

  useEffect(() => {
    const token = sessionStorage.getItem('gchautari.childSession') || '';
    if (!token) {
      setHasLockedSession(false);
      return;
    }
    let live = true;
    childApi('child_profile_get', { childToken: token })
      .then((res) => {
        if (!live) return;
        setChildName(String(res.child?.displayName || ''));
        setRemaining(Number(res.remainingMinutes) || 0);
        setHasLockedSession(true);
        onChildModeChange?.(true);
      })
      .catch(() => {
        sessionStorage.removeItem('gchautari.childSession');
        if (live) {
          setHasLockedSession(false);
          onChildModeChange?.(false);
        }
      });
    return () => {
      live = false;
    };
  }, [onChildModeChange]);

  useEffect(() => {
    const onChildBack = () => setShowExit((v) => !v);
    const onRemainingUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ remainingMinutes?: number }>).detail;
      if (typeof detail?.remainingMinutes === 'number') {
        setRemaining(detail.remainingMinutes);
      }
    };
    window.addEventListener('gchautari-child-back', onChildBack);
    window.addEventListener('gchautari:child-remaining', onRemainingUpdate);
    return () => {
      window.removeEventListener('gchautari-child-back', onChildBack);
      window.removeEventListener('gchautari:child-remaining', onRemainingUpdate);
    };
  }, []);

  const exitLockedSession = async () => {
    const token = sessionStorage.getItem('gchautari.childSession') || '';
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      await childApi('child_exit', { childToken: token, pin: exitPin });
      sessionStorage.removeItem('gchautari.childSession');
      setHasLockedSession(false);
      setShowExit(false);
      setExitPin('');
      onChildModeChange?.(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'अभिभावक PIN मिलेन।');
    } finally {
      setBusy(false);
    }
  };

  if (!hasLockedSession) return null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 rounded-xl border border-violet-300/20 bg-gradient-to-r from-[#241E42] to-[#18293C] px-3 py-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          {childName && <span className="font-bold text-violet-100 truncate">{childName}</span>}
          <span
            className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
              remaining <= 0
                ? 'bg-rose-500/25 text-rose-200 border border-rose-400/30'
                : remaining <= 5
                  ? 'bg-amber-500/25 text-amber-200 border border-amber-400/30'
                  : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/25'
            }`}
          >
            {remaining <= 0 ? 'खेल समय सकियो' : `बाँकी खेल समय: ${remaining} मिनेट`}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setError('');
            setShowExit((v) => !v);
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-300/30 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
        >
          <Lock className="h-3 w-3" />
          वयस्क मोड
        </button>
      </div>

      {showExit && (
        <div className="rounded-xl border border-amber-300/25 bg-black/45 p-3 space-y-2">
          <div className="text-xs font-semibold text-amber-100">वयस्क मोडमा फर्कन अभिभावक PIN राख्नुहोस्</div>
          <input
            type="password"
            inputMode="numeric"
            maxLength={8}
            value={exitPin}
            onChange={(e) => setExitPin(e.target.value.replace(/\D/g, ''))}
            placeholder="४–८ अंकको PIN"
            className="w-full rounded-lg bg-black/30 border border-white/10 px-3 py-2 text-sm text-white"
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy || exitPin.length < 4}
              onClick={() => void exitLockedSession()}
              className="rounded-lg bg-amber-600 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              {busy ? 'जाँच्दै…' : 'PIN जाँच्नुहोस्'}
            </button>
            <button
              type="button"
              onClick={() => setShowExit(false)}
              className="rounded-lg bg-white/10 py-2 text-xs text-white"
            >
              रद्द गर्नुहोस्
            </button>
          </div>
          {error && <p className="text-[11px] text-rose-300">{error}</p>}
        </div>
      )}
    </div>
  );
};
