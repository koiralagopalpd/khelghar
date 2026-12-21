import React, { useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, CheckCircle2, Palette, Shapes, Sparkles } from 'lucide-react';
import type { UserProfile } from '../../types/game';
import { recordMatchResult } from '../../lib/cloudflareService';
import { soundFX } from '../../lib/sound';
import { triggerHaptic } from '../../lib/haptics';

interface Props {
  currentUser?: UserProfile | null;
  onExit: () => void;
  onScoreSaved?: () => void;
}

const SHAPE_TASKS = [
  { id: 'circle', name: 'वृत्त (गोलो)', desc: 'रोटी र पाङ्ग्राजस्तै गोलो आकार छान्नुहोस्!' },
  { id: 'triangle', name: 'त्रिभुज', desc: 'नेपाली झण्डाजस्तै ३ कुना भएको आकार छान्नुहोस्!' },
  { id: 'square', name: 'वर्ग', desc: '४ वटै भुजा बराबर भएको आकार छान्नुहोस्!' },
  { id: 'star', name: 'तारा', desc: 'चम्किलो तारा आकार चिन्नुहोस्!' },
];

const MIX_CHALLENGES = [
  { targetName: 'सुन्तला रङ (Orange)', targetHex: '#f97316', need: ['red', 'yellow'], tip: 'रातो + पहेंलो = सुन्तला!' },
  { targetName: 'हरियो रङ (Green)', targetHex: '#22c55e', need: ['blue', 'yellow'], tip: 'नीलो + पहेंलो = हरियो!' },
  { targetName: 'बैजनी रङ (Purple)', targetHex: '#a855f7', need: ['red', 'blue'], tip: 'रातो + नीलो = बैजनी!' },
];

const PATTERN_CHALLENGES = [
  { seq: ['⭐', '🌙', '⭐', '🌙'], options: ['⭐', '☀️', '🍎', '🎈'], ans: '⭐' },
  { seq: ['🍎', '🍌', '🍎', '🍌'], options: ['🥭', '🍎', '🍇', '🍊'], ans: '🍎' },
  { seq: ['🔴', '🔵', '🟡', '🔴', '🔵'], options: ['🟢', '🔴', '🟡', '🟣'], ans: '🟡' },
  { seq: ['🐱', '🐶', '🐱', '🐶'], options: ['🐼', '🐱', '🐰', '🐸'], ans: '🐱' },
];

function renderShapeSvg(id: string, color = '#6366f1') {
  if (id === 'circle') return <svg viewBox="0 0 100 100" className="h-16 w-16"><circle cx="50" cy="50" r="38" fill={color} stroke="#fff" strokeWidth="5" /></svg>;
  if (id === 'triangle') return <svg viewBox="0 0 100 100" className="h-16 w-16"><polygon points="50,12 88,84 12,84" fill={color} stroke="#fff" strokeWidth="5" /></svg>;
  if (id === 'square') return <svg viewBox="0 0 100 100" className="h-16 w-16"><rect x="16" y="16" width="68" height="68" rx="10" fill={color} stroke="#fff" strokeWidth="5" /></svg>;
  return <svg viewBox="0 0 100 100" className="h-16 w-16"><polygon points="50,8 61,36 92,38 68,58 76,88 50,71 24,88 32,58 8,38 39,36" fill={color} stroke="#fff" strokeWidth="4" /></svg>;
}

export const RangAakarGame: React.FC<Props> = ({ currentUser, onExit, onScoreSaved }) => {
  const [activity, setActivity] = useState<'shapes' | 'colors' | 'patterns'>('shapes');
  const [stars, setStars] = useState(0);
  const [shapeIdx, setShapeIdx] = useState(0);
  const [mixIdx, setMixIdx] = useState(0);
  const [pickedColors, setPickedColors] = useState<string[]>([]);
  const [patternIdx, setPatternIdx] = useState(0);
  const [feedback, setFeedback] = useState('सही आकार वा रङ छान्नुहोस्!');
  const claimedRef = React.useRef(false);

  const rewardStar = (msg: string) => {
    soundFX.playWin();
    triggerHaptic('success');
    confetti({ particleCount: 40, spread: 55, origin: { y: 0.65 } });
    setFeedback(msg);
    setStars((s) => {
      const next = s + 1;
      if (next >= 5 && !claimedRef.current && currentUser) {
        claimedRef.current = true;
        void recordMatchResult({ uid: currentUser.uid, gameType: 'rang_aakar', won: true })
          .then(() => onScoreSaved?.())
          .catch(() => {});
      }
      return next;
    });
  };

  useEffect(() => {
    setPickedColors([]);
  }, [mixIdx, activity]);

  const shapeTarget = SHAPE_TASKS[shapeIdx % SHAPE_TASKS.length];
  const mixTarget = MIX_CHALLENGES[mixIdx % MIX_CHALLENGES.length];
  const patternTarget = PATTERN_CHALLENGES[patternIdx % PATTERN_CHALLENGES.length];

  const mixedResultColor = useMemo(() => {
    const s = new Set(pickedColors);
    if (s.has('red') && s.has('yellow')) return '#f97316';
    if (s.has('blue') && s.has('yellow')) return '#22c55e';
    if (s.has('red') && s.has('blue')) return '#a855f7';
    if (s.has('red')) return '#ef4444';
    if (s.has('yellow')) return '#eab308';
    if (s.has('blue')) return '#3b82f6';
    return '#e2e8f0';
  }, [pickedColors]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-purple-700 via-fuchsia-600 to-amber-400 text-slate-900">
      <header className="flex shrink-0 items-center justify-between gap-2 bg-black/30 px-3 py-2.5 text-white">
        <button type="button" onClick={onExit} className="flex h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-bold cursor-pointer">
          <ArrowLeft className="h-4 w-4" />
          <span>बाहिर</span>
        </button>
        <div className="text-center">
          <h1 className="text-sm font-black text-amber-200">रङ र आकार प्रयोगशाला</h1>
          <p className="text-[11px] text-amber-100">तारा सङ्कलन: {stars} ⭐</p>
        </div>
        <div className="w-14" />
      </header>

      {/* Activity Switcher */}
      <div className="grid shrink-0 grid-cols-3 gap-2 bg-black/20 px-3 py-2 text-xs font-black text-white">
        <button type="button" onClick={() => setActivity('shapes')} className={`flex items-center justify-center gap-1 rounded-xl py-2.5 cursor-pointer ${activity === 'shapes' ? 'bg-amber-400 text-slate-950' : 'bg-white/15'}`}>
          <Shapes className="h-4 w-4" />
          <span>आकार</span>
        </button>
        <button type="button" onClick={() => setActivity('colors')} className={`flex items-center justify-center gap-1 rounded-xl py-2.5 cursor-pointer ${activity === 'colors' ? 'bg-amber-400 text-slate-950' : 'bg-white/15'}`}>
          <Palette className="h-4 w-4" />
          <span>रङ जादु</span>
        </button>
        <button type="button" onClick={() => setActivity('patterns')} className={`flex items-center justify-center gap-1 rounded-xl py-2.5 cursor-pointer ${activity === 'patterns' ? 'bg-amber-400 text-slate-950' : 'bg-white/15'}`}>
          <Sparkles className="h-4 w-4" />
          <span>क्रम तर्क</span>
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-4">
        <div className="rounded-2xl bg-white/95 px-4 py-2 text-center text-xs font-black text-purple-900 shadow-md">
          {feedback}
        </div>

        {activity === 'shapes' && (
          <div className="w-full max-w-md space-y-4 rounded-3xl bg-white/95 p-5 text-center shadow-2xl">
            <h2 className="text-xl font-black text-purple-700">{shapeTarget.name}</h2>
            <p className="text-xs font-semibold text-slate-600">{shapeTarget.desc}</p>
            <div className="grid grid-cols-2 gap-3 pt-2">
              {SHAPE_TASKS.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    if (s.id === shapeTarget.id) {
                      rewardStar(`🌟 स्याबास! यो ${s.name} हो!`);
                      setShapeIdx((i) => i + 1);
                    } else {
                      soundFX.playFoul();
                      setFeedback(`ओहो! त्यो ${s.name} हो, फेरि प्रयास गरौँ!`);
                    }
                  }}
                  className="flex h-28 flex-col items-center justify-center gap-1 rounded-3xl border-4 border-purple-200 bg-purple-50 hover:border-amber-400 active:scale-95 cursor-pointer"
                >
                  {renderShapeSvg(s.id, ['#e11d48', '#0284c7', '#16a34a', '#f59e0b'][idx])}
                </button>
              ))}
            </div>
          </div>
        )}

        {activity === 'colors' && (
          <div className="w-full max-w-md space-y-4 rounded-3xl bg-white/95 p-5 text-center shadow-2xl">
            <h2 className="text-lg font-black text-fuchsia-700">{mixTarget.targetName} बनाउनुहोस्!</h2>
            <div className="flex items-center justify-center gap-5">
              <div className="space-y-1">
                <div className="mx-auto h-16 w-16 rounded-full border-4 border-slate-200 shadow-inner" style={{ backgroundColor: mixTarget.targetHex }} />
                <div className="text-[11px] font-bold text-slate-500">लक्ष्य रङ</div>
              </div>
              <span className="text-2xl font-black text-slate-400">→</span>
              <div className="space-y-1">
                <div className="mx-auto h-16 w-16 rounded-full border-4 border-slate-300 shadow-md transition-colors" style={{ backgroundColor: mixedResultColor }} />
                <div className="text-[11px] font-bold text-slate-500">मिसाइएको</div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5 pt-1">
              {[
                { id: 'red', label: 'रातो', bg: 'bg-rose-500' },
                { id: 'yellow', label: 'पहेंलो', bg: 'bg-yellow-400 text-slate-900' },
                { id: 'blue', label: 'नीलो', bg: 'bg-blue-500' },
              ].map((paint) => {
                const on = pickedColors.includes(paint.id);
                return (
                  <button
                    key={paint.id}
                    type="button"
                    onClick={() => {
                      soundFX.playPlace();
                      const next = on ? pickedColors.filter((x) => x !== paint.id) : [...pickedColors.slice(-1), paint.id];
                      setPickedColors(next);
                      const ok = mixTarget.need.every((n) => next.includes(n)) && next.length === 2;
                      if (ok) {
                        rewardStar(`🎨 अहा! ${mixTarget.tip}`);
                        setTimeout(() => setMixIdx((i) => i + 1), 900);
                      }
                    }}
                    className={`rounded-2xl border-4 py-4 text-sm font-black text-white shadow-md cursor-pointer ${paint.bg} ${on ? 'border-slate-900 scale-95' : 'border-white'}`}
                  >
                    {paint.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activity === 'patterns' && (
          <div className="w-full max-w-md space-y-4 rounded-3xl bg-white/95 p-5 text-center shadow-2xl">
            <h2 className="text-lg font-black text-indigo-700">अर्को क्रम के आउँछ?</h2>
            <div className="flex items-center justify-center gap-2 rounded-2xl bg-indigo-50 p-4 text-4xl">
              {patternTarget.seq.map((item, i) => (
                <span key={i}>{item}</span>
              ))}
              <span className="flex h-12 w-12 items-center justify-center rounded-xl border-2 border-dashed border-indigo-400 bg-white text-2xl font-black text-indigo-600">
                ?
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {patternTarget.options.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    if (opt === patternTarget.ans) {
                      rewardStar('🚂 गज्जब! क्रम पूरा भयो!');
                      setPatternIdx((i) => i + 1);
                    } else {
                      soundFX.playFoul();
                      setFeedback('त्यो मिलेन — क्रम दोहोर्‍याएर हेरौँ!');
                    }
                  }}
                  className="flex h-20 items-center justify-center rounded-3xl border-4 border-indigo-200 bg-white text-4xl shadow-md hover:border-amber-400 active:scale-95 cursor-pointer"
                >
                  {opt}
                </button>
              ))}
            </div>
            {stars > 0 && (
              <div className="flex items-center justify-center gap-1 text-xs font-bold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                <span>तपाईंले {stars} तारा जित्नुभयो!</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
