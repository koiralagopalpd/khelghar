import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  ImagePlus,
  MessageCircle,
  Plus,
  Send,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import type { StatusAuthorGroup, StatusItem, UserProfile } from '../types/game';
import {
  createImageStatus,
  createTextStatus,
  deleteStatus,
  fetchStatuses,
  fetchStatusMediaBlobUrl,
  markStatusViewed,
  sendChatMessage,
} from '../lib/cloudflareService';
import { triggerHaptic } from '../lib/haptics';
import { apiUrl } from '../lib/cloudflareAuth';

const STATUS_BG_PRESETS: Array<{ id: string; label: string; css: string }> = [
  { id: 'chautari', label: 'चौतारी', css: 'linear-gradient(135deg,#064E3B 0%,#0F766E 52%,#115E59 100%)' },
  { id: 'bhanjyang', label: 'भञ्ज्याङ', css: 'linear-gradient(135deg,#7C2D12 0%,#B45309 55%,#D97706 100%)' },
  { id: 'himal', label: 'हिमाल', css: 'linear-gradient(135deg,#1E1B4B 0%,#4338CA 55%,#6D28D9 100%)' },
  { id: 'laligurans', label: 'लालीगुराँस', css: 'linear-gradient(135deg,#881337 0%,#BE123C 55%,#E11D48 100%)' },
  { id: 'raat', label: 'शान्त रात', css: 'linear-gradient(135deg,#0F172A 0%,#1E293B 55%,#334155 100%)' },
  { id: 'hariyali', label: 'हरियाली', css: 'linear-gradient(135deg,#14532D 0%,#15803D 55%,#CA8A04 100%)' },
];

const SLIDE_DURATION_MS = 5500;

function formatRelativeNe(createdAt: number, now: number): string {
  const diffSec = Math.max(0, Math.floor((now - createdAt) / 1000));
  if (diffSec < 60) return 'भर्खरै';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} मिनेट अघि`;
  const hrs = Math.floor(mins / 60);
  return `${hrs} घण्टा अघि`;
}

function formatRemainingNe(expiresAt: number, now: number): string {
  const leftMs = Math.max(0, expiresAt - now);
  const hrs = Math.floor(leftMs / 3600000);
  if (hrs >= 1) return `${hrs} घण्टा बाँकी`;
  const mins = Math.max(1, Math.floor(leftMs / 60000));
  return `${mins} मिनेट बाँकी`;
}

async function compressImageForStatus(file: File): Promise<{ blob: Blob; contentType: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const maxSide = 1080;
        let w = img.naturalWidth || 720;
        let h = img.naturalHeight || 720;
        if (w > maxSide || h > maxSide) {
          if (w >= h) {
            h = Math.round((h * maxSide) / w);
            w = maxSide;
          } else {
            w = Math.round((w * maxSide) / h);
            h = maxSide;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objUrl);
          reject(new Error('तस्वीर प्रशोधन गर्न सकिएन।'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objUrl);
            if (!blob) {
              reject(new Error('तस्वीर कम्प्रेस गर्न सकिएन।'));
              return;
            }
            resolve({
              blob,
              contentType: 'image/jpeg',
              previewUrl: URL.createObjectURL(blob),
            });
          },
          'image/jpeg',
          0.84
        );
      } catch (e) {
        URL.revokeObjectURL(objUrl);
        reject(e);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      reject(new Error('यो तस्वीर खोल्न सकिएन।'));
    };
    img.src = objUrl;
  });
}

function StatusRingAvatar({
  name,
  avatarColor,
  avatarUrl,
  sizeClass = 'h-12 w-12',
}: {
  name: string;
  avatarColor?: string;
  avatarUrl?: string;
  sizeClass?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [avatarUrl]);
  const initial = String(name || 'स').trim().charAt(0).toUpperCase() || 'स';
  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-bold text-white ${sizeClass}`}
      style={{ backgroundColor: avatarColor || '#059669' }}
    >
      {avatarUrl && !failed ? (
        <img
          src={apiUrl(avatarUrl)}
          alt={name}
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{initial}</span>
      )}
    </div>
  );
}

export interface ChautariStatusModalProps {
  currentUser: UserProfile;
  composerOpen: boolean;
  composerTab: 'text' | 'image';
  setComposerTab: React.Dispatch<React.SetStateAction<'text' | 'image'>>;
  textInput: string;
  setTextInput: React.Dispatch<React.SetStateAction<string>>;
  selectedBg: string;
  setSelectedBg: React.Dispatch<React.SetStateAction<string>>;
  imageCaption: string;
  setImageCaption: React.Dispatch<React.SetStateAction<string>>;
  pickedImage: { blob: Blob; contentType: string; previewUrl: string } | null;
  submitting: boolean;
  composerError: string;
  setComposerError: React.Dispatch<React.SetStateAction<string>>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handleCloseComposer: () => void;
  handleFileChange: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  handlePublish: (e: React.FormEvent) => Promise<void>;
  activeGroup: StatusAuthorGroup | null;
  activeItem: StatusItem | null;
  viewerItemIdx: number;
  progress: number;
  paused: boolean;
  setPaused: React.Dispatch<React.SetStateAction<boolean>>;
  showViewersSheet: boolean;
  setShowViewersSheet: React.Dispatch<React.SetStateAction<boolean>>;
  replyDraft: string;
  setReplyDraft: React.Dispatch<React.SetStateAction<string>>;
  deletingId: string | null;
  mediaBlobCache: Record<string, string>;
  closeViewer: () => void;
  goPrevSlide: () => void;
  goNextSlide: () => void;
  handleDeleteCurrent: (item: StatusItem) => Promise<void>;
  openComposer: () => void;
  onReplyToStatus: (friendUid: string, quoteText: string) => void;
  setStatuses: React.Dispatch<React.SetStateAction<StatusItem[]>>;
  setViewerGroupIdx: React.Dispatch<React.SetStateAction<number | null>>;
}

export function useChautariStatus(currentUser: UserProfile | null, isDrawerOpen: boolean) {
  const [statuses, setStatuses] = useState<StatusItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerTab, setComposerTab] = useState<'text' | 'image'>('text');
  const [textInput, setTextInput] = useState('');
  const [selectedBg, setSelectedBg] = useState(STATUS_BG_PRESETS[0].css);
  const [imageCaption, setImageCaption] = useState('');
  const [pickedImage, setPickedImage] = useState<{ blob: Blob; contentType: string; previewUrl: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [composerError, setComposerError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [viewerGroupIdx, setViewerGroupIdx] = useState<number | null>(null);
  const [viewerItemIdx, setViewerItemIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showViewersSheet, setShowViewersSheet] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [mediaBlobCache, setMediaBlobCache] = useState<Record<string, string>>({});
  const mediaBlobCacheRef = useRef<Record<string, string>>({});
  const markedViewedRef = useRef<Set<string>>(new Set());

  const loadStatuses = useCallback(async () => {
    if (!currentUser?.uid) return;
    try {
      setLoading(true);
      const data = await fetchStatuses();
      setStatuses(Array.isArray(data.items) ? data.items : []);
    } catch {
      // Keep quiet if transient network issue
    } finally {
      setLoading(false);
    }
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!currentUser?.uid || !isDrawerOpen) return;
    void loadStatuses();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadStatuses();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [currentUser?.uid, isDrawerOpen, loadStatuses]);

  useEffect(() => {
    return () => {
      Object.values(mediaBlobCacheRef.current).forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {}
      });
    };
  }, []);

  const myUid = currentUser?.uid || '';

  const { myGroup, friendGroups, allGroups, statusByUid } = useMemo(() => {
    const map = new Map<string, StatusAuthorGroup>();
    if (!myUid) {
      return {
        myGroup: null as StatusAuthorGroup | null,
        friendGroups: [] as StatusAuthorGroup[],
        allGroups: [] as StatusAuthorGroup[],
        statusByUid: map,
      };
    }
    for (const item of statuses) {
      let g = map.get(item.uid);
      if (!g) {
        g = {
          uid: item.uid,
          displayName: item.authorName || 'साथी',
          username: item.authorUsername || '',
          avatarColor: item.authorAvatarColor || '#059669',
          avatarUrl: item.authorAvatarUrl,
          isMe: item.uid === myUid,
          items: [],
          hasUnseen: false,
          latestCreatedAt: 0,
        };
        map.set(item.uid, g);
      }
      g.items.push(item);
      if (!item.viewedByMe && item.uid !== myUid) g.hasUnseen = true;
      if (item.createdAt > g.latestCreatedAt) g.latestCreatedAt = item.createdAt;
    }

    const mine = map.get(myUid) || null;
    if (mine) mine.items.sort((a, b) => a.createdAt - b.createdAt);

    const friendsArr = Array.from(map.values())
      .filter((g) => !g.isMe)
      .map((g) => ({
        ...g,
        items: [...g.items].sort((a, b) => a.createdAt - b.createdAt),
      }))
      .sort((a, b) => {
        if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
        return b.latestCreatedAt - a.latestCreatedAt;
      });

    const combined = [...(mine ? [mine] : []), ...friendsArr];
    return { myGroup: mine, friendGroups: friendsArr, allGroups: combined, statusByUid: map };
  }, [statuses, myUid]);

  const activeGroup = viewerGroupIdx !== null ? allGroups[viewerGroupIdx] || null : null;
  const activeItem = activeGroup ? activeGroup.items[viewerItemIdx] || null : null;

  useEffect(() => {
    if (!activeItem || activeItem.kind !== 'image' || !activeItem.mediaUrl) return;
    if (mediaBlobCacheRef.current[activeItem.id]) return;
    let cancelled = false;
    void fetchStatusMediaBlobUrl(activeItem.mediaUrl)
      .then((blobUrl) => {
        if (cancelled) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        mediaBlobCacheRef.current[activeItem.id] = blobUrl;
        setMediaBlobCache((prev) => ({ ...prev, [activeItem.id]: blobUrl }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeItem?.id, activeItem?.kind, activeItem?.mediaUrl]);

  useEffect(() => {
    if (!activeItem || !myUid) return;
    if (activeItem.uid === myUid) return;
    if (activeItem.viewedByMe || markedViewedRef.current.has(activeItem.id)) return;
    markedViewedRef.current.add(activeItem.id);
    setStatuses((prev) => prev.map((s) => (s.id === activeItem.id ? { ...s, viewedByMe: true } : s)));
    void markStatusViewed(activeItem.id).catch(() => {});
  }, [activeItem, myUid]);

  const closeViewer = useCallback(() => {
    setViewerGroupIdx(null);
    setViewerItemIdx(0);
    setProgress(0);
    setShowViewersSheet(false);
    setPaused(false);
  }, []);

  const goNextSlide = useCallback(() => {
    if (viewerGroupIdx === null) return;
    const grp = allGroups[viewerGroupIdx];
    if (!grp) {
      setViewerGroupIdx(null);
      return;
    }
    if (viewerItemIdx + 1 < grp.items.length) {
      setViewerItemIdx(viewerItemIdx + 1);
      setProgress(0);
      setShowViewersSheet(false);
      return;
    }
    if (viewerGroupIdx + 1 < allGroups.length) {
      setViewerGroupIdx(viewerGroupIdx + 1);
      setViewerItemIdx(0);
      setProgress(0);
      setShowViewersSheet(false);
      return;
    }
    closeViewer();
  }, [viewerGroupIdx, viewerItemIdx, allGroups, closeViewer]);

  const goPrevSlide = useCallback(() => {
    if (viewerGroupIdx === null) return;
    if (viewerItemIdx > 0) {
      setViewerItemIdx(viewerItemIdx - 1);
      setProgress(0);
      setShowViewersSheet(false);
      return;
    }
    if (viewerGroupIdx > 0) {
      const prevGrp = allGroups[viewerGroupIdx - 1];
      setViewerGroupIdx(viewerGroupIdx - 1);
      setViewerItemIdx(Math.max(0, prevGrp.items.length - 1));
      setProgress(0);
      setShowViewersSheet(false);
      return;
    }
    setProgress(0);
  }, [viewerGroupIdx, viewerItemIdx, allGroups]);

  useEffect(() => {
    if (!activeItem || paused || showViewersSheet) return;
    setProgress(0);
    const start = performance.now();
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - start;
      const pct = Math.min(100, (elapsed / SLIDE_DURATION_MS) * 100);
      setProgress(pct);
      if (pct >= 100) {
        window.clearInterval(timer);
        goNextSlide();
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [activeItem?.id, paused, showViewersSheet, goNextSlide]);

  const openViewer = useCallback(
    (uid: string) => {
      const idx = allGroups.findIndex((g) => g.uid === uid);
      if (idx < 0) return;
      const grp = allGroups[idx];
      const firstUnseen = grp.items.findIndex((x) => !x.viewedByMe);
      setViewerGroupIdx(idx);
      setViewerItemIdx(firstUnseen >= 0 ? firstUnseen : 0);
      setProgress(0);
      setPaused(false);
      setShowViewersSheet(false);
      setReplyDraft('');
    },
    [allGroups]
  );

  const resetComposer = useCallback(() => {
    setPickedImage((prev) => {
      if (prev?.previewUrl) {
        try {
          URL.revokeObjectURL(prev.previewUrl);
        } catch {}
      }
      return null;
    });
    setTextInput('');
    setImageCaption('');
    setComposerError('');
    setSubmitting(false);
  }, []);

  const openComposer = useCallback(() => {
    resetComposer();
    setComposerOpen(true);
  }, [resetComposer]);

  const handleCloseComposer = useCallback(() => {
    resetComposer();
    setComposerOpen(false);
  }, [resetComposer]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setComposerError('');
    try {
      const compressed = await compressImageForStatus(file);
      if (pickedImage?.previewUrl) {
        try {
          URL.revokeObjectURL(pickedImage.previewUrl);
        } catch {}
      }
      setPickedImage(compressed);
      setComposerTab('image');
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'तस्वीर छान्न सकिएन।');
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setComposerError('');
    setSubmitting(true);
    try {
      if (composerTab === 'text') {
        const clean = textInput.trim();
        if (!clean) {
          setComposerError('कृपया स्टेटसमा केही लेख्नुहोस्।');
          setSubmitting(false);
          return;
        }
        await createTextStatus({ text: clean, bgCss: selectedBg });
      } else {
        if (!pickedImage) {
          setComposerError('कृपया फोटो छान्नुहोस्।');
          setSubmitting(false);
          return;
        }
        await createImageStatus(pickedImage.blob, pickedImage.contentType, imageCaption);
      }
      handleCloseComposer();
      await loadStatuses();
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'स्टेटस राख्न सकिएन।');
      setSubmitting(false);
    }
  };

  const handleDeleteCurrent = async (item: StatusItem) => {
    if (deletingId) return;
    setDeletingId(item.id);
    try {
      await deleteStatus(item.id);
      const remaining = statuses.filter((s) => s.id !== item.id);
      setStatuses(remaining);
      const myLeft = remaining.filter((s) => s.uid === myUid);
      if (!myLeft.length) {
        setViewerGroupIdx(null);
      } else if (viewerItemIdx >= myLeft.length) {
        setViewerItemIdx(myLeft.length - 1);
      }
      setShowViewersSheet(false);
    } catch {
      // ignore transient error
    } finally {
      setDeletingId(null);
    }
  };

  return {
    loading,
    myGroup,
    friendGroups,
    statusByUid,
    openViewer,
    openComposer,
    refreshStatuses: loadStatuses,
    modalState: currentUser
      ? {
          currentUser,
          composerOpen,
          composerTab,
          setComposerTab,
          textInput,
          setTextInput,
          selectedBg,
          setSelectedBg,
          imageCaption,
          setImageCaption,
          pickedImage,
          submitting,
          composerError,
          setComposerError,
          fileInputRef,
          handleCloseComposer,
          handleFileChange,
          handlePublish,
          activeGroup,
          activeItem,
          viewerItemIdx,
          progress,
          paused,
          setPaused,
          showViewersSheet,
          setShowViewersSheet,
          replyDraft,
          setReplyDraft,
          deletingId,
          mediaBlobCache,
          closeViewer,
          goPrevSlide,
          goNextSlide,
          handleDeleteCurrent,
          openComposer,
          setStatuses,
          setViewerGroupIdx,
        }
      : null,
  };
}

export const ChautariStatusModals: React.FC<ChautariStatusModalProps> = ({
  currentUser,
  composerOpen,
  composerTab,
  setComposerTab,
  textInput,
  setTextInput,
  selectedBg,
  setSelectedBg,
  imageCaption,
  setImageCaption,
  pickedImage,
  submitting,
  composerError,
  setComposerError,
  fileInputRef,
  handleCloseComposer,
  handleFileChange,
  handlePublish,
  activeGroup,
  activeItem,
  viewerItemIdx,
  progress,
  setPaused,
  showViewersSheet,
  setShowViewersSheet,
  replyDraft,
  setReplyDraft,
  deletingId,
  mediaBlobCache,
  closeViewer,
  goPrevSlide,
  goNextSlide,
  handleDeleteCurrent,
  openComposer,
  onReplyToStatus,
  setViewerGroupIdx,
}) => {
  const [sendingReaction, setSendingReaction] = useState(false);
  const [reactionFeedback, setReactionFeedback] = useState<string | null>(null);
  const reactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current);
    };
  }, []);

  const handleQuickReaction = async (emoji: string) => {
    if (!activeItem || activeItem.uid === currentUser.uid || sendingReaction) return;
    triggerHaptic('light');
    setPaused(true);
    setSendingReaction(true);
    const summary = activeItem.kind === 'image' ? '📷 फोटो स्टेटस' : activeItem.text.slice(0, 50);
    const quote = `[स्टेटस प्रतिक्रिया: "${summary}"] ${emoji}`;
    try {
      await sendChatMessage({
        sender: currentUser,
        recipientUid: activeItem.uid,
        text: quote,
      });
      setReactionFeedback(`${emoji} पठाइयो ✓`);
      if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current);
      reactionTimerRef.current = setTimeout(() => {
        setReactionFeedback(null);
      }, 1800);
    } catch {
      onReplyToStatus(activeItem.uid, quote);
      setViewerGroupIdx(null);
    } finally {
      setSendingReaction(false);
      setPaused(false);
    }
  };

  const handleSendStatusReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem || activeItem.uid === currentUser.uid) return;
    const msg = replyDraft.trim();
    const summary = activeItem.kind === 'image' ? '📷 फोटो स्टेटस' : activeItem.text.slice(0, 50);
    const quote = msg
      ? `[स्टेटस जवाफ: "${summary}"]\n${msg}`
      : `[स्टेटस प्रतिक्रिया: "${summary}"] ❤️`;
    setViewerGroupIdx(null);
    setReplyDraft('');
    onReplyToStatus(activeItem.uid, quote);
  };

  return (
    <>
      {/* Status Composer Modal */}
      {composerOpen &&
        createPortal(
          <div className="fixed inset-0 z-[1200] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
            <button
              type="button"
              aria-label="बन्द गर्नुहोस्"
              className="absolute inset-0 h-full w-full cursor-default"
              onClick={handleCloseComposer}
            />
            <form
              onSubmit={handlePublish}
              className="relative z-[1] flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-emerald-400/25 bg-[#0F1924] text-white shadow-2xl sm:rounded-3xl"
            >
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <div>
                  <h3 className="text-sm font-bold text-white">नयाँ २४ घण्टे स्टेटस</h3>
                  <p className="text-[11px] text-emerald-300/80">तपाईंको साथी सूचीमा मात्र देखिन्छ · २४ घण्टामा स्वतः हट्छ</p>
                </div>
                <button
                  type="button"
                  onClick={handleCloseComposer}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-slate-200 hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Mode Switch */}
              <div className="grid grid-cols-2 gap-2 px-4 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setComposerTab('text');
                    setComposerError('');
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                    composerTab === 'text'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-white/[0.06] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <Type className="h-3.5 w-3.5" />
                  <span>लेख कार्ड</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setComposerTab('image');
                    setComposerError('');
                    if (!pickedImage) fileInputRef.current?.click();
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                    composerTab === 'image'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-white/[0.06] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>फोटो स्टेटस</span>
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={handleFileChange}
              />

              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {composerTab === 'text' ? (
                  <>
                    <div
                      className="flex min-h-[210px] items-center justify-center rounded-2xl border border-white/15 p-5 shadow-inner"
                      style={{ background: selectedBg }}
                    >
                      <textarea
                        value={textInput}
                        onChange={(e) => setTextInput(e.target.value.slice(0, 280))}
                        placeholder="आजको विचार, शुभकामना वा सन्देश लेख्नुहोस्..."
                        rows={4}
                        maxLength={280}
                        className="w-full resize-none bg-transparent text-center text-lg font-bold leading-snug text-white placeholder:text-white/60 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {STATUS_BG_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            title={preset.label}
                            onClick={() => setSelectedBg(preset.css)}
                            className={`h-7 w-7 rounded-full border-2 transition ${
                              selectedBg === preset.css ? 'scale-110 border-white shadow' : 'border-white/25 opacity-80'
                            }`}
                            style={{ background: preset.css }}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] font-mono text-slate-400">{textInput.length}/280</span>
                    </div>
                  </>
                ) : (
                  <>
                    {pickedImage ? (
                      <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-black/60">
                        <img
                          src={pickedImage.previewUrl}
                          alt="स्टेटस प्रिभ्यु"
                          className="max-h-[280px] w-full object-contain"
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="absolute right-2.5 top-2.5 rounded-full bg-black/70 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur hover:bg-black/90"
                        >
                          फोटो बदल्नुहोस्
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex h-[200px] w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-amber-400/40 bg-amber-950/15 text-amber-200 transition hover:bg-amber-950/25"
                      >
                        <ImagePlus className="h-8 w-8" />
                        <span className="text-xs font-bold">ग्यालेरी वा क्यामेराबाट फोटो छान्नुहोस्</span>
                        <span className="text-[11px] text-slate-400">JPG, PNG वा WebP</span>
                      </button>
                    )}
                    <input
                      type="text"
                      value={imageCaption}
                      onChange={(e) => setImageCaption(e.target.value.slice(0, 160))}
                      placeholder="फोटोबारे छोटो क्याप्सन लेख्नुहोस् (ऐच्छिक)..."
                      maxLength={160}
                      className="h-10 w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 text-xs text-white placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none"
                    />
                  </>
                )}

                {composerError && (
                  <p className="rounded-xl bg-rose-500/15 px-3 py-2 text-xs text-rose-200">{composerError}</p>
                )}
              </div>

              <div className="border-t border-white/10 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                <button
                  type="submit"
                  disabled={submitting || (composerTab === 'text' ? !textInput.trim() : !pickedImage)}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-sm font-bold text-slate-950 shadow-lg transition hover:brightness-110 disabled:opacity-45"
                >
                  <Send className="h-4 w-4" />
                  <span>{submitting ? 'राखिँदैछ...' : 'स्टेटस साझा गर्नुहोस्'}</span>
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Full-Screen Story Viewer */}
      {activeGroup &&
        activeItem &&
        createPortal(
          <div
            className="fixed inset-0 z-[1300] flex flex-col bg-[#060B11] text-white select-none"
            onPointerDown={() => setPaused(true)}
            onPointerUp={() => setPaused(false)}
            onPointerCancel={() => setPaused(false)}
          >
            {/* Progress bars */}
            <div className="relative z-20 flex gap-1.5 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
              {activeGroup.items.map((it, idx) => {
                const width =
                  idx < viewerItemIdx ? '100%' : idx === viewerItemIdx ? `${progress}%` : '0%';
                return (
                  <div key={it.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
                    <div
                      className="h-full rounded-full bg-white transition-[width] duration-75"
                      style={{ width }}
                    />
                  </div>
                );
              })}
            </div>

            {/* Header */}
            <div className="relative z-20 flex items-center justify-between gap-2 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <StatusRingAvatar
                  name={activeGroup.displayName}
                  avatarColor={activeGroup.avatarColor}
                  avatarUrl={activeGroup.avatarUrl}
                  sizeClass="h-9 w-9 border border-white/25"
                />
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-white">
                    {activeGroup.isMe ? 'मेरो स्टेटस' : activeGroup.displayName}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-300">
                    <span>{formatRelativeNe(activeItem.createdAt, Date.now())}</span>
                    <span className="inline-flex items-center gap-0.5 text-emerald-300/85">
                      <Clock className="h-2.5 w-2.5" />
                      {formatRemainingNe(activeItem.expiresAt, Date.now())}
                    </span>
                  </div>
                </div>
              </div>

              <div
                className="flex shrink-0 items-center gap-1.5"
                onPointerDown={(e) => e.stopPropagation()}
              >
                {activeGroup.isMe && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setViewerGroupIdx(null);
                        openComposer();
                      }}
                      className="flex h-9 items-center gap-1 rounded-full bg-white/10 px-2.5 text-xs font-semibold text-emerald-200 hover:bg-white/20"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>थप्नुहोस्</span>
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === activeItem.id}
                      onClick={() => void handleDeleteCurrent(activeItem)}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-500/20 text-rose-200 hover:bg-rose-500/35 disabled:opacity-40"
                      title="स्टेटस मेटाउनुहोस्"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setViewerGroupIdx(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Content Area with Tap Navigation */}
            <div className="relative flex flex-1 items-center justify-center overflow-hidden px-4 py-2">
              {activeItem.kind === 'text' ? (
                <div
                  className="flex h-full max-h-[540px] w-full max-w-md items-center justify-center rounded-3xl border border-white/15 p-7 shadow-2xl"
                  style={{ background: activeItem.bgCss || STATUS_BG_PRESETS[0].css }}
                >
                  <p className="whitespace-pre-wrap break-words text-center text-2xl font-bold leading-relaxed text-white drop-shadow">
                    {activeItem.text}
                  </p>
                </div>
              ) : (
                <div className="relative flex h-full w-full max-w-lg flex-col items-center justify-center">
                  {mediaBlobCache[activeItem.id] ? (
                    <img
                      src={mediaBlobCache[activeItem.id]}
                      alt={activeItem.text || 'स्टेटस फोटो'}
                      className="max-h-full w-full rounded-2xl object-contain shadow-2xl"
                    />
                  ) : (
                    <div className="flex h-64 w-full items-center justify-center rounded-2xl bg-white/5 text-xs text-slate-300">
                      फोटो लोड हुँदैछ...
                    </div>
                  )}
                  {activeItem.text && (
                    <div className="mt-2 max-w-md rounded-2xl bg-black/75 px-4 py-2 text-center text-sm text-white backdrop-blur">
                      {activeItem.text}
                    </div>
                  )}
                </div>
              )}

              {/* Left / Right tap zones */}
              <button
                type="button"
                aria-label="अघिल्लो"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrevSlide();
                }}
                className="absolute inset-y-0 left-0 z-10 flex w-[28%] items-center justify-start pl-2 opacity-0 transition hover:opacity-100"
              >
                <span className="rounded-full bg-black/40 p-1.5 text-white">
                  <ChevronLeft className="h-5 w-5" />
                </span>
              </button>
              <button
                type="button"
                aria-label="अर्को"
                onClick={(e) => {
                  e.stopPropagation();
                  goNextSlide();
                }}
                className="absolute inset-y-0 right-0 z-10 flex w-[72%] items-center justify-end pr-2 opacity-0 transition hover:opacity-100"
              >
                <span className="rounded-full bg-black/40 p-1.5 text-white">
                  <ChevronRight className="h-5 w-5" />
                </span>
              </button>
            </div>

            {/* Footer: Viewers (if mine) or Reply Bar (if friend) */}
            <div
              className="relative z-20 border-t border-white/10 bg-black/45 px-4 py-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] backdrop-blur"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {activeGroup.isMe ? (
                <button
                  type="button"
                  onClick={() => setShowViewersSheet((prev) => !prev)}
                  className="mx-auto flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                >
                  <Eye className="h-4 w-4 text-emerald-300" />
                  <span>{activeItem.viewCount} जनाले हेर्नुभयो</span>
                </button>
              ) : (
                <div className="mx-auto max-w-md space-y-2">
                  <div className="flex items-center justify-center gap-2">
                    {(['❤️', '🔥', '😂', '👏'] as const).map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        disabled={sendingReaction}
                        onClick={() => void handleQuickReaction(emoji)}
                        className="flex min-h-[40px] min-w-[46px] items-center justify-center rounded-full border border-white/15 bg-white/10 text-lg transition hover:scale-105 hover:bg-white/20 active:scale-95 disabled:opacity-50"
                        title={`${emoji} प्रतिक्रिया पठाउनुहोस्`}
                      >
                        {emoji}
                      </button>
                    ))}
                    {reactionFeedback && (
                      <span className="rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
                        {reactionFeedback}
                      </span>
                    )}
                  </div>
                  <form onSubmit={handleSendStatusReply} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={replyDraft}
                      onFocus={() => setPaused(true)}
                      onBlur={() => setPaused(false)}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      placeholder={`${activeGroup.displayName.split(' ')[0]} लाई जवाफ पठाउनुहोस्...`}
                      className="h-10 flex-1 rounded-full border border-white/20 bg-white/10 px-4 text-xs text-white placeholder:text-slate-300 focus:border-emerald-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-emerald-500 px-4 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>जवाफ</span>
                    </button>
                  </form>
                </div>
              )}
            </div>

            {/* Viewers Drawer for Author */}
            {showViewersSheet && activeGroup.isMe && (
              <div
                className="fixed inset-x-0 bottom-0 z-30 mx-auto max-h-[55dvh] w-full max-w-md overflow-hidden rounded-t-3xl border-t border-emerald-400/25 bg-[#101B27] shadow-2xl"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <Eye className="h-4 w-4 text-emerald-300" />
                    <span>हेर्ने साथीहरू ({activeItem.viewers?.length || 0})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowViewersSheet(false)}
                    className="rounded-full bg-white/10 px-2.5 py-1 text-xs text-slate-200"
                  >
                    बन्द ✕
                  </button>
                </div>
                <div className="max-h-[42dvh] space-y-2 overflow-y-auto p-3">
                  {!activeItem.viewers?.length ? (
                    <p className="py-6 text-center text-xs text-slate-400">अहिलेसम्म कसैले हेरेका छैनन्।</p>
                  ) : (
                    activeItem.viewers.map((v) => (
                      <div
                        key={v.uid}
                        className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-2"
                      >
                        <div className="flex items-center gap-2.5">
                          <StatusRingAvatar
                            name={v.displayName}
                            avatarColor={v.avatarColor}
                            avatarUrl={v.avatarUrl}
                            sizeClass="h-8 w-8"
                          />
                          <span className="text-xs font-semibold text-white">{v.displayName}</span>
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {formatRelativeNe(v.viewedAt, Date.now())}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
