import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Image as ImageIcon, RotateCcw, X } from 'lucide-react';
import { sanitizeWallpaperCss, sanitizeWallpaperImageUrl } from '../lib/cloudflareAuth';
import { WallpaperPreset, WallpaperQuota } from '../types/game';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  wallpapers: WallpaperPreset[];
  activeWallpaperId: string;
  hasCustomRoomOverride?: boolean;
  quota?: WallpaperQuota | null;
  onSelect: (wallpaperId: string) => Promise<void>;
}

export const WallpaperPickerModal: React.FC<Props> = ({
  isOpen,
  onClose,
  title = 'कोठाको Wallpaper छान्नुहोस्',
  wallpapers,
  activeWallpaperId,
  hasCustomRoomOverride = false,
  quota,
  onSelect,
}) => {
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  if (!isOpen || typeof document === 'undefined') return null;

  const limitReached = quota ? quota.dailyLimit <= 0 || quota.remainingToday <= 0 : false;

  const applyWallpaper = async (id: string) => {
    if (savingId !== null) return;
    setSavingId(id || '__reset__');
    setError('');
    try {
      await onSelect(id);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Wallpaper लागू गर्न सकिएन।');
    } finally {
      setSavingId(null);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10850] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && savingId === null) onClose();
      }}
    >
      <section className="animate-sheet-up flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-white/15 bg-[#121C29] pb-[max(1rem,env(safe-area-inset-bottom))] text-white shadow-2xl sm:rounded-3xl sm:pb-4">
        <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300">
              <ImageIcon className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-white">{title}</h3>
              {quota && (
                <p
                  className={`text-[11px] font-medium ${
                    limitReached ? 'text-rose-300' : 'text-emerald-300/90'
                  }`}
                >
                  {quota.dailyLimit <= 0
                    ? 'Wallpaper परिवर्तन हाल बन्द छ'
                    : `आज बाँकी परिवर्तन: ${quota.remainingToday}/${quota.dailyLimit}`}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={savingId !== null}
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-slate-300 hover:bg-white/10"
            aria-label="बन्द गर्नुहोस्"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {error && (
            <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {hasCustomRoomOverride && (
            <button
              type="button"
              disabled={savingId !== null || limitReached}
              onClick={() => void applyWallpaper('')}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-45"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{savingId === '__reset__' ? 'फर्काइँदै…' : 'Profile को Default Wallpaper प्रयोग गर्नुहोस्'}</span>
            </button>
          )}

          {wallpapers.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">कुनै Wallpaper उपलब्ध छैन।</p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {wallpapers.map((wp) => {
                const isSelected = activeWallpaperId === wp.id;
                const isSaving = savingId === wp.id;
                return (
                  <button
                    key={wp.id}
                    type="button"
                    disabled={savingId !== null || (!isSelected && limitReached)}
                    onClick={() => void applyWallpaper(wp.id)}
                    className={`relative flex h-24 cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border p-2.5 text-left transition ${
                      isSelected
                        ? 'border-emerald-400 ring-2 ring-emerald-400/35'
                        : 'border-white/12 hover:border-white/30'
                    } disabled:opacity-60`}
                    style={{
                      background: sanitizeWallpaperImageUrl(wp.imageUrl)
                        ? `linear-gradient(180deg, rgba(10,16,24,0.35), rgba(10,16,24,0.82)), url(${sanitizeWallpaperImageUrl(wp.imageUrl)}) center/cover no-repeat`
                        : sanitizeWallpaperCss(wp.bgCss),
                    }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-white/50 shadow"
                        style={{ backgroundColor: wp.accentColor }}
                      />
                      {isSelected && (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white shadow">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-1">
                        <span
                          className="h-2 w-6 rounded-full opacity-90"
                          style={{ backgroundColor: wp.bubblePeer }}
                        />
                        <span
                          className="ml-auto h-2 w-6 rounded-full opacity-95"
                          style={{ backgroundColor: wp.bubbleMe }}
                        />
                      </div>
                      <span className="block truncate text-xs font-semibold text-white drop-shadow">
                        {isSaving ? 'लागू हुँदै…' : wp.name}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>,
    document.body
  );
};
