import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';

export const QUICK_CHAT_CHIPS = [
  '👏 वाः!',
  '😂 हाहा!',
  '🔥 कडा!',
  '🙏 नमस्ते!',
  '😮 अरे!',
  '⚡ छिटो!',
];

interface TriggerProps {
  onSend: (text: string) => void;
  align?: 'left' | 'right';
}

export const InGameChatTrigger: React.FC<TriggerProps> = ({ onSend, align = 'right' }) => {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    const handleOutside = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', handleOutside);
    };
  }, [open]);

  const sendAndClose = (val: string) => {
    const clean = val.trim();
    if (!clean) return;
    onSend(clean);
    setText('');
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative flex items-center shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="म्यासेज पठाउनुहोस्"
        aria-label="म्यासेज पठाउनुहोस्"
        className={`p-1 rounded-md transition-colors cursor-pointer ${
          open
            ? 'bg-amber-500 text-white'
            : 'bg-white/10 hover:bg-amber-500/30 text-amber-200'
        }`}
      >
        <MessageCircle className="w-3.5 h-3.5" />
      </button>

      {open && (
        <div
          className={`absolute bottom-full ${
            align === 'left' ? 'left-0' : 'right-0'
          } mb-2 w-64 max-w-[82vw] bg-[#19120D]/95 border border-amber-400/50 rounded-xl p-2 shadow-2xl z-40 space-y-2 backdrop-blur-sm`}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-amber-200">छिटो म्यासेज</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-0.5 rounded hover:bg-white/10 text-[#A89682] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1">
            {QUICK_CHAT_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => sendAndClose(chip)}
                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-amber-600/40 border border-white/10 text-[11px] text-[#FAF5EB] cursor-pointer transition-colors"
              >
                {chip}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendAndClose(text);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              ref={inputRef}
              type="text"
              maxLength={100}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="छोटो म्यासेज लेख्नुहोस्..."
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-black/50 border border-white/15 text-xs text-[#FAF5EB] focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              disabled={!text.trim()}
              className="p-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white cursor-pointer shrink-0"
              aria-label="पठाउनुहोस्"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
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
      className={`absolute ${posClass} z-30 pointer-events-none max-w-[180px] sm:max-w-[220px] px-2.5 py-1 rounded-xl bg-amber-500 text-[#120E0B] font-semibold text-xs shadow-[0_4px_16px_rgba(0,0,0,0.55)] border border-amber-200 whitespace-nowrap truncate animate-bounce`}
      style={{ animationIterationCount: 2, animationDuration: '0.45s' }}
    >
      {text}
    </div>
  );
};
