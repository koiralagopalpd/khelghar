import React, { useEffect, useState } from 'react';
import { Lock, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import {
  clearGAIMemory,
  deleteGAIMemoryNote,
  getGAIMemory,
  getGAIProfile,
  saveGAIProfile,
  type GAIProfile,
} from '../lib/cloudflareService';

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

const interestOptions = ['खेल', 'संगीत', 'कथा', 'प्रविधि', 'यात्रा', 'पढाइ', 'विज्ञान', 'रमाइलो कुराकानी'];
const styles = ['मिल्ने साथी', 'रमाइलो गर्ने साथी', 'सल्लाह दिने साथी', 'शान्त भएर सुन्ने साथी', 'यी सबै'];
const languageOptions = ['नेपाली', 'नेपाली + English', 'English'];

const validAgeValue = (value: string) =>
  !value.trim() ||
  (/^\d{1,3}$/.test(value.trim()) &&
    Number.isInteger(Number(value.trim())) &&
    Number(value.trim()) >= 5 &&
    Number(value.trim()) <= 120);

interface GAdultSettingsProps {
  defaultDisplayName?: string;
  showSettings?: boolean;
  onCloseSettings?: () => void;
  onSwitchToChild: () => void;
  onClearChat?: () => void;
  onComplete?: (complete: boolean) => void;
}

const GAdultOnboarding: React.FC<GAdultSettingsProps> = ({
  defaultDisplayName,
  showSettings,
  onCloseSettings,
  onSwitchToChild,
  onClearChat,
  onComplete,
}) => {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState<GAIProfile>({
    ...emptyProfile,
    preferredName: defaultDisplayName || '',
  });
  const [memories, setMemories] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const existing = await getGAIProfile();
        if (!live) return;
        if (!existing) {
          const initial: GAIProfile = {
            ...emptyProfile,
            preferredName: (defaultDisplayName || '').slice(0, 60),
            language: 'नेपाली',
            memoryConsent: true,
            onboardingComplete: false,
          };
          await saveGAIProfile(initial);
          if (live) setProfile(initial);
        } else {
          setProfile({
            ...emptyProfile,
            ...existing,
            preferredName: existing.preferredName || defaultDisplayName || '',
            language: existing.language || 'नेपाली',
            behaviorStyle: existing.behaviorStyle || 'मिल्ने साथी',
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

  useEffect(() => {
    if (!showSettings) return;
    let live = true;
    setSavedMsg('');
    setError('');
    void Promise.all([getGAIProfile().catch(() => null), getGAIMemory().catch(() => ({ notes: [], memoryConsent: true }))]).then(
      ([prof, mem]) => {
        if (!live) return;
        if (prof) {
          setProfile({
            ...emptyProfile,
            ...prof,
            preferredName: prof.preferredName || defaultDisplayName || '',
            language: prof.language || 'नेपाली',
            behaviorStyle: prof.behaviorStyle || 'मिल्ने साथी',
          });
        }
        setMemories(mem.notes || []);
      }
    );
    return () => {
      live = false;
    };
  }, [showSettings, defaultDisplayName]);

  const toggleInterest = (item: string) => {
    setProfile((prev) => ({
      ...prev,
      interests: prev.interests.includes(item)
        ? prev.interests.filter((x) => x !== item)
        : [...prev.interests, item].slice(0, 12),
    }));
  };

  const handleSave = async () => {
    if (!validAgeValue(profile.ageRange)) {
      setError('उमेर ५ देखि १२० बीचको संख्या राख्नुहोस् वा खाली छोड्नुहोस्।');
      return;
    }
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      const hasCompleteFields = Boolean(profile.preferredName.trim() && profile.ageRange.trim() && profile.language.trim());
      await saveGAIProfile({
        ...profile,
        preferredName: profile.preferredName.trim().slice(0, 60),
        ageRange: profile.ageRange.trim(),
        about: profile.about.trim().slice(0, 500),
        onboardingComplete: hasCompleteFields,
      });
      setSavedMsg('G प्रोफाइल सुरक्षित गरियो!');
      onComplete?.(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'प्रोफाइल सुरक्षित गर्न सकिएन।');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteNote = async (index: number) => {
    try {
      const next = await deleteGAIMemoryNote(index);
      setMemories(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'मेमोरी हटाउन सकिएन।');
    }
  };

  const handleClearMemories = async () => {
    try {
      await clearGAIMemory();
      setMemories([]);
      setSavedMsg('सबै सम्झिएका कुराहरू हटाइयो।');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'मेमोरी सफा गर्न सकिएन।');
    }
  };

  if (!ready) {
    return (
      <div className="rounded-xl border border-violet-300/20 bg-violet-950/20 p-3 text-center text-xs text-violet-100">
        {error || 'G सँग जोडिँदैछ…'}
      </div>
    );
  }

  if (!showSettings) return null;

  return (
    <div className="max-h-[62dvh] overflow-y-auto rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#1C2138] via-[#182235] to-[#152839] p-3.5 shadow-2xl space-y-3">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-violet-300" />
          <span className="text-xs font-bold text-white">G सेटिङ र मेमोरी</span>
        </div>
        <button
          type="button"
          onClick={onCloseSettings}
          aria-label="सेटिङ बन्द गर्नुहोस्"
          className="rounded-lg p-1 text-white/70 hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="block text-[11px] text-sky-100/90">
          बोलाउने नाम
          <input
            type="text"
            maxLength={60}
            value={profile.preferredName}
            onChange={(e) => setProfile((p) => ({ ...p, preferredName: e.target.value }))}
            placeholder="जस्तै: गोपाल"
            className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 px-2.5 py-2 text-xs text-white"
          />
        </label>
        <label className="block text-[11px] text-sky-100/90">
          उमेर (ऐच्छिक)
          <input
            type="number"
            inputMode="numeric"
            min={5}
            max={120}
            value={profile.ageRange}
            onChange={(e) => setProfile((p) => ({ ...p, ageRange: e.target.value }))}
            placeholder="उमेर"
            className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 px-2.5 py-2 text-xs text-white"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="block text-[11px] text-sky-100/90">
          भाषा
          <select
            value={profile.language}
            onChange={(e) => setProfile((p) => ({ ...p, language: e.target.value }))}
            className="mt-1 w-full rounded-xl border border-white/10 bg-[#182235] px-2.5 py-2 text-xs text-white"
          >
            {languageOptions.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[11px] text-sky-100/90">
          G को शैली
          <select
            value={profile.behaviorStyle}
            onChange={(e) => setProfile((p) => ({ ...p, behaviorStyle: e.target.value }))}
            className="mt-1 w-full rounded-xl border border-white/10 bg-[#182235] px-2.5 py-2 text-xs text-white"
          >
            {styles.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div>
        <div className="mb-1.5 text-[11px] text-sky-100/90">रुचिहरू</div>
        <div className="flex flex-wrap gap-1.5">
          {interestOptions.map((item) => {
            const active = profile.interests.includes(item);
            return (
              <button
                key={item}
                type="button"
                onClick={() => toggleInterest(item)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
                  active
                    ? 'border-violet-300/60 bg-violet-500/30 text-white font-semibold'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {item}
              </button>
            );
          })}
        </div>
      </div>

      <label className="block text-[11px] text-sky-100/90">
        मेरो बारेमा छोटो जानकारी (ऐच्छिक)
        <textarea
          rows={2}
          maxLength={300}
          value={profile.about}
          onChange={(e) => setProfile((p) => ({ ...p, about: e.target.value }))}
          placeholder="जस्तै: मलाई इतिहास, कोडिङ र नेपाली गीत मन पर्छ।"
          className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 px-2.5 py-2 text-xs text-white"
        />
      </label>

      <div className="rounded-xl border border-white/10 bg-black/25 p-2.5 space-y-2">
        <label className="flex items-center justify-between gap-2 text-xs text-sky-100 cursor-pointer">
          <span>G ले मेरा महत्वपूर्ण कुरा सम्झोस् (Memory)</span>
          <input
            type="checkbox"
            checked={profile.memoryConsent}
            onChange={(e) => setProfile((p) => ({ ...p, memoryConsent: e.target.checked }))}
            className="h-4 w-4 accent-violet-500"
          />
        </label>
        {memories.length > 0 ? (
          <div className="space-y-1.5 pt-1 border-t border-white/10">
            <div className="flex items-center justify-between text-[10px] text-slate-300">
              <span>सम्झिएका कुराहरू ({memories.length})</span>
              <button
                type="button"
                onClick={() => void handleClearMemories()}
                className="text-rose-300 hover:underline"
              >
                सबै हटाउनुहोस्
              </button>
            </div>
            <div className="max-h-24 overflow-y-auto space-y-1 pr-1">
              {memories.map((note, idx) => (
                <div
                  key={`${idx}-${note}`}
                  className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2 py-1 text-[11px] text-slate-200"
                >
                  <span className="truncate">{note}</span>
                  <button
                    type="button"
                    onClick={() => void handleDeleteNote(idx)}
                    aria-label="यो मेमोरी हटाउनुहोस्"
                    className="shrink-0 text-rose-300 hover:text-rose-200"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-[10px] text-slate-400">
            {profile.memoryConsent
              ? 'कुराकानीमा बताइएका स्थायी कुराहरू G ले यहाँ सुरक्षित राख्छ।'
              : 'मेमोरी बन्द छ — G ले अघिल्ला सत्रका व्यक्तिगत तथ्य राख्दैन।'}
          </p>
        )}
      </div>

      {error && <p className="text-[11px] text-rose-300">{error}</p>}
      {savedMsg && <p className="text-[11px] text-emerald-300">{savedMsg}</p>}

      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="flex-1 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
        >
          {saving ? 'सुरक्षित गर्दै…' : 'सेटिङ सुरक्षित गर्नुहोस्'}
        </button>
        {onClearChat && (
          <button
            type="button"
            onClick={() => {
              onClearChat();
              onCloseSettings?.();
            }}
            className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-slate-200 hover:bg-white/10"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            नयाँ च्याट
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={onSwitchToChild}
        className="w-full rounded-xl border border-amber-300/20 bg-amber-500/10 py-2 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20"
      >
        बच्चा मोडमा जानुहोस् (Family Profile) →
      </button>
    </div>
  );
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

const GChildOnboarding: React.FC<{
  onComplete?: (complete: boolean) => void;
  onChildModeChange?: (active: boolean) => void;
  onBackToAdultPicker: () => void;
}> = ({ onComplete, onChildModeChange, onBackToAdultPicker }) => {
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
      onBackToAdultPicker();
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
          <div className="text-sm font-bold text-violet-100">💜 बच्चा मोड — G सँग आउनुहोस्!</div>
          <button
            type="button"
            onClick={onBackToAdultPicker}
            className="text-[11px] text-sky-200/80 hover:text-white underline"
          >
            वयस्क मोड
          </button>
        </div>
        <p className="text-[11px] leading-relaxed text-sky-100/80">
          Family Profile मा भएको बच्चाको नाम छानेर G सँग सुरक्षित रूपमा सिक्न र खेल्न सुरु गरौँ।
        </p>
        {children.length === 0 ? (
          <p className="rounded-xl bg-black/25 p-3 text-xs text-amber-100 leading-relaxed">
            स्वीकृत बच्चाको Profile भेटिएन। पहिले User Profile → Family Profile मा बच्चा थपेर स्वीकृत गर्नुहोस् र अभिभावक PIN सेट गर्नुहोस्।
          </p>
        ) : (
          <>
            <label className="block text-[11px] text-sky-100">
              बच्चाको Profile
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
              {busy ? 'G तयार हुँदैछ…' : 'G सँग सुरु गरौँ →'}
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
            अभिभावक मोड
          </button>
        </div>

        {showExit && (
          <div className="rounded-xl border border-amber-300/25 bg-black/45 p-3 space-y-2">
            <div className="text-xs font-semibold text-amber-100">अभिभावक मोडमा फर्कन PIN राख्नुहोस्</div>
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
          अभिभावक मोड
        </button>
      </div>
      <p className="text-[11px] leading-relaxed text-sky-100/80">
        अब G सँग सिधै कुरा गर्न सक्छौ। पहिलो पटक उमेर मात्र सोध्छु, त्यसपछि फेरि सोध्दिनँ।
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
  showSettings?: boolean;
  onCloseSettings?: () => void;
  onClearChat?: () => void;
  onComplete?: (complete: boolean) => void;
  onChildModeChange?: (active: boolean) => void;
}> = ({
  currentUserUid,
  defaultDisplayName,
  showSettings,
  onCloseSettings,
  onClearChat,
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

  const switchToChild = () => {
    onCloseSettings?.();
    onComplete?.(false);
    setChoice('child');
  };

  if (choice === 'adult') {
    return (
      <GAdultOnboarding
        defaultDisplayName={defaultDisplayName}
        showSettings={showSettings}
        onCloseSettings={onCloseSettings}
        onSwitchToChild={switchToChild}
        onClearChat={onClearChat}
        onComplete={onComplete}
      />
    );
  }

  if (choice === 'child') {
    return (
      <GChildOnboarding
        onComplete={onComplete}
        onChildModeChange={(active) => {
          onChildModeChange?.(active);
        }}
        onBackToAdultPicker={chooseAdult}
      />
    );
  }

  return (
    <div className="rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#211D3D] to-[#17283A] p-3.5 space-y-3">
      <div className="text-sm font-bold text-violet-100">नमस्ते! म G हुँ। 💜</div>
      <p className="text-xs leading-relaxed text-sky-100/80">
        G सँग कुरा सुरु गर्नुअघि एकपटक छान्नुहोस् — तपाईं बच्चा मोड वा सामान्य मोड कुन प्रयोग गर्दै हुनुहुन्छ?
      </p>
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setChoice('child')}
          className="rounded-xl border border-violet-300/30 bg-violet-500/20 py-3 text-xs font-bold text-white hover:bg-violet-500/30"
        >
          बच्चा मोड (Family)
        </button>
        <button
          type="button"
          onClick={chooseAdult}
          className="rounded-xl border border-sky-300/30 bg-sky-500/20 py-3 text-xs font-bold text-white hover:bg-sky-500/30"
        >
          म वयस्क हुँ
        </button>
      </div>
    </div>
  );
};
