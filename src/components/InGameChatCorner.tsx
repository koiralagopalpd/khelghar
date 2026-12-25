import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle, X } from 'lucide-react';

export const QUICK_CHAT_CHIPS = [
  '👏 वाः! राम्रो चाल!',
  '🔥 कडा खेल!',
  '😂 हाहा!',
  '🙏 नमस्ते साथीहरू!',
  '😮 अरे बाप रे!',
  '💪 सकिन्छ!',
  '🍀 शुभकामना!',
  '👍 राम्रो भयो!',
  '😅 झण्डै!',
  '🎯 अब मेरो पालो!',
  '⏳ एकछिन पर्खनुहोस्',
  '⚡ छिटो चाल चलौँ',
  '🤝 राम्रो खेलौँ',
  '😎 म तयार छु!',
  '🥳 रमाइलो हुँदैछ!',
  '😔 यो चाल छुट्यो',
  '👏 तपाईंको पालो!',
  '🧠 सोच्दैछु...',
  '🏆 जित नजिक छ!',
  '❤️ धन्यवाद!',
  '🔄 फेरि खेलौँ!',
  '👋 पछि भेटौँला!',
  '😄 मजा आयो!',
  '🎮 खेल सुरु गरौँ!',
];

interface TriggerProps {
  onSend: (text: string) => void;
  align?: 'left' | 'right';
  placement?: 'up' | 'down';
  allowTyping?: boolean;
}

export const InGameChatTrigger: React.FC<TriggerProps> = ({
  onSend,
  align = 'right',
  placement,
  allowTyping = false,
}) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const [popupStyle, setPopupStyle] = useState<React.CSSProperties>({});
  const [listMaxHeight, setListMaxHeight] = useState<number>(220);

  const sendAndClose = (val: string) => {
    onSend(val);
    setOpen(false);
  };

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn || typeof window === 'undefined') return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rootStyle = getComputedStyle(document.documentElement);
    const safeTop = Math.max(8, parseFloat(rootStyle.getPropertyValue('--gchautari-safe-top')) || 0) + 6;
    const safeBottom = Math.max(8, parseFloat(rootStyle.getPropertyValue('--gchautari-safe-bottom')) || 0) + 6;

    const popupW = Math.min(272, vw - 16);
    const rawLeft = align === 'left' ? rect.left : rect.right - popupW;
    const left = Math.max(8, Math.min(vw - popupW - 8, rawLeft));

    const spaceAbove = rect.top - safeTop - 8;
    const spaceBelow = vh - safeBottom - rect.bottom - 8;
    const shouldOpenDown =
      placement === 'down'
        ? spaceBelow >= 160 || spaceBelow >= spaceAbove
        : placement === 'up'
          ? spaceAbove < 240 && spaceBelow > spaceAbove
          : rect.top < vh * 0.45 || spaceAbove < 260;

    const availHeight = Math.max(150, Math.min(360, shouldOpenDown ? spaceBelow : spaceAbove));
    const chromeHeight = allowTyping ? 112 : 66;
    setListMaxHeight(Math.max(84, availHeight - chromeHeight));

    if (shouldOpenDown) {
      setPopupStyle({
        position: 'fixed',
        top: Math.max(safeTop, rect.bottom + 6),
        left,
        width: popupW,
        maxHeight: availHeight,
        zIndex: 16000,
      });
    } else {
      setPopupStyle({
        position: 'fixed',
        bottom: Math.max(safeBottom, vh - rect.top + 6),
        left,
        width: popupW,
        maxHeight: availHeight,
        zIndex: 16000,
      });
    }
  }, [align, placement, allowTyping]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => updatePosition();
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (triggerRef.current?.contains(target) || popupRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, updatePosition]);

  return (
    <div className="relative flex items-center shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="छिटो सन्देश पठाउनुहोस्"
        aria-label="छिटो सन्देश पठाउनुहोस्"
        className={`p-1.5 rounded-md transition-colors cursor-pointer ${
          open
            ? 'bg-emerald-500 text-white'
            : 'bg-white/10 hover:bg-emerald-500/30 text-emerald-200'
        }`}
      >
        <MessageCircle className="w-3.5 h-3.5" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popupRef}
            style={popupStyle}
            className="flex flex-col bg-[#141E2B]/98 border border-emerald-400/45 rounded-xl p-2.5 shadow-2xl backdrop-blur-md overflow-hidden"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
              <span className="text-[11px] font-semibold text-emerald-200">💬 तयार सन्देश छान्नुहोस्</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-0.5 rounded hover:bg-white/10 text-slate-400 cursor-pointer"
                aria-label="बन्द गर्नुहोस्"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {allowTyping && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const value = draft.trim();
                  if (!value) return;
                  sendAndClose(value);
                  setDraft('');
                }}
                className="flex gap-1.5 mb-2 shrink-0"
              >
                <input
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  maxLength={240}
                  placeholder="साथीहरूलाई सन्देश लेख्नुहोस्…"
                  className="min-w-0 flex-1 rounded-lg bg-[#0E141B] border border-white/15 px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  className="rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
                >
                  पठाउनुहोस्
                </button>
              </form>
            )}
            <div
              style={{ maxHeight: listMaxHeight }}
              className="grid grid-cols-2 gap-1.5 overflow-y-auto overscroll-contain pr-0.5"
            >
              {QUICK_CHAT_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => sendAndClose(chip)}
                  className="min-h-9 px-2 py-1.5 rounded-lg bg-white/10 hover:bg-emerald-600/35 active:bg-emerald-600/55 border border-white/10 text-[11px] leading-snug text-left text-slate-100 cursor-pointer transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>
            <div className="text-[10px] text-slate-400 text-center mt-2 shrink-0">
              {allowTyping ? 'लेखेर वा तयार सन्देशबाट पठाउनुहोस्' : 'किबोर्ड नखोली एकै ट्यापमा पठाउनुहोस्'}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

interface BubbleProps {
  text?: string | null;
  side: 'top' | 'bottom' | 'left' | 'right';
  align?: 'left' | 'center' | 'right';
}

export const InGameSpeechBubble: React.FC<BubbleProps> = ({ text, side, align = 'center' }) => {
  if (!text) return null;

  const horizAlign =
    align === 'left'
      ? 'left-1'
      : align === 'right'
      ? 'right-1'
      : 'left-1/2 -translate-x-1/2';

  const posClass =
    side === 'top'
      ? `top-full ${horizAlign} mt-1.5`
      : side === 'bottom'
      ? `bottom-full ${align === 'center' ? 'right-1' : horizAlign} mb-1.5`
      : side === 'left'
      ? 'left-full top-1/2 -translate-y-1/2 ml-1.5'
      : 'right-full top-1/2 -translate-y-1/2 mr-1.5';

  return (
    <div
      className={`absolute ${posClass} z-30 pointer-events-none max-w-[180px] sm:max-w-[220px] px-2.5 py-1 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs shadow-[0_4px_16px_rgba(0,0,0,0.55)] border border-emerald-200 whitespace-nowrap truncate animate-bounce`}
      style={{ animationIterationCount: 2, animationDuration: '0.45s' }}
    >
      {text}
    </div>
  );
};
