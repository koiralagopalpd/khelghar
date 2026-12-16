import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Clock,
  Gamepad2,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import {
  createSocialGroupRoom,
  listGroupRooms,
  requestExtraGroupQuota,
  respondGroupInvite,
} from '../lib/cloudflareService';
import { triggerHaptic } from '../lib/haptics';
import type { GroupQuotaInfo, GroupRoomInvite, SocialGroupRoom, UserProfile } from '../types/game';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  onOpenGroupRoom: (groupId: string) => void;
  onInviteCountChange?: (count: number) => void;
}

export const GroupRoomsHub: React.FC<Props> = ({
  isOpen,
  onClose,
  currentUser,
  onOpenGroupRoom,
  onInviteCountChange,
}) => {
  const [rooms, setRooms] = useState<SocialGroupRoom[]>([]);
  const [incomingInvites, setIncomingInvites] = useState<GroupRoomInvite[]>([]);
  const [quota, setQuota] = useState<GroupQuotaInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [respondingInviteId, setRespondingInviteId] = useState<string | null>(null);

  const [showQuotaForm, setShowQuotaForm] = useState(false);
  const [extraWanted, setExtraWanted] = useState(1);
  const [quotaNote, setQuotaNote] = useState('');
  const [requestingQuota, setRequestingQuota] = useState(false);

  const [nowTick, setNowTick] = useState(() => Date.now());

  const loadData = useCallback(
    async (silent = false) => {
      if (!currentUser) return;
      if (!silent) setLoading(true);
      try {
        const res = await listGroupRooms();
        setRooms(res.rooms || []);
        const activeInvs = (res.incomingInvites || []).filter((i) => i.expiresAt > Date.now());
        setIncomingInvites(activeInvs);
        onInviteCountChange?.(activeInvs.length);
        setQuota(res.quota || null);
      } catch (e) {
        if (!silent) setErr(e instanceof Error ? e.message : 'Group Rooms लोड हुन सकेन।');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [currentUser, onInviteCountChange]
  );

  useEffect(() => {
    if (!isOpen || !currentUser) return;
    setErr('');
    setMsg('');
    void loadData(false);
    const timer = setInterval(() => void loadData(true), 8000);
    return () => clearInterval(timer);
  }, [isOpen, currentUser, loadData]);

  useEffect(() => {
    if (!isOpen || incomingInvites.length === 0) return;
    setNowTick(Date.now());
    const t = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [isOpen, incomingInvites.length]);

  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(''), 4000);
    return () => clearTimeout(t);
  }, [msg]);

  if (!isOpen || typeof document === 'undefined') return null;

  const activeInvites = incomingInvites.filter((inv) => inv.expiresAt > nowTick);
  const limitReached = Boolean(quota && quota.createdCount >= quota.maxGroups);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || creating) return;
    setErr('');
    setMsg('');
    setCreating(true);
    try {
      const res = await createSocialGroupRoom(newName.trim());
      triggerHaptic('success');
      setNewName('');
      setQuota(res.quota || quota);
      await loadData(true);
      if (res.room?.id) {
        onClose();
        onOpenGroupRoom(res.room.id);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Group Room बनाउन सकिएन।');
    } finally {
      setCreating(false);
    }
  };

  const handleRespond = async (inv: GroupRoomInvite, accept: boolean) => {
    if (respondingInviteId) return;
    setErr('');
    setRespondingInviteId(inv.id);
    try {
      const res = await respondGroupInvite(inv.groupId, inv.id, accept);
      triggerHaptic(accept ? 'success' : 'light');
      setIncomingInvites((prev) => prev.filter((x) => x.id !== inv.id));
      onInviteCountChange?.(Math.max(0, activeInvites.length - 1));
      if (accept && res.accepted) {
        onClose();
        onOpenGroupRoom(inv.groupId);
      } else {
        setMsg('निमन्त्रणा अस्वीकार गरियो।');
        await loadData(true);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'निमन्त्रणा जवाफ पठाउन सकिएन।');
      await loadData(true);
    } finally {
      setRespondingInviteId(null);
    }
  };

  const handleRequestQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requestingQuota) return;
    setErr('');
    setRequestingQuota(true);
    try {
      const res = await requestExtraGroupQuota(extraWanted, quotaNote.trim());
      setQuota(res.quota);
      setShowQuotaForm(false);
      setQuotaNote('');
      triggerHaptic('success');
      setMsg('✓ थप Group Room अनुमति अनुरोध Admin समक्ष पठाइयो।');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'अनुरोध पठाउन सकिएन।');
    } finally {
      setRequestingQuota(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10500] flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="animate-sheet-up flex h-[min(92dvh,760px)] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-emerald-400/25 bg-[#0D1724] text-white shadow-2xl sm:rounded-3xl">
        <header className="chautari-topbar flex shrink-0 items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-400/30">
              <Users className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-white">Group Rooms</h2>
              <p className="text-[11px] text-emerald-200/80">
                {quota
                  ? `तपाईंको कोटा: ${quota.createdCount} / ${quota.maxGroups} रुम`
                  : 'असीमित साथी · गफ, Live माइक र खेल'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadData(false)}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-slate-300 hover:bg-white/10"
              aria-label="ताजा गर्नुहोस्"
              title="ताजा गर्नुहोस्"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-slate-300 hover:bg-white/10"
              aria-label="बन्द गर्नुहोस्"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {err && (
            <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {err}
            </div>
          )}
          {msg && (
            <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">
              {msg}
            </div>
          )}

          {/* Incoming 60s Group Invites */}
          {activeInvites.length > 0 && (
            <div className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                <Clock className="h-3.5 w-3.5" /> आएका Group निमन्त्रणा ({activeInvites.length})
              </h3>
              {activeInvites.map((inv) => {
                const remMs = Math.max(0, inv.expiresAt - nowTick);
                const sec = Math.max(0, Math.ceil(remMs / 1000));
                const hrs = Math.floor(remMs / 3600000);
                const mins = Math.max(1, Math.floor((remMs % 3600000) / 60000));
                const badgeLabel = hrs >= 1 ? `${hrs} घण्टा` : sec >= 60 ? `${mins} मिनेट` : `${sec}s`;
                const busy = respondingInviteId === inv.id;
                return (
                  <div
                    key={inv.id}
                    className="rounded-2xl border border-amber-400/45 bg-gradient-to-br from-amber-500/15 to-[#141F2E] p-3.5 shadow-lg"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-white">{inv.groupName || 'Group Room'}</div>
                        <div className="mt-0.5 text-xs text-slate-300">
                          <strong>{inv.fromName}</strong> ले बोलाउनुभएको · {inv.memberCount ?? 1} सदस्य
                        </div>
                      </div>
                      <span className="shrink-0 rounded-lg bg-amber-500 px-2 py-1 font-mono text-xs font-extrabold text-slate-950">
                        {badgeLabel}
                      </span>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={busy || sec <= 0}
                        onClick={() => void handleRespond(inv, true)}
                        className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        <Check className="h-4 w-4" /> स्वीकार गर्नुहोस्
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRespond(inv, false)}
                        className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-white/10 text-xs font-semibold text-slate-200 hover:bg-rose-500/25 hover:text-rose-200 disabled:opacity-50"
                      >
                        <X className="h-4 w-4" /> अस्वीकार
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Create Group Room / Quota Request */}
          <div className="chautari-card rounded-2xl p-3.5">
            {!limitReached ? (
              <form onSubmit={handleCreate} className="space-y-2.5">
                <div className="text-xs font-bold text-emerald-200">नयाँ Group Room खोल्नुहोस्</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    maxLength={40}
                    placeholder="रुमको नाम (जस्तै: पारिवारिक चौतारी)"
                    className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#09121C] px-3 py-2.5 text-xs text-white outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    disabled={creating}
                    className="chautari-btn-primary flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    {creating ? 'बन्दैछ…' : 'बनाउनुहोस्'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-400">
                  रुम भित्र पुगेपछि जतिजना साथी पनि थप्न मिल्छ र खेलका लागि अलगै निमन्त्रणा पठाउन सकिन्छ।
                </p>
              </form>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <div className="min-w-0 flex-1 text-xs">
                    <div className="font-bold text-amber-200">
                      तपाईंको Group Room सीमा ({quota?.createdCount}/{quota?.maxGroups}) पूरा भएको छ
                    </div>
                    {quota?.requestStatus === 'pending' ? (
                      <p className="mt-1 text-slate-300">
                        ⏳ तपाईंको थप (+{quota.requestedExtraGroups}) रुम बनाउने अनुरोध Admin स्वीकृतिको प्रतीक्षामा छ।
                      </p>
                    ) : (
                      <p className="mt-1 text-slate-300">
                        थप Group Room बनाउन Admin बाट अनुमति माग्न सक्नुहुन्छ वा पुरानो रुम मेटाउन सक्नुहुन्छ।
                      </p>
                    )}
                  </div>
                </div>

                {quota?.requestStatus !== 'pending' && !showQuotaForm && (
                  <button
                    type="button"
                    onClick={() => setShowQuotaForm(true)}
                    className="w-full rounded-xl border border-amber-400/35 bg-amber-500/15 py-2.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
                  >
                    Admin बाट थप कोटा माग्नुहोस्
                  </button>
                )}

                {showQuotaForm && (
                  <form onSubmit={handleRequestQuota} className="space-y-2 rounded-xl border border-white/10 bg-[#09121C] p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300">थप कति Group चाहिन्छ?</span>
                      <input
                        type="number"
                        min={1}
                        max={5}
                        value={extraWanted}
                        onChange={(e) => setExtraWanted(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
                        className="w-16 rounded-lg border border-white/15 bg-[#131F2E] px-2 py-1 text-center text-xs font-bold text-white"
                      />
                    </div>
                    <input
                      type="text"
                      value={quotaNote}
                      onChange={(e) => setQuotaNote(e.target.value)}
                      maxLength={200}
                      placeholder="कारण लेख्नुहोस् (वैकल्पिक, जस्तै: परिवार र साथी छुट्टै)"
                      className="w-full rounded-xl border border-white/15 bg-[#131F2E] px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowQuotaForm(false)}
                        className="flex-1 rounded-xl bg-white/10 py-2 text-xs font-semibold text-slate-300"
                      >
                        रद्द
                      </button>
                      <button
                        type="submit"
                        disabled={requestingQuota}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 py-2 text-xs font-bold text-slate-950 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {requestingQuota ? 'पठाउँदैछ…' : 'अनुरोध पठाउनुहोस्'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* My Joined / Hosted Group Rooms */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-300">मेरा Group Rooms ({rooms.length})</h3>
            {rooms.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#121D2B] px-4 py-8 text-center text-xs text-slate-400">
                तपाईं अहिले कुनै Group Room मा हुनुहुन्न। माथिबाट नयाँ Group बनाउनुहोस् वा साथीको निमन्त्रणा स्वीकार गर्नुहोस्।
              </div>
            ) : (
              rooms.map((room) => {
                const isHost = room.hostUid === currentUser?.uid;
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onClose();
                      onOpenGroupRoom(room.id);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#131F2E] p-3.5 text-left transition hover:border-emerald-400/35 hover:bg-[#172536]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-bold text-white">{room.name}</span>
                        {isHost && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                            Host
                          </span>
                        )}
                        {room.activeGameRoomId && (
                          <span className="flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                            <Gamepad2 className="h-3 w-3" /> खेल चालु
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">
                        Host: {room.hostName || 'साथी'} · {room.memberCount ?? 1} सदस्य
                        {Number(room.pendingInviteCount || 0) > 0 && ` · ${room.pendingInviteCount} निमन्त्रणा प्रतीक्षामा`}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-xl bg-emerald-600/20 px-3 py-1.5 text-xs font-bold text-emerald-200">
                      खोल्नुहोस्
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </section>
    </div>,
    document.body
  );
};
