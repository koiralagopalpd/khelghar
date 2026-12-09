import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, CalendarClock, Cake, Trash2, X, Plus, Send, Copy, Check, Bell } from 'lucide-react';
import type { FriendBirthdayItem, FriendEventItem, SavedMessageItem, ScheduledMessageItem, UserProfile } from '../types/game';
import {
  cancelScheduledMessage,
  createFriendEvent,
  createScheduledMessage,
  deleteFriendEvent,
  deleteSavedMessage,
  getFriendEvents,
  getSavedMessages,
  getScheduledMessages,
  saveMessageBookmark,
} from '../lib/cloudflareService';
import { triggerHaptic } from '../lib/haptics';

type TabKey = 'saved' | 'scheduled' | 'events';

type Props = {
  open: boolean;
  onClose: () => void;
  friends: UserProfile[];
  initialTab?: TabKey;
  defaultFriendUid?: string;
  defaultDraftText?: string;
  onOpenChatWithFriend?: (friend: UserProfile) => void;
};

function toLocalDateTimeInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const ChatProductivityModal: React.FC<Props> = ({
  open,
  onClose,
  friends,
  initialTab = 'saved',
  defaultFriendUid = '',
  defaultDraftText = '',
  onOpenChatWithFriend,
}) => {
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const [savedItems, setSavedItems] = useState<SavedMessageItem[]>([]);
  const [newNote, setNewNote] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [scheduledItems, setScheduledItems] = useState<ScheduledMessageItem[]>([]);
  const [schedFriendUid, setSchedFriendUid] = useState(defaultFriendUid);
  const [schedText, setSchedText] = useState(defaultDraftText);
  const [schedDateTime, setSchedDateTime] = useState(() => toLocalDateTimeInput(Date.now() + 15 * 60000));

  const [events, setEvents] = useState<FriendEventItem[]>([]);
  const [friendBirthdays, setFriendBirthdays] = useState<FriendBirthdayItem[]>([]);
  const [evFriendUid, setEvFriendUid] = useState(defaultFriendUid);
  const [evTitle, setEvTitle] = useState('');
  const [evType, setEvType] = useState<'birthday' | 'anniversary' | 'meeting' | 'reminder'>('birthday');
  const [evDate, setEvDate] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [evRemindTime, setEvRemindTime] = useState(() => toLocalDateTimeInput(Date.now() + 86400000));
  const [evNotes, setEvNotes] = useState('');

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [s, sc, fe] = await Promise.all([
        getSavedMessages(),
        getScheduledMessages(),
        getFriendEvents(),
      ]);
      setSavedItems(s);
      setScheduledItems(sc);
      setEvents(fe.items || []);
      setFriendBirthdays(fe.friendBirthdays || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'विवरण लोड गर्न सकिएन।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    if (defaultFriendUid) {
      setSchedFriendUid(defaultFriendUid);
      setEvFriendUid(defaultFriendUid);
    } else if (friends[0]?.uid) {
      setSchedFriendUid((p) => p || friends[0].uid);
    }
    if (defaultDraftText) setSchedText(defaultDraftText);
    setStatusMsg('');
    void loadAll();
  }, [open, initialTab, defaultFriendUid, defaultDraftText]);

  const upcomingFriendBirthdays = useMemo(() => {
    const today = new Date();
    const curYear = today.getFullYear();
    return friendBirthdays
      .map((fb) => {
        const [, mm, dd] = fb.birthday.split('-').map(Number);
        if (!mm || !dd) return null;
        let next = new Date(curYear, mm - 1, dd, 8, 0, 0);
        if (next.getTime() < today.getTime() - 86400000) {
          next = new Date(curYear + 1, mm - 1, dd, 8, 0, 0);
        }
        const daysLeft = Math.max(0, Math.ceil((next.getTime() - today.getTime()) / 86400000));
        return { ...fb, nextTs: next.getTime(), daysLeft };
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [friendBirthdays]);

  const handleAddSavedNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newNote.trim();
    if (!text) return;
    setError('');
    try {
      await saveMessageBookmark({ content: text, sourceSenderName: 'मेरो नोट', payloadKind: 'note' });
      triggerHaptic('success');
      setNewNote('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'सेभ गर्न सकिएन।');
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const sendAt = new Date(schedDateTime).getTime();
    if (!schedFriendUid || !schedText.trim() || !Number.isFinite(sendAt)) {
      setError('साथी, सन्देश र सही समय छान्नुहोस्।');
      return;
    }
    setError('');
    try {
      await createScheduledMessage({ recipientUid: schedFriendUid, text: schedText.trim(), sendAt });
      triggerHaptic('success');
      setSchedText('');
      setStatusMsg('✓ निर्धारित समयमा Auto-Send सेट भयो!');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto-Send सेट गर्न सकिएन।');
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const remindAt = new Date(evRemindTime).getTime();
    if (!evTitle.trim() || !evDate || !Number.isFinite(remindAt)) {
      setError('शीर्षक, मिति र रिमाइन्डर समय आवश्यक छ।');
      return;
    }
    setError('');
    try {
      await createFriendEvent({
        friendUid: evFriendUid,
        title: evTitle.trim(),
        eventType: evType,
        eventDate: evDate,
        remindAt,
        repeatYearly: evType === 'birthday',
        notes: evNotes.trim(),
      });
      triggerHaptic('success');
      setEvTitle('');
      setEvNotes('');
      setStatusMsg('✓ रिमाइन्डर सुरक्षित भयो! समय हुँदा Notification आउनेछ।');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'रिमाइन्डर सेभ गर्न सकिएन।');
    }
  };

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[15700] flex items-end justify-center bg-black/80 sm:items-center sm:p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="animate-sheet-up flex h-[min(90dvh,720px)] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-emerald-400/25 bg-[#121B26] text-white shadow-2xl sm:rounded-3xl">
        <header className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#162130] px-4 py-3.5">
          <div>
            <h2 className="text-base font-bold">मेरो भण्डार र समय तालिका</h2>
            <p className="text-[11px] text-slate-400">सेभ म्यासेज · Auto-Send · Birthday रिमाइन्डर</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-slate-300 hover:bg-white/10"
            aria-label="बन्द गर्नुहोस्"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex shrink-0 border-b border-white/10 bg-[#0E1621] p-1.5 text-xs font-bold">
          <button
            type="button"
            onClick={() => setTab('saved')}
            className={`flex flex-1 items-center justify-center gap-1 rounded-xl py-2 ${
              tab === 'saved' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" /> सेभ ({savedItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('scheduled')}
            className={`flex flex-1 items-center justify-center gap-1 rounded-xl py-2 ${
              tab === 'scheduled' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <CalendarClock className="h-3.5 w-3.5" /> Auto-Send ({scheduledItems.filter((s) => s.status === 'pending').length})
          </button>
          <button
            type="button"
            onClick={() => setTab('events')}
            className={`flex flex-1 items-center justify-center gap-1 rounded-xl py-2 ${
              tab === 'events' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Cake className="h-3.5 w-3.5" /> Birthday ({events.length + upcomingFriendBirthdays.length})
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {error && (
            <div className="mb-3 rounded-xl border border-rose-400/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">{error}</div>
          )}
          {statusMsg && (
            <div className="mb-3 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">{statusMsg}</div>
          )}

          {tab === 'saved' && (
            <div className="space-y-4">
              <form onSubmit={handleAddSavedNote} className="flex gap-2">
                <input
                  type="text"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="आफ्नै महत्त्वपूर्ण नोट वा म्यासेज सेभ गर्नुहोस्…"
                  className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0E1621] px-3 py-2.5 text-xs text-white placeholder:text-slate-500"
                />
                <button
                  type="submit"
                  className="flex shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-bold text-white"
                >
                  <Plus className="h-4 w-4" /> सेभ
                </button>
              </form>

              {loading && savedItems.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">लोड हुँदैछ…</p>
              ) : savedItems.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">
                  कुनै सेभ म्यासेज छैन। च्याटमा म्यासेज थिचेर "📌 सेभ" गर्न सक्नुहुन्छ।
                </p>
              ) : (
                <div className="space-y-2.5">
                  {savedItems.map((item) => (
                    <div key={item.id} className="rounded-2xl border border-white/10 bg-[#15202E] p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-semibold text-emerald-300">
                            {item.sourceSenderName || 'सेभ गरिएको'} · {new Date(item.createdAt).toLocaleString()}
                          </div>
                          <p className="mt-1 break-words text-xs leading-relaxed text-slate-100">{item.content}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(item.content).then(() => {
                                setCopiedId(item.id);
                                setTimeout(() => setCopiedId(null), 1500);
                              });
                            }}
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-slate-300 hover:bg-white/10"
                            title="कपी गर्नुहोस्"
                          >
                            {copiedId === item.id ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteSavedMessage(item.id).then(loadAll)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-rose-300 hover:bg-rose-500/20"
                            title="हटाउनुहोस्"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'scheduled' && (
            <div className="space-y-4">
              <form onSubmit={handleCreateSchedule} className="space-y-3 rounded-2xl border border-white/10 bg-[#15202E] p-3.5">
                <div className="text-xs font-bold text-emerald-300">निर्धारित समयमा स्वतः सन्देश पठाउनुहोस्</div>
                <select
                  value={schedFriendUid}
                  onChange={(e) => setSchedFriendUid(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#0E1621] px-3 py-2 text-xs text-white"
                >
                  <option value="">साथी छान्नुहोस्…</option>
                  {friends.map((f) => (
                    <option key={f.uid} value={f.uid}>
                      {f.displayName} (@{f.username})
                    </option>
                  ))}
                </select>
                <textarea
                  rows={2}
                  value={schedText}
                  onChange={(e) => setSchedText(e.target.value)}
                  placeholder="जस्तै: जन्मदिनको धेरै धेरै शुभकामना! 🎉"
                  className="w-full rounded-xl border border-white/15 bg-[#0E1621] px-3 py-2 text-xs text-white placeholder:text-slate-500"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: '+५ मिनेट', ms: 5 * 60000 },
                    { label: '+१ घण्टा', ms: 60 * 60000 },
                    { label: 'भोलि ८ बजे', ms: (() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return d.getTime() - Date.now(); })() },
                  ].map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      onClick={() => setSchedDateTime(toLocalDateTimeInput(Date.now() + q.ms))}
                      className="rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-200"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="datetime-local"
                    value={schedDateTime}
                    onChange={(e) => setSchedDateTime(e.target.value)}
                    className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0E1621] px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white"
                  >
                    <Send className="h-3.5 w-3.5" /> समय तोक्नुहोस्
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {scheduledItems.map((job) => (
                  <div key={job.id} className="flex items-start justify-between gap-2 rounded-2xl border border-white/10 bg-[#15202E] p-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-white">{job.recipientName}</span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                            job.status === 'sent'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : job.status === 'failed'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-500/20 text-amber-200'
                          }`}
                        >
                          {job.status === 'sent' ? 'पठाइयो' : job.status === 'failed' ? 'असफल' : 'प्रतीक्षारत'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-200">{job.text}</p>
                      <p className="mt-1 text-[11px] text-slate-400">समय: {new Date(job.sendAt).toLocaleString()}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void cancelScheduledMessage(job.id).then(loadAll)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5 text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'events' && (
            <div className="space-y-4">
              {upcomingFriendBirthdays.length > 0 && (
                <div className="space-y-2 rounded-2xl border border-amber-400/25 bg-amber-500/10 p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
                    <Cake className="h-4 w-4" /> साथीहरूको जन्मदिन
                  </div>
                  {upcomingFriendBirthdays.map((fb) => (
                    <div key={fb.uid} className="flex items-center justify-between gap-2 rounded-xl bg-[#0E1621]/70 px-3 py-2 text-xs">
                      <div>
                        <span className="font-bold text-white">{fb.displayName}</span>
                        <span className="ml-2 text-[11px] text-amber-300">
                          {fb.daysLeft === 0 ? '🎉 आज जन्मदिन!' : `${fb.daysLeft} दिन बाँकी (${fb.birthday})`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSchedFriendUid(fb.uid);
                          setSchedText(`जन्मदिनको लाखौँ शुभकामना ${fb.displayName}! 🎂🎉`);
                          setSchedDateTime(toLocalDateTimeInput(Math.max(Date.now() + 60000, fb.nextTs)));
                          setTab('scheduled');
                        }}
                        className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950"
                      >
                        Wish सेट
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleCreateEvent} className="space-y-2.5 rounded-2xl border border-white/10 bg-[#15202E] p-3.5">
                <div className="text-xs font-bold text-emerald-300">नयाँ Birthday वा Event रिमाइन्डर थप्नुहोस्</div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={evType}
                    onChange={(e) => setEvType(e.target.value as any)}
                    className="rounded-xl border border-white/15 bg-[#0E1621] px-2.5 py-2 text-xs text-white"
                  >
                    <option value="birthday">🎂 जन्मदिन (वार्षिक)</option>
                    <option value="anniversary">💐 विशेष दिन</option>
                    <option value="meeting">🤝 भेटघाट / काम</option>
                    <option value="reminder">🔔 सामान्य रिमाइन्डर</option>
                  </select>
                  <select
                    value={evFriendUid}
                    onChange={(e) => setEvFriendUid(e.target.value)}
                    className="rounded-xl border border-white/15 bg-[#0E1621] px-2.5 py-2 text-xs text-white"
                  >
                    <option value="">व्यक्तिगत / सबै</option>
                    {friends.map((f) => (
                      <option key={f.uid} value={f.uid}>
                        {f.displayName}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  type="text"
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                  placeholder="कार्यक्रमको नाम (जस्तै: दाइको जन्मदिन)"
                  className="w-full rounded-xl border border-white/15 bg-[#0E1621] px-3 py-2 text-xs text-white placeholder:text-slate-500"
                />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">कार्यक्रम मिति</label>
                    <input
                      type="date"
                      value={evDate}
                      onChange={(e) => setEvDate(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-[#0E1621] px-2.5 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Notification समय</label>
                    <input
                      type="datetime-local"
                      value={evRemindTime}
                      onChange={(e) => setEvRemindTime(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-[#0E1621] px-2.5 py-2 text-xs text-white"
                    />
                  </div>
                </div>
                <input
                  type="text"
                  value={evNotes}
                  onChange={(e) => setEvNotes(e.target.value)}
                  placeholder="थप टिपोट (वैकल्पिक)"
                  className="w-full rounded-xl border border-white/15 bg-[#0E1621] px-3 py-2 text-xs text-white placeholder:text-slate-500"
                />
                <button
                  type="submit"
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white"
                >
                  <Bell className="h-3.5 w-3.5" /> रिमाइन्डर सेट गर्नुहोस्
                </button>
              </form>

              <div className="space-y-2">
                {events.map((ev) => (
                  <div key={ev.id} className="flex items-start justify-between gap-2 rounded-2xl border border-white/10 bg-[#15202E] p-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white">{ev.title}</span>
                        {ev.repeatYearly && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-200">वार्षिक</span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {ev.friendName ? `${ev.friendName} · ` : ''}
                        सूचना: {new Date(ev.remindAt).toLocaleString()}
                      </p>
                      {ev.notes && <p className="mt-1 text-xs text-slate-300">{ev.notes}</p>}
                    </div>
                    <div className="flex items-center gap-1">
                      {ev.friendUid && onOpenChatWithFriend && (
                        <button
                          type="button"
                          onClick={() => {
                            const f = friends.find((x) => x.uid === ev.friendUid);
                            if (f) {
                              onClose();
                              onOpenChatWithFriend(f);
                            }
                          }}
                          className="rounded-lg bg-emerald-600/20 px-2 py-1 text-[11px] font-semibold text-emerald-200"
                        >
                          च्याट
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void deleteFriendEvent(ev.id).then(loadAll)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-rose-300 hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>,
    document.body
  );
};
