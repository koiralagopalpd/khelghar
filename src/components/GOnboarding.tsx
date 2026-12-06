import React, { useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { getGAIProfile, saveGAIProfile, type GAIProfile } from '../lib/cloudflareService';

const emptyProfile: GAIProfile = {
  preferredName: '',
  about: '',
  ageRange: '',
  schoolGrade: '',
  language: 'नेपाली',
  interests: [],
  behaviorStyle: 'मिल्ने साथी',
  memoryConsent: true,
  onboardingComplete: false,
};

const GAdultMode: React.FC<{
  defaultDisplayName?: string;
  onComplete?: (complete: boolean) => void;
}> = ({ defaultDisplayName, onComplete }) => {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const existing = await getGAIProfile();
        if (!live) return;
        if (!existing) {
          await saveGAIProfile({
            ...emptyProfile,
            preferredName: (defaultDisplayName || '').slice(0, 60),
            language: 'नेपाली',
            memoryConsent: true,
            onboardingComplete: false,
          });
        }
        if (live) {
          setReady(true);
          onComplete?.(true);
        }
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : 'G सुरु गर्न सकिएन।');
      }
    })();
    return () => {
      live = false;
    };
  }, [defaultDisplayName, onComplete]);

  if (!ready) {
    return (
      <div className="rounded-xl border border-violet-300/20 bg-violet-950/20 p-3 text-center text-xs text-violet-100">
        {error || 'G सँग जोडिँदैछ…'}
      </div>
    );
  }
  return null;
};

type FamilyChild = { id: string; familyId: string; displayName: string; grade: string; status: string };
type ChildGProfile = {
  preferredName: string;
  ageRange: string;
  about: string;
  language: string;
  interests: string[];
  behaviorStyle: string;
  memoryConsent: boolean;
  onboardingComplete: boolean;
};

const childApi = async (action: string, data: Record<string, unknown> = {}) => {
  const response = await fetch('/api/family', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, ...data }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'अनुरोध पूरा भएन।');
  return result;
};

const emptyChildProfile = (name: string): ChildGProfile => ({
  preferredName: name,
  ageRange: '',
  about: '',
  language: 'नेपाली',
  interests: [],
  behaviorStyle: 'मिल्ने साथी',
  memoryConsent: false,
  onboardingComplete: false,
});

const GChildMode: React.FC<{
  onComplete?: (complete: boolean) => void;
  onChildModeChange?: (active: boolean) => void;
  onBackToAdultMode: () => void;
}> = ({ onComplete, onChildModeChange, onBackToAdultMode }) => {
  const [children, setChildren] = useState<Array<FamilyChild & { familyId: string }>>([]);
  const [child, setChild] = useState<FamilyChild | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [exitPin, setExitPin] = useState('');
  const [token, setToken] = useState('');
  const [profile, setProfile] = useState<ChildGProfile | null>(null);
  const [remaining, setRemaining] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [showExit, setShowExit] = useState(false);

  useEffect(() => {
    const onChildBack = () => setShowExit((value) => !value);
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

  const patch = (value: Partial<ChildGProfile>) => setProfile((p) => (p ? { ...p, ...value } : p));

  const applySession = (result: any) => {
    const nextChild = result.child as FamilyChild;
    const nextProfile = (result.profile || emptyChildProfile(nextChild.displayName)) as ChildGProfile;
    setChild(nextChild);
    setProfile(nextProfile);
    setRemaining(Number(result.remainingMinutes) || 0);
    setDone(!!nextProfile.onboardingComplete);
    onComplete?.(!!nextProfile.onboardingComplete);
    onChildModeChange?.(true);
  };

  useEffect(() => {
    let live = true;
    const existing = sessionStorage.getItem('gchautari.childSession') || '';
    if (existing) {
      childApi('child_profile_get', { childToken: existing })
        .then((r) => {
          if (live) {
            setToken(existing);
            applySession(r);
          }
        })
        .catch(() => {
          sessionStorage.removeItem('gchautari.childSession');
        })
        .finally(() => {
          if (live) setLoading(false);
        });
    } else {
      fetch('/api/family', { credentials: 'include' })
        .then((r) => r.json())
        .then((data) => {
          if (!live) return;
          const list = (data.families || []).flatMap((f: any) =>
            (f.members || [])
              .filter((m: any) => m.role === 'child' && m.status === 'accepted')
              .map((m: any) => ({ ...m, familyId: f.id }))
          );
          setChildren(list);
          if (list.length === 1) setSelectedId(list[0].id);
        })
        .catch((e) => {
          if (live) setError(e instanceof Error ? e.message : 'Family Profile लोड भएन।');
        })
        .finally(() => {
          if (live) setLoading(false);
        });
    }
    return () => {
      live = false;
    };
  }, []);

  const unlock = async () => {
    const selected = children.find((x) => x.id === selectedId);
    if (!selected) {
      setError('बच्चाको Profile छान्नुहोस्।');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await childApi('child_start', { familyId: selected.familyId, memberId: selected.id });
      sessionStorage.setItem('gchautari.childSession', r.childToken);
      setToken(r.childToken);
      const data = await childApi('child_profile_get', { childToken: r.childToken });
      applySession(data);
    } catch (e) {
      sessionStorage.removeItem('gchautari.childSession');
      setToken('');
      setChild(null);
      setProfile(null);
      setError(e instanceof Error ? e.message : 'सुरु गर्न सकिएन।');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!token || !profile) return;
    if (!/^(?:[5-9]|1[0-7])$/.test(profile.ageRange)) {
      setError('कृपया ५ देखि १७ वर्षसम्मको उमेर लेख।');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await childApi('child_profile_save', {
        childToken: token,
        profile: { ...profile, onboardingComplete: true },
      });
      setRemaining(Number(r.remainingMinutes) || 0);
      setProfile({ ...profile, onboardingComplete: true });
      setDone(true);
      onComplete?.(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'सुरक्षित गर्न सकिएन।');
    } finally {
      setBusy(false);
    }
  };

  const exit = async () => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      await childApi('child_exit', { childToken: token, pin: exitPin });
      sessionStorage.removeItem('gchautari.childSession');
      setToken('');
      setChild(null);
      setProfile(null);
      setDone(false);
      setShowExit(false);
      setExitPin('');
      onComplete?.(false);
      onChildModeChange?.(false);
      onBackToAdultMode();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'अभिभावक PIN मिलेन।');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-violet-300/20 bg-violet-950/20 p-4 text-center text-xs text-violet-100">
        Family Profile जाँच हुँदैछ…
      </div>
    );
  }

  if (!token) {
    return (
      <div className="rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#211D3D] to-[#17283A] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-bold text-violet-100">बच्चा मोड</div>
          <button
            type="button"
            onClick={onBackToAdultMode}
            className="text-[11px] text-sky-200/80 hover:text-white underline"
          >
            वयस्क मोड
          </button>
        </div>
        {children.length === 0 ? (
          <p className="rounded-xl bg-black/25 p-3 text-xs text-amber-100 leading-relaxed">
            स्वीकृत बच्चाको Profile भेटिएन। User Profile → Family Profile मा बच्चा थपेर स्वीकृत गर्नुहोस् र अभिभावक PIN सेट गर्नुहोस्।
          </p>
        ) : (
          <>
            <label className="block text-[11px] text-sky-100">
              बच्चाको नाम छान्नुहोस्
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white"
              >
                <option value="">बच्चा छान्नुहोस्</option>
                {children.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.displayName}
                    {x.grade ? ' · कक्षा ' + x.grade : ''}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={busy || !selectedId}
              onClick={() => void unlock()}
              className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50"
            >
              {busy ? 'G तयार हुँदैछ…' : 'बच्चा मोड सुरु गर्नुहोस् →'}
            </button>
          </>
        )}
        {error && <p className="text-[11px] text-rose-300">{error}</p>}
      </div>
    );
  }

  if (done) {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-violet-300/20 bg-gradient-to-r from-[#241E42] to-[#18293C] px-3 py-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-violet-100 truncate">{child?.displayName}</span>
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
                onClick={() => void exit()}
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
  }

  if (!profile || !child) return <div className="text-xs text-rose-200">बच्चाको Profile लोड भएन।</div>;

  return (
    <div className="max-h-[55dvh] overflow-y-auto rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#211D3D] to-[#17283A] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-bold text-violet-100">नमस्ते {child.displayName}! 💜</div>
        <button
          type="button"
          onClick={() => setShowExit((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-amber-300/30 bg-amber-500/15 px-2 py-1 text-[10px] font-semibold text-amber-200"
        >
          <Lock className="h-3 w-3" />
          वयस्क मोड
        </button>
      </div>
      <p className="text-[11px] leading-relaxed text-sky-100/80">
        पहिलो पटक उमेर मात्र लेख्नुहोस्, त्यसपछि G सँग सिधै कुरा गर्न सकिन्छ।
      </p>
      <label className="block text-[11px] text-sky-100">
        तिम्रो उमेर कति वर्ष भयो? *
        <input
          type="number"
          inputMode="numeric"
          min="5"
          max="17"
          value={profile.ageRange || ''}
          onChange={(e) => patch({ ageRange: e.target.value })}
          placeholder="उमेर लेख (५–१७)"
          className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white"
        />
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={() => void save()}
        className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50"
      >
        {busy ? 'सुरक्षित गर्दै…' : 'G सँग कुरा सुरु गरौँ →'}
      </button>

      {showExit && (
        <div className="rounded-xl border border-amber-300/20 bg-black/30 p-3 space-y-2">
          <label className="block text-[11px] text-amber-100">
            अभिभावक PIN
            <input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={exitPin}
              onChange={(e) => setExitPin(e.target.value.replace(/\D/g, ''))}
              className="mt-1 w-full rounded-lg bg-black/30 border border-white/10 p-2 text-sm text-white"
            />
          </label>
          <button
            type="button"
            disabled={busy || exitPin.length < 4}
            onClick={() => void exit()}
            className="w-full rounded-lg bg-amber-600 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            PIN जाँचेर बाहिर निस्कनुहोस्
          </button>
        </div>
      )}
      {error && <p className="text-[11px] text-rose-300">{error}</p>}
    </div>
  );
};

export const GOnboarding: React.FC<{
  currentUserUid?: string;
  defaultDisplayName?: string;
  openChildPickerSignal?: number;
  onComplete?: (complete: boolean) => void;
  onChildModeChange?: (active: boolean) => void;
}> = ({
  currentUserUid,
  defaultDisplayName,
  openChildPickerSignal = 0,
  onComplete,
  onChildModeChange,
}) => {
  const modeKey = `gchautari.gModeChoice.${currentUserUid || 'default'}`;
  const [choice, setChoice] = useState<'ask' | 'adult' | 'child'>(() => {
    try {
      if (sessionStorage.getItem('gchautari.childSession')) return 'child';
      const saved = localStorage.getItem(modeKey);
      if (saved === 'adult') return 'adult';
    } catch {}
    return 'ask';
  });

  const lastSignalRef = useRef(openChildPickerSignal);
  useEffect(() => {
    if (openChildPickerSignal !== lastSignalRef.current) {
      lastSignalRef.current = openChildPickerSignal;
      onComplete?.(false);
      setChoice('child');
    }
  }, [openChildPickerSignal, onComplete]);

  useEffect(() => {
    if (choice !== 'ask') return;
    let live = true;
    void getGAIProfile()
      .then((prof) => {
        if (!live || !prof) return;
        try {
          localStorage.setItem(modeKey, 'adult');
        } catch {}
        setChoice('adult');
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [choice, modeKey]);

  const chooseAdult = () => {
    try {
      localStorage.setItem(modeKey, 'adult');
    } catch {}
    onChildModeChange?.(false);
    setChoice('adult');
  };

  if (choice === 'adult') {
    return <GAdultMode defaultDisplayName={defaultDisplayName} onComplete={onComplete} />;
  }

  if (choice === 'child') {
    return (
      <GChildMode
        onComplete={onComplete}
        onChildModeChange={onChildModeChange}
        onBackToAdultMode={chooseAdult}
      />
    );
  }

  return (
    <div className="rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#211D3D] to-[#17283A] p-3.5 space-y-2.5">
      <div className="text-sm font-bold text-violet-100">G मोड छान्नुहोस्</div>
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setChoice('child')}
          className="rounded-xl border border-violet-300/30 bg-violet-500/20 py-2.5 text-xs font-bold text-white hover:bg-violet-500/30"
        >
          बच्चा मोड
        </button>
        <button
          type="button"
          onClick={chooseAdult}
          className="rounded-xl border border-sky-300/30 bg-sky-500/20 py-2.5 text-xs font-bold text-white hover:bg-sky-500/30"
        >
          वयस्क मोड
        </button>
      </div>
    </div>
  );
};
