import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  Vibrate,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GAMES_CATALOG, GAME_GUIDE_SPECS, type GameType } from '../../games/catalog';
import { soundFX } from '../../lib/sound';
import {
  GAME_SETTINGS_EVENT,
  isHapticsEnabled,
  setHapticsEnabled,
} from '../../lib/gameSettings';

interface GameTopMenuProps {
  gameType: GameType;
  settingsContent?: React.ReactNode;
  onRestart?: () => void;
  restartLabel?: string;
  theme?: 'dark' | 'light';
  compact?: boolean;
}

export function GameTopMenu({
  gameType,
  settingsContent,
  onRestart,
  restartLabel = 'नयाँ खेल सुरु गर्नुहोस्',
  theme = 'dark',
  compact = false,
}: GameTopMenuProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'guide' | 'settings'>('guide');
  const [muted, setMuted] = useState(() => soundFX.isMuted());
  const [haptics, setHaptics] = useState(() => isHapticsEnabled());
  const containerRef = useRef<HTMLDivElement>(null);

  const meta = useMemo(
    () => GAMES_CATALOG.find((g) => g.id === gameType),
    [gameType]
  );
  const guide = GAME_GUIDE_SPECS[gameType];

  useEffect(() => {
    const sync = () => {
      setMuted(soundFX.isMuted());
      setHaptics(isHapticsEnabled());
    };
    window.addEventListener(GAME_SETTINGS_EVENT, sync);
    return () => window.removeEventListener(GAME_SETTINGS_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  const handleToggleSound = () => {
    const nextMuted = soundFX.toggleMute();
    setMuted(nextMuted);
  };

  const handleToggleHaptics = () => {
    const next = !haptics;
    setHapticsEnabled(next);
    setHaptics(next);
  };

  const isLight = theme === 'light';

  return (
    <div ref={containerRef} className="relative z-50 shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="खेलको नियम, जानकारी र सेटिङ"
        className={`flex items-center gap-1.5 rounded-xl border font-bold transition-colors ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-[11px]'
        } ${
          isLight
            ? open
              ? 'border-amber-500 bg-amber-100 text-amber-950 shadow-sm'
              : 'border-slate-300 bg-white/95 text-slate-800 hover:bg-slate-50 shadow-sm'
            : open
              ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-100 shadow-lg'
              : 'border-white/15 bg-white/10 text-white hover:bg-white/15'
        }`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
        <span className="whitespace-nowrap">नियम र सेटिङ</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="fixed sm:absolute left-2 right-2 sm:left-auto sm:right-0 top-14 sm:top-full sm:mt-2 w-auto sm:w-[370px] max-h-[78dvh] flex flex-col overflow-hidden rounded-2xl border border-emerald-400/35 bg-[#0F1B29] text-slate-100 shadow-2xl z-[140]"
        >
          {/* Dropdown Header */}
          <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#152436] px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-black text-white">
                  {meta?.titleNe || gameType}
                </span>
                {meta?.titleEn && (
                  <span className="text-[11px] font-semibold text-emerald-300/80">
                    ({meta.titleEn})
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-300">
                {meta?.playersLabel} · पूर्ण नियम र खेल सेटिङ
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg bg-white/10 p-1 text-slate-200 hover:bg-white/20"
              aria-label="बन्द गर्नुहोस्"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Segmented Switch */}
          <div className="grid grid-cols-2 gap-1.5 border-b border-white/10 bg-[#101D2C] p-2">
            <button
              type="button"
              onClick={() => setTab('guide')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition-colors ${
                tab === 'guide'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              नियम र जानकारी
            </button>
            <button
              type="button"
              onClick={() => setTab('settings')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition-colors ${
                tab === 'settings'
                  ? 'bg-amber-400 text-slate-950 shadow'
                  : 'bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              सेटिङ
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs leading-relaxed">
            {tab === 'guide' ? (
              <>
                <div className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-1">
                  <div className="text-[11px] font-black text-emerald-300">खेल कस्तो हो?</div>
                  <p className="text-slate-100">{guide.summary}</p>
                </div>

                <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 p-3 flex items-start gap-2">
                  <Users className="h-4 w-4 text-sky-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[11px] font-black text-sky-200">कस्ता उमेरकाले खेल्ने?</div>
                    <div className="text-slate-100">{guide.ageGroup}</div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-1.5">
                  <div className="text-[11px] font-black text-amber-300">कसरी खेल्ने (नियमहरू)</div>
                  <ol className="space-y-1.5 list-decimal pl-4 text-slate-100">
                    {guide.rules.map((rule, idx) => (
                      <li key={idx}>{rule}</li>
                    ))}
                  </ol>
                </div>

                <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-black text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    खेल्दा के फाइदा हुन्छ?
                  </div>
                  <ul className="space-y-1 list-disc pl-4 text-emerald-50">
                    {guide.benefits.map((b, idx) => (
                      <li key={idx}>{b}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-black text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    सम्भावित बेफाइदा र सावधानी
                  </div>
                  <ul className="space-y-1 list-disc pl-4 text-amber-50">
                    {guide.drawbacks.map((d, idx) => (
                      <li key={idx}>{d}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-teal-400/35 bg-teal-500/15 p-3 flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 text-teal-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[11px] font-black text-teal-200">
                      पैसा तिर्न पर्छ कि कमाइ हुन्छ?
                    </div>
                    <p className="text-teal-50">{guide.costAndEarnings}</p>
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Universal Sound & Haptics Settings */}
                <div className="space-y-2">
                  <div className="text-[11px] font-black uppercase tracking-wide text-slate-300">
                    सामान्य सेटिङ
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      {muted ? (
                        <VolumeX className="h-4 w-4 text-rose-300" />
                      ) : (
                        <Volume2 className="h-4 w-4 text-emerald-300" />
                      )}
                      <div>
                        <div className="font-bold text-white">खेलको आवाज</div>
                        <div className="text-[11px] text-slate-400">
                          {muted ? 'अहिले म्युट (बन्द) छ' : 'ध्वनि प्रभाव चालु छ'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleSound}
                      className={`rounded-lg px-3 py-1.5 text-[11px] font-black transition-colors ${
                        !muted
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-700 text-slate-200'
                      }`}
                    >
                      {!muted ? 'चालु' : 'बन्द'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <Vibrate
                        className={`h-4 w-4 ${haptics ? 'text-sky-300' : 'text-slate-400'}`}
                      />
                      <div>
                        <div className="font-bold text-white">कम्पन (Vibration)</div>
                        <div className="text-[11px] text-slate-400">
                          {haptics ? 'गोटी छुँदा हल्का भाइब्रेसन' : 'भाइब्रेसन बन्द छ'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleHaptics}
                      className={`rounded-lg px-3 py-1.5 text-[11px] font-black transition-colors ${
                        haptics
                          ? 'bg-sky-400 text-slate-950'
                          : 'bg-slate-700 text-slate-200'
                      }`}
                    >
                      {haptics ? 'चालु' : 'बन्द'}
                    </button>
                  </div>
                </div>

                {/* Game-Specific Settings */}
                {settingsContent && (
                  <div className="space-y-2 border-t border-white/10 pt-3">
                    <div className="text-[11px] font-black uppercase tracking-wide text-amber-300">
                      यस खेलको विशेष सेटिङ
                    </div>
                    <div className="space-y-2">{settingsContent}</div>
                  </div>
                )}

                {onRestart && (
                  <div className="border-t border-white/10 pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        onRestart();
                        setOpen(false);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-3 py-2.5 text-xs font-black text-slate-950 hover:bg-amber-400"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {restartLabel}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
