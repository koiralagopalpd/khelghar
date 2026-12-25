import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Shield,
  X,
  Sliders,
  Users,
  Image as ImageIcon,
  Flag,
  Megaphone,
  Search,
  Trash2,
  Upload,
  Check,
  Ban,
  Mic,
} from 'lucide-react';
import type { AdminGroupQuotaItem, AppFeatures, WallpaperPreset } from '../types/game';
import {
  adminBroadcastNotification,
  adminCreateWallpaper,
  adminDeleteReport,
  adminDeleteWallpaper,
  adminGetOverview,
  adminListGroupQuotas,
  adminListReports,
  adminListUsers,
  adminListWallpapers,
  adminToggleWallpaper,
  adminUpdateGroupQuota,
  adminUpdateSettings,
  adminUpdateUser,
  adminUploadWallpaperImage,
  type AdminOverviewStats,
  type AdminReportItem,
  type AdminUserItem,
} from '../lib/cloudflareService';
import { sanitizeWallpaperCss, sanitizeWallpaperImageUrl } from '../lib/cloudflareAuth';
import { triggerHaptic } from '../lib/haptics';

type AdminTab = 'controls' | 'groups' | 'users' | 'wallpapers' | 'reports' | 'broadcast';

type Props = {
  open: boolean;
  onClose: () => void;
  currentUserEmail: string | null;
  isAdmin?: boolean;
  onConfigUpdated: () => void;
};

const PRESET_GRADIENTS = [
  { label: 'गहिरो नीलो', bg: 'radial-gradient(circle at top right, rgba(56,189,248,0.22), transparent 55%), linear-gradient(180deg, #0D1B2A 0%, #091118 100%)', accent: '#38BDF8', me: '#0C4A6E', peer: '#172536' },
  { label: 'सुन्दर हरियो', bg: 'radial-gradient(circle at 20% 20%, rgba(16,185,129,0.24), transparent 55%), linear-gradient(180deg, #0D201B 0%, #091114 100%)', accent: '#10B981', me: '#065F46', peer: '#18242D' },
  { label: 'सुनौलो सन्ध्या', bg: 'radial-gradient(circle at top left, rgba(245,158,11,0.24), transparent 55%), linear-gradient(180deg, #1E1618 0%, #0E131B 100%)', accent: '#F59E0B', me: '#78350F', peer: '#231D24' },
  { label: 'रोयल गुलाबी', bg: 'radial-gradient(circle at 80% 15%, rgba(244,63,94,0.24), transparent 55%), linear-gradient(180deg, #1F1220 0%, #0C111B 100%)', accent: '#F43F5E', me: '#881337', peer: '#241B29' },
];

export const AdminDashboardModal: React.FC<Props> = ({ open, onClose, currentUserEmail, isAdmin, onConfigUpdated }) => {
  const isStrictAdmin = Boolean(isAdmin);
  const [tab, setTab] = useState<AdminTab>('controls');
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [features, setFeatures] = useState<AppFeatures | null>(null);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userVoiceLimits, setUserVoiceLimits] = useState<Record<string, string>>({});
  const [busyUserUid, setBusyUserUid] = useState<string | null>(null);
  const [wallpapers, setWallpapers] = useState<WallpaperPreset[]>([]);
  const [reports, setReports] = useState<AdminReportItem[]>([]);
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [groupQuotas, setGroupQuotas] = useState<AdminGroupQuotaItem[]>([]);
  const [defaultQuota, setDefaultQuota] = useState(1);
  const [quotaEdits, setQuotaEdits] = useState<Record<string, string>>({});

  const [wpName, setWpName] = useState('');
  const [wpBgCss, setWpBgCss] = useState(PRESET_GRADIENTS[0].bg);
  const [wpAccent, setWpAccent] = useState(PRESET_GRADIENTS[0].accent);
  const [wpBubbleMe, setWpBubbleMe] = useState(PRESET_GRADIENTS[0].me);
  const [wpBubblePeer, setWpBubblePeer] = useState(PRESET_GRADIENTS[0].peer);
  const [wpImageKey, setWpImageKey] = useState('');
  const [wpImageUrl, setWpImageUrl] = useState('');
  const [uploadingImg, setUploadingImg] = useState(false);

  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadTabData = async (activeTab: AdminTab) => {
    setErr('');
    try {
      if (activeTab === 'controls') {
        const res = await adminGetOverview();
        setStats(res.stats);
        setFeatures(res.features);
      } else if (activeTab === 'groups') {
        const res = await adminListGroupQuotas();
        setGroupQuotas(res.items || []);
        setDefaultQuota(res.defaultMaxGroupsPerUser || 1);
        const map: Record<string, string> = {};
        for (const item of res.items || []) {
          const fallback = (res.defaultMaxGroupsPerUser || 1) + (item.requestStatus === 'pending' ? item.requestedExtraGroups : 0);
          map[item.uid] = String(item.customMaxGroups ?? fallback);
        }
        setQuotaEdits(map);
      } else if (activeTab === 'users') {
        const list = await adminListUsers(userSearch);
        setUsers(list);
        const map: Record<string, string> = {};
        for (const u of list) map[u.uid] = String(u.aiVoiceDailyLimit ?? 15);
        setUserVoiceLimits(map);
      } else if (activeTab === 'wallpapers') {
        setWallpapers(await adminListWallpapers());
      } else if (activeTab === 'reports') {
        setReports(await adminListReports());
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Admin डाटा लोड भएन।');
    }
  };

  useEffect(() => {
    if (!open || !isStrictAdmin) return;
    setMsg('');
    void loadTabData(tab);
  }, [open, tab, isStrictAdmin]);

  if (!open || !isStrictAdmin || typeof document === 'undefined') return null;

  const toggleFeature = (key: keyof AppFeatures) => {
    if (!features) return;
    setFeatures({ ...features, [key]: !features[key] });
  };

  const handleSaveSettings = async () => {
    if (!features || saving) return;
    setSaving(true);
    setMsg('');
    setErr('');
    try {
      const res = await adminUpdateSettings(features);
      setFeatures(res.features);
      triggerHaptic('success');
      setMsg('✓ मुख्य एप सेटिङहरू सुरक्षित भए!');
      onConfigUpdated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'सेभ गर्न सकिएन।');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateWallpaper = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wpName.trim()) {
      setErr('Wallpaper को नाम लेख्नुहोस्।');
      return;
    }
    setSaving(true);
    setErr('');
    try {
      await adminCreateWallpaper({
        name: wpName.trim(),
        imageKey: wpImageKey,
        imageUrl: wpImageUrl,
        bgCss: wpBgCss,
        accentColor: wpAccent,
        bubbleMe: wpBubbleMe,
        bubblePeer: wpBubblePeer,
      });
      setWpName('');
      setWpImageKey('');
      setWpImageUrl('');
      triggerHaptic('success');
      setMsg('✓ नयाँ Wallpaper थपियो! प्रयोगकर्ताले तुरुन्त छान्न सक्छन्।');
      await loadTabData('wallpapers');
      onConfigUpdated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Wallpaper थप्न सकिएन।');
    } finally {
      setSaving(false);
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastBody.trim()) return;
    setSaving(true);
    setErr('');
    try {
      const res = await adminBroadcastNotification(broadcastTitle.trim(), broadcastBody.trim());
      triggerHaptic('success');
      setMsg(`✓ ${res.delivered} जना प्रयोगकर्तालाई सूचना पठाइयो।`);
      setBroadcastTitle('');
      setBroadcastBody('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'सूचना पठाउन सकिएन।');
    } finally {
      setSaving(false);
    }
  };

  const featureRows: Array<{ key: keyof AppFeatures; label: string; desc: string }> = [
    { key: 'callsEnabled', label: 'अडियो/भिडियो कल सेवा', desc: 'सम्पूर्ण कल प्रणाली अन वा बन्द गर्नुहोस्' },
    { key: 'videoCallsEnabled', label: 'भिडियो कल', desc: 'भिडियो स्ट्रिमिङ चालु वा बन्द' },
    { key: 'screenShareEnabled', label: 'Screen Share', desc: 'कलको बेला स्क्रिन सेयर अनुमति' },
    { key: 'locationShareEnabled', label: 'Real GPS लोकेसन सेयर', desc: 'च्याटमा नक्सा/लोकेसन पठाउने सुविधा' },
    { key: 'scheduledMessagesEnabled', label: 'Auto-Send म्यासेज', desc: 'निर्धारित समयमा पठाइने सन्देश' },
    { key: 'gAiEnabled', label: 'G AI साथी', desc: 'बच्चा र वयस्क AI संवाद सेवा' },
    { key: 'gAiVoiceEnabled', label: 'G AI आवाज (Voice / TTS / Live)', desc: 'सबै प्रयोगकर्ताका लागि AI Voice मास्टर स्विच' },
    { key: 'gamesEnabled', label: 'मल्टिप्लेयर खेल कोठा', desc: 'नयाँ अनलाइन गेम रूम सिर्जना र जोइन' },
    { key: 'registrationEnabled', label: 'नयाँ खाता दर्ता', desc: 'नयाँ साइन अप खोल्नुहोस् वा बन्द गर्नुहोस्' },
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-[15800] flex items-end justify-center bg-black/85 sm:items-center sm:p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="animate-sheet-up flex h-[min(94dvh,780px)] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-amber-400/35 bg-[#101823] text-white shadow-2xl sm:rounded-3xl">
        <header className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#15202E] px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">G CHAUTARI मास्टर Admin Control</h2>
              <p className="text-[11px] text-amber-300/90">मुख्य सञ्चालक: {currentUserEmail}</p>
            </div>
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

        <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/10 bg-[#0D141F] p-1.5 text-xs font-bold">
          {[
            { id: 'controls', label: 'कन्ट्रोल', Icon: Sliders },
            { id: 'groups', label: 'Group कोटा', Icon: Users },
            { id: 'users', label: 'प्रयोगकर्ता', Icon: Users },
            { id: 'wallpapers', label: 'Wallpaper', Icon: ImageIcon },
            { id: 'reports', label: 'उजुरी', Icon: Flag },
            { id: 'broadcast', label: 'सूचना पठाउनुहोस्', Icon: Megaphone },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as AdminTab)}
              className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 transition ${
                tab === item.id ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <item.Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {err && <div className="mb-3 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">{err}</div>}
          {msg && <div className="mb-3 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">{msg}</div>}

          {tab === 'controls' && (
            <div className="space-y-4">
              {stats && (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {[
                    { k: 'प्रयोगकर्ता', v: stats.totalUsers },
                    { k: 'प्रतिबन्धित', v: stats.bannedUsers },
                    { k: 'सन्देशहरू', v: stats.totalMessages },
                    { k: 'सक्रिय रूम', v: stats.activeRooms },
                    { k: 'पेन्डिङ Auto', v: stats.pendingScheduled },
                    { k: 'उजुरीहरू', v: stats.openReports },
                  ].map((s) => (
                    <div key={s.k} className="rounded-2xl border border-white/10 bg-[#15202E] p-2.5 text-center">
                      <div className="text-lg font-extrabold tabular-nums text-white">{s.v}</div>
                      <div className="text-[11px] text-slate-400">{s.k}</div>
                    </div>
                  ))}
                </div>
              )}

              {features && (
                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#15202E] p-4">
                  <div className="flex items-center justify-between rounded-xl border border-rose-400/30 bg-rose-500/10 p-3">
                    <div>
                      <div className="text-xs font-bold text-rose-200">Maintenance Mode (एप मर्मत मोड)</div>
                      <div className="text-[11px] text-slate-300">अन गर्दा Admin बाहेक सबैलाई एप मर्मत सूचना देखिन्छ</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleFeature('maintenanceMode')}
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        features.maintenanceMode ? 'bg-rose-600 text-white' : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      {features.maintenanceMode ? 'सक्रिय' : 'बन्द'}
                    </button>
                  </div>

                  {features.maintenanceMode && (
                    <input
                      type="text"
                      value={features.maintenanceMessage}
                      onChange={(e) => setFeatures({ ...features, maintenanceMessage: e.target.value })}
                      className="w-full rounded-xl border border-white/15 bg-[#0D141F] px-3 py-2 text-xs text-white"
                      placeholder="Maintenance सन्देश..."
                    />
                  )}

                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0D141F] px-3 py-2.5">
                    <div>
                      <div className="text-xs font-semibold">न्यूनतम APK Version Code (Force Update)</div>
                      <div className="text-[11px] text-slate-400">० राखेमा पुरानो APK मा बलपूर्वक रोकिँदैन</div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      value={features.minApkVersionCode}
                      onChange={(e) => setFeatures({ ...features, minApkVersionCode: Math.max(0, Number(e.target.value) || 0) })}
                      className="w-24 rounded-lg border border-white/15 bg-[#15202E] px-2.5 py-1.5 text-center text-xs font-bold text-white"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0D141F] px-3 py-2.5">
                    <div>
                      <div className="text-xs font-semibold">Default Group Room सीमा (प्रति प्रयोगकर्ता)</div>
                      <div className="text-[11px] text-slate-400">अनुमति बिना हरेक प्रयोगकर्ताले बनाउन पाउने Group संख्या</div>
                    </div>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={features.defaultMaxGroupsPerUser ?? 1}
                      onChange={(e) =>
                        setFeatures({
                          ...features,
                          defaultMaxGroupsPerUser: Math.max(1, Math.min(10, Math.round(Number(e.target.value) || 1))),
                        })
                      }
                      className="w-20 rounded-lg border border-white/15 bg-[#15202E] px-2.5 py-1.5 text-center text-xs font-bold text-white"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0D141F] px-3 py-2.5">
                    <div>
                      <div className="text-xs font-semibold">दैनिक Wallpaper परिवर्तन सीमा</div>
                      <div className="text-[11px] text-slate-400">प्रयोगकर्ताले दैनिक कति पल्ट Wallpaper बदल्न पाउँछन् (० = बन्द)</div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={features.dailyWallpaperLimit ?? 5}
                      onChange={(e) =>
                        setFeatures({
                          ...features,
                          dailyWallpaperLimit: Math.max(0, Math.min(50, Math.round(Number(e.target.value) || 0))),
                        })
                      }
                      className="w-20 rounded-lg border border-white/15 bg-[#15202E] px-2.5 py-1.5 text-center text-xs font-bold text-white"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2.5">
                    <div>
                      <div className="text-xs font-semibold text-emerald-100">Default दैनिक AI Voice सीमा</div>
                      <div className="text-[11px] text-slate-300">प्रति प्रयोगकर्ता दैनिक AI आवाज/TTS/Live कल संख्या (प्रयोगकर्ता ट्याबबाट अलग सीमा पनि राख्न मिल्छ)</div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={features.defaultAiVoiceDailyLimit ?? 15}
                      onChange={(e) =>
                        setFeatures({
                          ...features,
                          defaultAiVoiceDailyLimit: Math.max(0, Math.min(200, Math.round(Number(e.target.value) || 0))),
                        })
                      }
                      className="w-20 rounded-lg border border-white/15 bg-[#15202E] px-2.5 py-1.5 text-center text-xs font-bold text-white"
                    />
                  </div>

                  <div className="divide-y divide-white/[0.06]">
                    {featureRows.map((row) => {
                      const active = Boolean(features[row.key]);
                      return (
                        <div key={row.key} className="flex items-center justify-between gap-3 py-2.5">
                          <div>
                            <div className="text-xs font-semibold text-white">{row.label}</div>
                            <div className="text-[11px] text-slate-400">{row.desc}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleFeature(row.key)}
                            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                              active ? 'bg-emerald-600 text-white' : 'bg-white/10 text-slate-400'
                            }`}
                          >
                            {active ? 'ON' : 'OFF'}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveSettings()}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 py-3 text-xs font-extrabold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" /> {saving ? 'सुरक्षित हुँदैछ…' : 'सबै सेटिङ लागू गर्नुहोस्'}
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'groups' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-2xl border border-cyan-400/20 bg-cyan-500/10 px-3.5 py-2.5 text-xs">
                <span className="text-cyan-100">हालको Default सीमा: <strong>{defaultQuota} Group</strong> / प्रयोगकर्ता</span>
                <button
                  type="button"
                  onClick={() => void loadTabData('groups')}
                  className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/15"
                >
                  ताजा गर्नुहोस्
                </button>
              </div>
              <div className="space-y-2">
                {groupQuotas.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-400">कुनै प्रयोगकर्ता भेटिएनन्।</p>
                ) : (
                  groupQuotas.map((item) => {
                    const effectiveMax = item.customMaxGroups ?? defaultQuota;
                    const editVal = quotaEdits[item.uid] ?? String(effectiveMax);
                    const isPending = item.requestStatus === 'pending';
                    return (
                      <div
                        key={item.uid}
                        className={`rounded-2xl border p-3 ${
                          isPending ? 'border-amber-400/40 bg-amber-500/10' : 'border-white/10 bg-[#15202E]'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-xs font-bold text-white">{item.displayName || '(नाम छैन)'}</span>
                              {item.username && <span className="text-[11px] text-emerald-300">@{item.username}</span>}
                              {isPending && (
                                <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-slate-950">
                                  थप +{item.requestedExtraGroups} माग
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              बनाएको: {item.createdCount} · वर्तमान सीमा: {effectiveMax}
                            </div>
                            {item.requestNote && (
                              <p className="mt-1 rounded-lg bg-black/25 px-2.5 py-1.5 text-[11px] text-amber-100">
                                “{item.requestNote}”
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <input
                              type="number"
                              min={1}
                              max={30}
                              value={editVal}
                              onChange={(e) => setQuotaEdits((prev) => ({ ...prev, [item.uid]: e.target.value }))}
                              className="w-16 rounded-xl border border-white/15 bg-[#0D141F] px-2 py-1.5 text-center text-xs font-bold text-white"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const parsed = Math.max(1, Math.min(30, Math.round(Number(editVal) || defaultQuota)));
                                try {
                                  await adminUpdateGroupQuota(item.uid, { customMaxGroups: parsed, requestStatus: 'approved' });
                                  triggerHaptic('success');
                                  setMsg(`✓ ${item.displayName} को सीमा ${parsed} गरियो।`);
                                  await loadTabData('groups');
                                } catch (e) {
                                  setErr(e instanceof Error ? e.message : 'अपडेट असफल भयो।');
                                }
                              }}
                              className="rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-500"
                            >
                              स्वीकृत
                            </button>
                            {isPending && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await adminUpdateGroupQuota(item.uid, {
                                      customMaxGroups: item.customMaxGroups,
                                      requestStatus: 'rejected',
                                    });
                                    setMsg(`${item.displayName} को अनुरोध अस्वीकृत गरियो।`);
                                    await loadTabData('groups');
                                  } catch (e) {
                                    setErr(e instanceof Error ? e.message : 'अपडेट असफल भयो।');
                                  }
                                }}
                                className="rounded-xl bg-rose-600/85 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-rose-500"
                              >
                                अस्वीकार
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {tab === 'users' && (
            <div className="space-y-3">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="नाम, @username वा email खोज्नुहोस्…"
                    className="w-full rounded-xl border border-white/15 bg-[#15202E] py-2 pl-9 pr-3 text-xs text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadTabData('users')}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white"
                >
                  खोज
                </button>
              </div>

              <div className="space-y-2">
                {users.map((u) => (
                  <div key={u.uid} className="rounded-2xl border border-white/10 bg-[#15202E] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-bold text-white">{u.displayName || '(नाम छैन)'}</span>
                          {u.username && <span className="text-[11px] text-emerald-300">@{u.username}</span>}
                          {u.isAdmin && <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-bold text-amber-300">ADMIN</span>}
                          {u.isBanned && <span className="rounded bg-rose-500/25 px-1.5 py-0.5 text-[11px] font-bold text-rose-200">BANNED</span>}
                        </div>
                        <div className="truncate text-[11px] text-slate-400">{u.email}</div>
                        <div className="mt-1 text-[11px] text-emerald-300/80">
                          आज AI Voice प्रयोग: {u.aiVoiceUsedToday ?? 0} / {u.isAdmin ? '∞' : (u.aiVoiceDailyLimit ?? 15)}
                        </div>
                      </div>
                      {!u.isAdmin && (
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <label className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#0D141F] px-2 py-1 text-[11px] text-slate-300">
                            सीमा
                            <input
                              type="number"
                              min={0}
                              max={200}
                              value={userVoiceLimits[u.uid] ?? String(u.aiVoiceDailyLimit ?? 15)}
                              onChange={(e) =>
                                setUserVoiceLimits((prev) => ({ ...prev, [u.uid]: e.target.value }))
                              }
                              className="w-12 rounded bg-[#15202E] px-1 py-0.5 text-center text-[11px] font-bold text-white"
                              aria-label="दैनिक AI Voice सीमा"
                            />
                            <button
                              type="button"
                              disabled={busyUserUid === u.uid}
                              onClick={async () => {
                                const rawVal = userVoiceLimits[u.uid] ?? String(u.aiVoiceDailyLimit ?? 15);
                                const parsed = Math.max(0, Math.min(200, Math.round(Number(rawVal) || 0)));
                                setBusyUserUid(u.uid);
                                setErr('');
                                setMsg('');
                                try {
                                  await adminUpdateUser(u.uid, { aiVoiceDailyLimit: parsed });
                                  setUsers((prev) =>
                                    prev.map((x) => (x.uid === u.uid ? { ...x, aiVoiceDailyLimit: parsed } : x))
                                  );
                                  setUserVoiceLimits((prev) => ({ ...prev, [u.uid]: String(parsed) }));
                                  setMsg(`✓ ${u.displayName || u.email} को दैनिक AI Voice सीमा ${parsed} सेभ भयो।`);
                                  triggerHaptic('success');
                                } catch (e) {
                                  setErr(e instanceof Error ? e.message : 'सीमा अपडेट गर्न सकिएन।');
                                } finally {
                                  setBusyUserUid(null);
                                }
                              }}
                              className="ml-0.5 rounded bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                            >
                              सेभ
                            </button>
                          </label>
                          <button
                            type="button"
                            disabled={busyUserUid === u.uid}
                            onClick={async () => {
                              const next = !u.aiVoiceAllowed;
                              setBusyUserUid(u.uid);
                              setErr('');
                              setMsg('');
                              try {
                                await adminUpdateUser(u.uid, { aiVoiceAllowed: next });
                                setUsers((prev) =>
                                  prev.map((x) => (x.uid === u.uid ? { ...x, aiVoiceAllowed: next } : x))
                                );
                                setMsg(`✓ ${u.displayName || u.email} को AI Voice ${next ? 'ON' : 'OFF'} गरियो।`);
                                triggerHaptic('light');
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'AI Voice अपडेट गर्न सकिएन।');
                              } finally {
                                setBusyUserUid(null);
                              }
                            }}
                            className={`flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50 ${
                              u.aiVoiceAllowed
                                ? 'border border-emerald-400/35 bg-emerald-500/20 text-emerald-200'
                                : 'bg-white/5 text-slate-400'
                            }`}
                            title="यो प्रयोगकर्तालाई AI Voice दिने/नदिने"
                          >
                            <Mic className="h-3 w-3" /> Voice: {u.aiVoiceAllowed ? 'ON' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            disabled={busyUserUid === u.uid}
                            onClick={async () => {
                              const next = !u.isBanned;
                              setBusyUserUid(u.uid);
                              setErr('');
                              setMsg('');
                              try {
                                await adminUpdateUser(u.uid, { isBanned: next });
                                setUsers((prev) =>
                                  prev.map((x) => (x.uid === u.uid ? { ...x, isBanned: next } : x))
                                );
                                setMsg(`✓ ${u.displayName || u.email} लाई ${next ? 'Ban' : 'Unban'} गरियो।`);
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'Ban स्थिति अपडेट गर्न सकिएन।');
                              } finally {
                                setBusyUserUid(null);
                              }
                            }}
                            className={`flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50 ${
                              u.isBanned ? 'bg-emerald-600 text-white' : 'bg-rose-600/90 text-white'
                            }`}
                          >
                            <Ban className="h-3 w-3" /> {u.isBanned ? 'Unban' : 'Ban'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'wallpapers' && (
            <div className="space-y-4">
              {features && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-cyan-400/25 bg-cyan-500/10 p-3.5">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-cyan-100">दैनिक Wallpaper परिवर्तन सीमा</div>
                    <div className="text-[11px] text-slate-300">प्रयोगकर्ताले च्याट/Group भित्र दिनमा कति पल्ट बदल्न पाउने (० = बन्द)</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={features.dailyWallpaperLimit ?? 5}
                      onChange={(e) =>
                        setFeatures({
                          ...features,
                          dailyWallpaperLimit: Math.max(0, Math.min(50, Math.round(Number(e.target.value) || 0))),
                        })
                      }
                      className="w-16 rounded-xl border border-white/15 bg-[#0D141F] px-2 py-1.5 text-center text-xs font-bold text-white"
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveSettings()}
                      className="rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      सेभ
                    </button>
                  </div>
                </div>
              )}

              <form onSubmit={handleCreateWallpaper} className="space-y-3 rounded-2xl border border-white/10 bg-[#15202E] p-3.5">
                <div className="text-xs font-bold text-amber-300">प्रयोगकर्ताका लागि नयाँ Live Wallpaper बनाउनुहोस्</div>
                <input
                  type="text"
                  value={wpName}
                  onChange={(e) => setWpName(e.target.value)}
                  placeholder="Wallpaper को नाम (जस्तै: सगरमाथा रात्रि)"
                  className="w-full rounded-xl border border-white/15 bg-[#0D141F] px-3 py-2 text-xs text-white"
                />
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_GRADIENTS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setWpBgCss(p.bg);
                        setWpAccent(p.accent);
                        setWpBubbleMe(p.me);
                        setWpBubblePeer(p.peer);
                      }}
                      className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400">Accent रङ</span>
                    <input type="color" value={wpAccent} onChange={(e) => setWpAccent(e.target.value)} className="h-9 w-full rounded bg-transparent" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400">मेरो म्यासेज बबल</span>
                    <input type="color" value={wpBubbleMe} onChange={(e) => setWpBubbleMe(e.target.value)} className="h-9 w-full rounded bg-transparent" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400">साथीको बबल</span>
                    <input type="color" value={wpBubblePeer} onChange={(e) => setWpBubblePeer(e.target.value)} className="h-9 w-full rounded bg-transparent" />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10">
                    <Upload className="h-3.5 w-3.5 text-emerald-400" />
                    <span>{uploadingImg ? 'अपलोड हुँदैछ…' : 'पृष्ठभूमि फोटो अपलोड (वैकल्पिक)'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setUploadingImg(true);
                        setErr('');
                        try {
                          const up = await adminUploadWallpaperImage(file);
                          setWpImageKey(up.imageKey);
                          setWpImageUrl(up.imageUrl);
                        } catch (error) {
                          setErr(error instanceof Error ? error.message : 'फोटो अपलोड भएन।');
                        } finally {
                          setUploadingImg(false);
                        }
                      }}
                    />
                  </label>
                  {wpImageUrl && <span className="text-[11px] text-emerald-300">✓ फोटो तयार छ</span>}
                </div>

                {/* Live Preview */}
                <div
                  className="relative overflow-hidden rounded-2xl border border-white/15 p-3"
                  style={{
                    background: sanitizeWallpaperImageUrl(wpImageUrl) ? `linear-gradient(rgba(10,16,24,0.45), rgba(10,16,24,0.55)), url(${sanitizeWallpaperImageUrl(wpImageUrl)}) center/cover` : sanitizeWallpaperCss(wpBgCss),
                  }}
                >
                  <div className="mb-2 w-fit rounded-2xl px-3 py-1.5 text-xs text-white shadow" style={{ backgroundColor: wpBubblePeer }}>
                    नमस्ते! नयाँ Wallpaper कस्तो लाग्यो?
                  </div>
                  <div className="ml-auto w-fit rounded-2xl px-3 py-1.5 text-xs text-white shadow" style={{ backgroundColor: wpBubbleMe }}>
                    एकदमै राम्रो र सफा देखियो! ✨
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={saving || uploadingImg}
                  className="w-full rounded-xl bg-amber-500 py-2.5 text-xs font-extrabold text-slate-950 disabled:opacity-50"
                >
                  Wallpaper प्रकाशित गर्नुहोस्
                </button>
              </form>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {wallpapers.map((wp) => (
                  <div key={wp.id} className="overflow-hidden rounded-2xl border border-white/10 bg-[#15202E]">
                    <div
                      className="h-20 w-full p-2"
                      style={{
                        background: sanitizeWallpaperImageUrl(wp.imageUrl)
                          ? `linear-gradient(rgba(10,16,24,0.35), rgba(10,16,24,0.5)), url(${sanitizeWallpaperImageUrl(wp.imageUrl)}) center/cover`
                          : sanitizeWallpaperCss(wp.bgCss),
                      }}
                    >
                      <span className="rounded-lg bg-black/55 px-2 py-0.5 text-[11px] font-bold text-white">{wp.name}</span>
                    </div>
                    <div className="flex items-center justify-between p-2.5 text-xs">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminToggleWallpaper(wp.id, !wp.isActive);
                          await loadTabData('wallpapers');
                          onConfigUpdated();
                        }}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          wp.isActive ? 'bg-emerald-600/25 text-emerald-200' : 'bg-white/10 text-slate-400'
                        }`}
                      >
                        {wp.isActive ? 'Active' : 'Hidden'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminDeleteWallpaper(wp.id);
                          await loadTabData('wallpapers');
                          onConfigUpdated();
                        }}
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

          {tab === 'reports' && (
            <div className="space-y-2.5">
              {reports.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-400">कुनै उजुरी बाँकी छैन।</p>
              ) : (
                reports.map((rep) => (
                  <div key={rep.id} className="rounded-2xl border border-white/10 bg-[#15202E] p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-white">
                          उजुरीकर्ता: {rep.reporterName} ▸ विरुद्ध: <span className="text-rose-300">{rep.targetName}</span>
                        </div>
                        <div className="mt-1 text-xs font-semibold text-amber-200">कारण: {rep.reason}</div>
                        {rep.details && <p className="mt-1 text-xs text-slate-300">{rep.details}</p>}
                        <div className="mt-1 text-[11px] text-slate-500">{new Date(rep.createdAt).toLocaleString()}</div>
                      </div>
                      <div className="flex shrink-0 flex-col gap-1.5">
                        {!rep.targetBanned && (
                          <button
                            type="button"
                            disabled={busyReportId === rep.id}
                            onClick={async () => {
                              setBusyReportId(rep.id);
                              setErr('');
                              setMsg('');
                              try {
                                await adminUpdateUser(rep.targetUid, { isBanned: true });
                                await loadTabData('reports');
                                setMsg(`✓ ${rep.targetName} लाई Ban गरियो।`);
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'Ban गर्न सकिएन।');
                              } finally {
                                setBusyReportId(null);
                              }
                            }}
                            className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-50"
                          >
                            प्रयोगकर्ता Ban
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyReportId === rep.id}
                          onClick={async () => {
                            setBusyReportId(rep.id);
                            setErr('');
                            setMsg('');
                            try {
                              await adminDeleteReport(rep.id);
                              await loadTabData('reports');
                              setMsg('✓ उजुरी हटाइयो।');
                            } catch (e) {
                              setErr(e instanceof Error ? e.message : 'उजुरी हटाउन सकिएन।');
                            } finally {
                              setBusyReportId(null);
                            }
                          }}
                          className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-slate-200 disabled:opacity-50"
                        >
                          हटाउनुहोस्
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'broadcast' && (
            <form onSubmit={handleBroadcast} className="space-y-3 rounded-2xl border border-white/10 bg-[#15202E] p-4">
              <div className="text-xs font-bold text-amber-300">सबै सक्रिय प्रयोगकर्तालाई एकैचोटि सूचना (Push + Notification) पठाउनुहोस्</div>
              <input
                type="text"
                value={broadcastTitle}
                onChange={(e) => setBroadcastTitle(e.target.value)}
                placeholder="सूचनाको शीर्षक (जस्तै: नयाँ सुविधा उपलब्ध भयो!)"
                className="w-full rounded-xl border border-white/15 bg-[#0D141F] px-3 py-2.5 text-xs text-white"
              />
              <textarea
                rows={4}
                value={broadcastBody}
                onChange={(e) => setBroadcastBody(e.target.value)}
                placeholder="सूचना सन्देश लेख्नुहोस्…"
                className="w-full rounded-xl border border-white/15 bg-[#0D141F] px-3 py-2.5 text-xs text-white"
              />
              <button
                type="submit"
                disabled={saving}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 py-3 text-xs font-extrabold text-slate-950 disabled:opacity-50"
              >
                <Megaphone className="h-4 w-4" /> {saving ? 'पठाउँदैछ…' : 'सबैलाई सूचना पठाउनुहोस्'}
              </button>
            </form>
          )}
        </div>
      </section>
    </div>,
    document.body
  );
};
