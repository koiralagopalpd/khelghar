import React, { useEffect, useMemo, useState } from 'react';
import { Users, UserPlus, Lock, Trash2, Plus, Edit3, Check, X } from 'lucide-react';
import type { FriendRequest } from '../types/game';
import { cloudflareRequest as api } from '../lib/cloudflareAuth';

function parseBullets(raw: string | undefined): string[] {
  if (!raw) return [];
  return String(raw)
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[•*-]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}

function serializeBullets(items: string[]): string {
  return items
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => `• ${item}`)
    .join('\n');
}

type Member = {
  id: string;
  uid: string | null;
  role: 'parent' | 'child';
  relation: string;
  displayName: string;
  status: 'pending' | 'accepted';
  invitedBy: string | null;
  invitedToUid: string | null;
  grade: string;
  dailyMinutes: number;
  gameMinutesUsed?: number;
  gameMinutesRemaining?: number;
};

type Family = {
  id: string;
  pinConfigured: boolean;
  sharedKnowledge?: string;
  familyRules?: string;
  members: Member[];
};

export default function FamilyProfilePanel({ uid }: { uid: string }) {
  const [families, setFamilies] = useState<Family[]>([]);
  const [friends, setFriends] = useState<FriendRequest[]>([]);
  const [name, setName] = useState('');
  const [grade, setGrade] = useState('');
  const [ownRelation, setOwnRelation] = useState('father');
  const [targetRelation, setTargetRelation] = useState('mother');
  const [targetUid, setTargetUid] = useState('');
  const [pin, setPin] = useState('');
  const [oldPin, setOldPin] = useState('');
  const [childPin, setChildPin] = useState('');
  const [minutesByChild, setMinutesByChild] = useState<Record<string, string>>({});
  const [extra] = useState('15');
  const [knowledgeBullets, setKnowledgeBullets] = useState<string[]>([]);
  const [ruleBullets, setRuleBullets] = useState<string[]>([]);
  const [newKnowledgeInput, setNewKnowledgeInput] = useState('');
  const [newRuleInput, setNewRuleInput] = useState('');
  const [editingBullet, setEditingBullet] = useState<{ kind: 'knowledge' | 'rule'; index: number; value: string } | null>(null);
  const [confirmDeleteChildId, setConfirmDeleteChildId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    const [f, fr] = await Promise.all([api('/family'), api('/data/friendRequests')]);
    setFamilies(f.families || []);
    const mine =
      (f.families || []).find((x: Family) => x.members.some((m: Member) => m.uid === uid && m.role === 'parent')) ||
      (f.families || [])[0];
    setKnowledgeBullets(parseBullets(mine?.sharedKnowledge));
    setRuleBullets(parseBullets(mine?.familyRules));
    setFriends(
      (fr.items || []).filter((x: FriendRequest) => x.status === 'accepted' && (x.fromUid === uid || x.toUid === uid))
    );
  };

  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, [uid]);

  const family = families.find((f) => f.members.some((m) => m.uid === uid && m.role === 'parent')) || families[0];
  const parents = family?.members.filter((m) => m.role === 'parent') || [];
  const children = family?.members.filter((m) => m.role === 'child') || [];
  const pending = family?.members.filter((m) => m.status === 'pending') || [];

  const friendOptions = useMemo(() => {
    const map = new Map<string, string>();
    friends.forEach((f) => {
      const other =
        f.fromUid === uid
          ? { uid: f.toUid, name: f.toDisplayName || f.toUsername }
          : { uid: f.fromUid, name: f.fromDisplayName || f.fromUsername };
      map.set(other.uid, other.name);
    });
    return [...map.entries()];
  }, [friends, uid]);

  const run = async (action: string, data: Record<string, unknown> = {}, successMsg = 'सेभ भयो।') => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('/family', 'POST', { action, ...data });
      if (action === 'add_child') {
        setName('');
        setGrade('');
      }
      if (action === 'delete_child') {
        setConfirmDeleteChildId(null);
      }
      await load();
      setNotice(successMsg);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'त्रुटि भयो।');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 rounded-xl border border-emerald-400/25 bg-emerald-950/15 p-3.5">
      <div className="flex items-center gap-2 font-semibold text-emerald-200">
        <Users className="h-4 w-4" /> Family Profile
      </div>
      <p className="text-[11px] leading-relaxed text-[#CBBBA6]">
        बाबा, आमा र बच्चाहरूलाई एउटै परिवारमा जोड्नुहोस्। अभिभावकको अनुरोध अर्को अभिभावकले स्वीकार गरेपछि मात्र सम्बन्ध सक्रिय हुन्छ।
      </p>
      {error && <p className="rounded-lg bg-rose-500/15 p-2 text-xs text-rose-200">{error}</p>}
      {notice && <p className="rounded-lg bg-emerald-500/15 p-2 text-xs text-emerald-200">{notice}</p>}

      {!family && (
        <div className="space-y-2 rounded-lg bg-black/20 p-3">
          <p className="text-xs font-medium text-[#F5EFE6]">परिवार सुरु गर्नुहोस्</p>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={ownRelation}
              onChange={(e) => {
                setOwnRelation(e.target.value);
                setTargetRelation(e.target.value === 'father' ? 'mother' : 'father');
              }}
              className="min-w-0 rounded-lg border border-white/15 bg-black/40 p-2 text-xs text-white"
            >
              <option value="father">म बाबा हुँ</option>
              <option value="mother">म आमा हुँ</option>
            </select>
            <select
              value={targetUid}
              onChange={(e) => setTargetUid(e.target.value)}
              className="min-w-0 rounded-lg border border-white/15 bg-black/40 p-2 text-xs text-white"
            >
              <option value="">अर्को अभिभावक छान्नुहोस्</option>
              {friendOptions.map(([id, n]) => (
                <option key={id} value={id}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={busy || !targetUid}
            onClick={() => void run('invite_parent', { targetUid, ownRelation, targetRelation })}
            className="w-full rounded-lg bg-emerald-700 py-2 text-xs font-semibold text-white disabled:opacity-40"
          >
            अभिभावक अनुरोध पठाउनुहोस्
          </button>
        </div>
      )}

      {family && (
        <div className="space-y-3">
          <div className="space-y-2 rounded-lg bg-black/20 p-3">
            <div className="text-xs font-semibold text-emerald-100">अभिभावक</div>
            {parents.map((p) => (
              <div key={p.id} className="flex items-center justify-between text-xs text-[#F5EFE6]">
                <span>
                  {p.relation === 'father' ? 'बाबा' : p.relation === 'mother' ? 'आमा' : 'अभिभावक'} · {p.displayName}
                </span>
                <span className={p.status === 'accepted' ? 'text-emerald-300' : 'text-amber-300'}>
                  {p.status === 'accepted' ? 'जोडिएको' : 'स्वीकृति बाँकी'}
                </span>
              </div>
            ))}
            {parents.length < 2 && (
              <div className="space-y-2 border-t border-white/10 pt-2">
                <select
                  value={targetUid}
                  onChange={(e) => setTargetUid(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-black/40 p-2 text-xs text-white"
                >
                  <option value="">Friends बाट अर्को अभिभावक छान्नुहोस्</option>
                  {friendOptions
                    .filter(([id]) => !parents.some((p) => p.uid === id))
                    .map(([id, n]) => (
                      <option key={id} value={id}>
                        {n}
                      </option>
                    ))}
                </select>
                <select
                  value={targetRelation}
                  onChange={(e) => setTargetRelation(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-black/40 p-2 text-xs text-white"
                >
                  <option value="father">बाबा</option>
                  <option value="mother">आमा</option>
                </select>
                <button
                  type="button"
                  disabled={busy || !targetUid}
                  onClick={() => void run('invite_parent', { familyId: family.id, targetUid, targetRelation })}
                  className="w-full rounded-lg bg-emerald-700 py-2 text-xs font-semibold text-white disabled:opacity-40"
                >
                  अर्को अभिभावकलाई अनुरोध
                </button>
              </div>
            )}
          </div>

          {pending
            .filter((p) => p.role === 'parent' && p.uid === uid)
            .map((p) => (
              <div key={p.id} className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-200">
                तपाईंलाई परिवारमा जोडिने अनुरोध आएको छ।{' '}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run('accept_parent', { memberId: p.id })}
                  className="ml-2 rounded bg-emerald-700 px-2 py-1 text-white"
                >
                  स्वीकार
                </button>
              </div>
            ))}

          {pending
            .filter((p) => p.role === 'child' && p.invitedToUid === uid)
            .map((p) => (
              <div key={p.id} className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-200">
                {p.displayName} को बच्चा Profile स्वीकृत गर्ने?{' '}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run('respond_child', { memberId: p.id, approve: true })}
                  className="ml-2 rounded bg-emerald-700 px-2 py-1 text-white"
                >
                  स्वीकार
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run('respond_child', { memberId: p.id, approve: false })}
                  className="ml-1 rounded bg-rose-700 px-2 py-1 text-white"
                >
                  अस्वीकार
                </button>
              </div>
            ))}

          <div className="space-y-2 rounded-lg bg-black/20 p-3">
            <div className="text-xs font-semibold text-emerald-100">बच्चाको Profile</div>
            {children.map((ch) => (
              <div key={ch.id} className="space-y-2 border-b border-white/10 pb-2.5 last:border-0">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="min-w-0 truncate text-[#F5EFE6]">
                    {ch.displayName}
                    {ch.grade ? ' · ' + ch.grade : ''}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={ch.status === 'accepted' ? 'text-emerald-300' : 'text-amber-300'}>
                      {ch.status === 'accepted' ? 'सक्रिय' : 'स्वीकृति बाँकी'}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDeleteChildId((cur) => (cur === ch.id ? null : ch.id))}
                      aria-label={`${ch.displayName} हटाउनुहोस्`}
                      title="बच्चा हटाउनुहोस्"
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/5 text-rose-300 hover:bg-rose-500/15 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {confirmDeleteChildId === ch.id && (
                  <div className="space-y-2 rounded-lg border border-rose-400/30 bg-rose-500/10 p-2.5 text-[11px]">
                    <p className="font-medium text-rose-100">
                      "{ch.displayName}" को बच्चा Profile हटाउने हो? यो कार्य उल्टाउन मिल्दैन।
                    </p>
                    {family.pinConfigured && (
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={8}
                        value={childPin}
                        onChange={(e) => setChildPin(e.target.value.replace(/\D/g, ''))}
                        placeholder="पुष्टि गर्न अभिभावक PIN राख्नुहोस्"
                        className="w-full rounded-lg border border-rose-300/30 bg-black/40 p-2 text-xs text-white"
                      />
                    )}
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDeleteChildId(null)}
                        className="rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] text-slate-200"
                      >
                        रद्द
                      </button>
                      <button
                        type="button"
                        disabled={busy || (family.pinConfigured && childPin.length < 4)}
                        onClick={() =>
                          void run(
                            'delete_child',
                            { familyId: family.id, memberId: ch.id, pin: childPin },
                            `${ch.displayName} को Profile हटाइयो।`
                          )
                        }
                        className="rounded-lg bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-40"
                      >
                        पक्का हटाउनुहोस्
                      </button>
                    </div>
                  </div>
                )}

                {ch.status === 'accepted' && (
                  <>
                    <div className="text-[11px] text-emerald-200">
                      आज गेम खेलेको: {ch.gameMinutesUsed || 0} मिनेट · बाँकी: {ch.gameMinutesRemaining ?? 60} मिनेट
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="text-[11px] text-[#CBBBA6]">दैनिक समय</label>
                      <select
                        value={minutesByChild[ch.id] ?? String(ch.dailyMinutes || 60)}
                        onChange={(e) => setMinutesByChild((prev) => ({ ...prev, [ch.id]: e.target.value }))}
                        className="rounded border border-white/15 bg-black/40 p-1 text-xs text-white"
                      >
                        <option value="15">१५ मिनेट</option>
                        <option value="30">३० मिनेट</option>
                        <option value="45">४५ मिनेट</option>
                        <option value="60">६० मिनेट (१ घण्टा)</option>
                        <option value="90">९० मिनेट (१.५ घण्टा)</option>
                        <option value="120">१२० मिनेट (२ घण्टा)</option>
                      </select>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run('set_child_limit', {
                            familyId: family.id,
                            memberId: ch.id,
                            pin: childPin,
                            minutes: Number(minutesByChild[ch.id] ?? ch.dailyMinutes ?? 60),
                          })
                        }
                        className="rounded bg-white/10 px-2.5 py-1 text-[11px] text-white"
                      >
                        समय सेभ
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run('grant_extra', {
                            familyId: family.id,
                            memberId: ch.id,
                            pin: childPin,
                            minutes: Number(extra),
                          })
                        }
                        className="rounded bg-amber-700 px-2.5 py-1 text-[11px] text-white"
                      >
                        +१५ मिनेट
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
            <div className="grid grid-cols-2 gap-2">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="बच्चाको नाम"
                className="min-w-0 rounded-lg border border-white/15 bg-black/40 p-2 text-xs text-white"
              />
              <input
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
                placeholder="कक्षा (वैकल्पिक)"
                className="min-w-0 rounded-lg border border-white/15 bg-black/40 p-2 text-xs text-white"
              />
            </div>
            <button
              type="button"
              disabled={busy || !name.trim()}
              onClick={() => void run('add_child', { familyId: family.id, displayName: name, grade })}
              className="w-full rounded-lg bg-emerald-700 py-2 text-xs font-semibold text-white disabled:opacity-40"
            >
              <UserPlus className="mr-1 inline h-3.5 w-3.5" />
              बच्चा थप्नुहोस्
            </button>
          </div>

          <div className="space-y-3 rounded-lg bg-black/20 p-3">
            <div className="text-xs font-semibold text-emerald-100">G को साझा पारिवारिक ज्ञान</div>
            <p className="text-[11px] leading-relaxed text-[#A89682]">
              परिवारका मूल्य, नियम र बच्चालाई सिकाउनुपर्ने कुरा बुँदागत रूपमा थप्नुहोस्, सच्याउनुहोस् वा हटाउनुहोस्।
            </p>

            {/* Shared Knowledge Bullets */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-emerald-200">साझा जानकारी बुँदाहरू</div>
              {knowledgeBullets.length === 0 ? (
                <p className="rounded-lg border border-dashed border-white/10 px-2.5 py-2 text-[11px] text-slate-400">
                  अहिलेसम्म कुनै बुँदा थपिएको छैन।
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {knowledgeBullets.map((item, idx) => {
                    const isEditing = editingBullet?.kind === 'knowledge' && editingBullet.index === idx;
                    return (
                      <li key={`k-${idx}`} className="flex items-start gap-2 rounded-lg border border-white/10 bg-black/35 px-2.5 py-2 text-xs text-white">
                        <span className="mt-0.5 text-emerald-300">•</span>
                        {isEditing ? (
                          <div className="flex flex-1 items-center gap-1.5">
                            <input
                              type="text"
                              value={editingBullet.value}
                              onChange={(e) => setEditingBullet({ ...editingBullet, value: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const clean = editingBullet.value.trim();
                                  if (clean) setKnowledgeBullets((prev) => prev.map((v, i) => (i === idx ? clean : v)));
                                  setEditingBullet(null);
                                }
                              }}
                              className="min-w-0 flex-1 rounded-md border border-emerald-400/50 bg-[#0E141B] px-2 py-1 text-xs text-white focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = editingBullet.value.trim();
                                if (clean) setKnowledgeBullets((prev) => prev.map((v, i) => (i === idx ? clean : v)));
                                setEditingBullet(null);
                              }}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-emerald-600 text-white"
                              aria-label="बुँदा सेभ गर्नुहोस्"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingBullet(null)}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/10 text-slate-300"
                              aria-label="रद्द गर्नुहोस्"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className="min-w-0 flex-1 break-words leading-relaxed">{item}</span>
                            <button
                              type="button"
                              onClick={() => setEditingBullet({ kind: 'knowledge', index: idx, value: item })}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/5 text-emerald-300 hover:bg-white/10"
                              aria-label="बुँदा सच्याउनुहोस्"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setKnowledgeBullets((prev) => prev.filter((_, i) => i !== idx))}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/5 text-rose-300 hover:bg-rose-500/20"
                              aria-label="बुँदा हटाउनुहोस्"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newKnowledgeInput}
                  maxLength={240}
                  onChange={(e) => setNewKnowledgeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const clean = newKnowledgeInput.trim();
                      if (clean) {
                        setKnowledgeBullets((prev) => [...prev, clean]);
                        setNewKnowledgeInput('');
                      }
                    }
                  }}
                  placeholder="+ नयाँ पारिवारिक जानकारी बुँदा…"
                  className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/40 px-2.5 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!newKnowledgeInput.trim()}
                  onClick={() => {
                    const clean = newKnowledgeInput.trim();
                    if (!clean) return;
                    setKnowledgeBullets((prev) => [...prev, clean]);
                    setNewKnowledgeInput('');
                  }}
                  className="flex h-9 shrink-0 items-center gap-1 rounded-lg bg-emerald-700 px-2.5 text-xs font-semibold text-white disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>थप्नुहोस्</span>
                </button>
              </div>
            </div>

            {/* Family Rules Bullets */}
            <div className="space-y-1.5 border-t border-white/10 pt-2.5">
              <div className="text-[11px] font-medium text-amber-200">परिवारका नियम र मूल्य बुँदाहरू</div>
              {ruleBullets.length === 0 ? (
                <p className="rounded-lg border border-dashed border-white/10 px-2.5 py-2 text-[11px] text-slate-400">
                  अहिलेसम्म कुनै नियम बुँदा थपिएको छैन।
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {ruleBullets.map((item, idx) => {
                    const isEditing = editingBullet?.kind === 'rule' && editingBullet.index === idx;
                    return (
                      <li key={`r-${idx}`} className="flex items-start gap-2 rounded-lg border border-white/10 bg-black/35 px-2.5 py-2 text-xs text-white">
                        <span className="mt-0.5 text-amber-300">•</span>
                        {isEditing ? (
                          <div className="flex flex-1 items-center gap-1.5">
                            <input
                              type="text"
                              value={editingBullet.value}
                              onChange={(e) => setEditingBullet({ ...editingBullet, value: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const clean = editingBullet.value.trim();
                                  if (clean) setRuleBullets((prev) => prev.map((v, i) => (i === idx ? clean : v)));
                                  setEditingBullet(null);
                                }
                              }}
                              className="min-w-0 flex-1 rounded-md border border-amber-400/50 bg-[#0E141B] px-2 py-1 text-xs text-white focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = editingBullet.value.trim();
                                if (clean) setRuleBullets((prev) => prev.map((v, i) => (i === idx ? clean : v)));
                                setEditingBullet(null);
                              }}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-emerald-600 text-white"
                              aria-label="नियम सेभ गर्नुहोस्"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingBullet(null)}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/10 text-slate-300"
                              aria-label="रद्द गर्नुहोस्"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className="min-w-0 flex-1 break-words leading-relaxed">{item}</span>
                            <button
                              type="button"
                              onClick={() => setEditingBullet({ kind: 'rule', index: idx, value: item })}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/5 text-amber-300 hover:bg-white/10"
                              aria-label="नियम सच्याउनुहोस्"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRuleBullets((prev) => prev.filter((_, i) => i !== idx))}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/5 text-rose-300 hover:bg-rose-500/20"
                              aria-label="नियम हटाउनुहोस्"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newRuleInput}
                  maxLength={240}
                  onChange={(e) => setNewRuleInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const clean = newRuleInput.trim();
                      if (clean) {
                        setRuleBullets((prev) => [...prev, clean]);
                        setNewRuleInput('');
                      }
                    }
                  }}
                  placeholder="+ नयाँ नियम वा मूल्य बुँदा…"
                  className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/40 px-2.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!newRuleInput.trim()}
                  onClick={() => {
                    const clean = newRuleInput.trim();
                    if (!clean) return;
                    setRuleBullets((prev) => [...prev, clean]);
                    setNewRuleInput('');
                  }}
                  className="flex h-9 shrink-0 items-center gap-1 rounded-lg bg-amber-600 px-2.5 text-xs font-semibold text-white disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>थप्नुहोस्</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const nextKnowledge = newKnowledgeInput.trim()
                  ? [...knowledgeBullets, newKnowledgeInput.trim()]
                  : knowledgeBullets;
                const nextRules = newRuleInput.trim() ? [...ruleBullets, newRuleInput.trim()] : ruleBullets;
                setKnowledgeBullets(nextKnowledge);
                setRuleBullets(nextRules);
                setNewKnowledgeInput('');
                setNewRuleInput('');
                setEditingBullet(null);
                void run('save_g_context', {
                  familyId: family.id,
                  sharedKnowledge: serializeBullets(nextKnowledge),
                  familyRules: serializeBullets(nextRules),
                });
              }}
              className="w-full rounded-lg bg-emerald-700 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              G को साझा ज्ञान सुरक्षित गर्नुहोस्
            </button>
          </div>

          <div className="space-y-2 rounded-lg bg-black/20 p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-100">
              <Lock className="h-3.5 w-3.5" />
              अभिभावक PIN
            </div>
            {family.pinConfigured && (
              <input
                type="password"
                inputMode="numeric"
                value={oldPin}
                onChange={(e) => setOldPin(e.target.value)}
                placeholder="हालको PIN"
                className="w-full rounded-lg border border-white/15 bg-black/40 p-2 text-xs text-white"
              />
            )}
            <div className="grid grid-cols-2 gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="नयाँ ४–८ अंक PIN"
                className="min-w-0 rounded-lg border border-white/15 bg-black/40 p-2 text-xs text-white"
              />
              <button
                type="button"
                disabled={busy || pin.length < 4}
                onClick={() => void run('set_pin', { familyId: family.id, pin, oldPin })}
                className="rounded-lg bg-emerald-700 px-2 text-xs text-white disabled:opacity-40"
              >
                PIN सेभ
              </button>
            </div>
            <input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={childPin}
              onChange={(e) => setChildPin(e.target.value.replace(/\D/g, ''))}
              placeholder="समय नियन्त्रण / हटाउन PIN"
              className="w-full rounded-lg border border-white/15 bg-black/40 p-2 text-xs text-white"
            />
            <p className="text-[11px] text-[#A89682]">
              बच्चाको प्रारम्भिक दैनिक समय ३० मिनेट हुन्छ। PIN बाट मात्र समय परिवर्तन, बच्चा हटाउने वा बढीमा १५ मिनेट थप्न सकिन्छ।
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
