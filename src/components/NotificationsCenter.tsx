import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, CheckCheck, MessageCircle, Phone, Trash2, UserPlus, Gamepad2, Users, X, BellRing, CalendarClock, Megaphone } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import type { UserProfile } from '../types/game';
import {
  deleteAllNotifications,
  deleteNotification,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  saveFcmToken,
  savePushSubscription,
  type AppNotification,
} from '../lib/cloudflareService';
import { apiUrl, getCloudflareAccessToken, isNativePlatform } from '../lib/cloudflareAuth';
import { triggerHaptic } from '../lib/haptics';

type Props = { currentUser: UserProfile | null; onOpenNotification: (item: AppNotification) => void };

function decodeKey(value: string) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

async function syncPushSubscription() {
  if (isNativePlatform()) return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw new Error('यो Browser मा Push उपलब्ध छैन।');
  if (Notification.permission !== 'granted') throw new Error('Notification permission दिइएको छैन।');
  const keyResponse = await fetch(apiUrl('/api/push/public-key'), { credentials: 'include', cache: 'no-store', headers: getCloudflareAccessToken() ? { Authorization: `Bearer ${getCloudflareAccessToken()}` } : {} });
  if (!keyResponse.ok) throw new Error('VAPID Push Key Cloudflare Worker मा सेट भएको छैन।');
  const { publicKey } = await keyResponse.json() as { publicKey: string };
  if (!publicKey) throw new Error('VAPID Public Key उपलब्ध छैन।');
  const registration = await navigator.serviceWorker.register('/sw.js');
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(publicKey) });
  const json = subscription.toJSON();
  if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
    await savePushSubscription({ endpoint: json.endpoint, expirationTime: json.expirationTime, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
  }
}

const iconFor = (type: string) =>
  type === 'message'
    ? MessageCircle
    : type === 'incoming_call' || type === 'missed_call'
      ? Phone
      : type === 'friend_request'
        ? UserPlus
        : type === 'game_invite'
          ? Gamepad2
          : type === 'event_reminder' || type === 'scheduled_sent'
            ? CalendarClock
            : type === 'admin_broadcast'
              ? Megaphone
              : Users;

export const NotificationsCenter: React.FC<Props> = ({ currentUser, onOpenNotification }) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [pushState, setPushState] = useState<'idle'|'working'|'enabled'|'denied'|'unsupported'|'native'|'error'>('idle');
  const [batteryOk, setBatteryOk] = useState(true);
  const [fullScreenOk, setFullScreenOk] = useState(true);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const unread = useMemo(() => items.filter(item => !item.readAt).length, [items]);

  const refreshNativeHealth = useCallback(() => {
    if (!isNativePlatform()) return;
    try {
      const bridge = (window as any).GChautariAndroid;
      if (typeof bridge?.isIgnoringBatteryOptimizations === 'function') {
        setBatteryOk(Boolean(bridge.isIgnoringBatteryOptimizations()));
      }
      if (typeof bridge?.canUseFullScreenIntent === 'function') {
        setFullScreenOk(Boolean(bridge.canUseFullScreenIntent()));
      }
    } catch {}
  }, []);

  const refresh = useCallback(async () => {
    if (!currentUser) {
      setItems([]);
      return;
    }
    try {
      setItems(await getNotifications());
    } catch {}
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!currentUser) {
      setItems([]);
      return;
    }
    void refresh();
    refreshNativeHealth();
    let timer: number | null = null;
    const schedule = () => {
      if (timer) clearInterval(timer);
      timer = null;
      if (document.visibilityState === 'visible') timer = window.setInterval(() => { void refresh(); }, 25000);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
        refreshNativeHealth();
      }
      schedule();
    };
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, refreshNativeHealth, currentUser?.uid]);

  useEffect(() => {
    if (!currentUser) return;
    if (!isNativePlatform()) {
      if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
        setPushState('unsupported');
        return;
      }
      if (Notification.permission === 'granted') {
        void syncPushSubscription().then(() => setPushState('enabled')).catch(() => setPushState('error'));
      } else if (Notification.permission === 'denied') {
        setPushState('denied');
      }
      return;
    }

    let mounted = true;
    const handles: Array<{ remove: () => Promise<void> }> = [];
    const initNativePush = async () => {
      try {
        if (!Capacitor.isPluginAvailable('PushNotifications')) {
          if (mounted) setPushState('native');
          return;
        }
        const bridge = (window as any).GChautariAndroid;
        const firebaseReady = typeof bridge?.isFirebaseConfigured === 'function' ? Boolean(bridge.isFirebaseConfigured()) : false;
        if (!firebaseReady) {
          if (mounted) setPushState('native');
          return;
        }
        const regHandle = await PushNotifications.addListener('registration', (token) => {
          if (!mounted || !token?.value) return;
          void saveFcmToken(token.value, 'android')
            .then(() => { if (mounted) setPushState('enabled'); })
            .catch(() => { if (mounted) setPushState('native'); });
        });
        const errHandle = await PushNotifications.addListener('registrationError', () => {
          if (mounted) setPushState('native');
        });
        const recvHandle = await PushNotifications.addListener('pushNotificationReceived', () => {
          void refresh();
        });
        const actionHandle = await PushNotifications.addListener('pushNotificationActionPerformed', (notification) => {
          const data = (notification?.notification?.data || {}) as Record<string, string>;
          const actorUid = data.actorUid || data.callerUid || '';
          const chatId = data.chatId || '';
          if (actorUid || chatId) {
            window.dispatchEvent(new CustomEvent('khelghar:open-chat', { detail: { actorUid, chatId } }));
          }
          void refresh();
        });
        handles.push(regHandle, errHandle, recvHandle, actionHandle);

        const checkAndRegister = async () => {
          const perm = await PushNotifications.checkPermissions();
          if (!mounted) return;
          if (perm.receive === 'granted') {
            setPushState('native');
            await PushNotifications.register();
          } else if (perm.receive === 'denied') {
            setPushState('denied');
          } else {
            setPushState('idle');
          }
        };
        await checkAndRegister();
        const onVis = () => {
          if (document.visibilityState === 'visible' && mounted) void checkAndRegister().catch(() => {});
        };
        document.addEventListener('visibilitychange', onVis);
        handles.push({ remove: async () => document.removeEventListener('visibilitychange', onVis) });
      } catch {
        if (mounted) setPushState('native');
      }
    };
    void initNativePush();
    return () => {
      mounted = false;
      for (const h of handles) void h.remove().catch(() => {});
    };
  }, [currentUser?.uid, refresh]);

  const enablePush = async () => {
    if (isNativePlatform()) {
      const bridge = (window as any).GChautariAndroid;
      const firebaseReady = Capacitor.isPluginAvailable('PushNotifications') &&
        typeof bridge?.isFirebaseConfigured === 'function' &&
        Boolean(bridge.isFirebaseConfigured());
      if (!firebaseReady) {
        setPushState('native');
        return;
      }
      setPushState('working');
      try {
        const perm = await PushNotifications.requestPermissions();
        if (perm.receive === 'granted') {
          setPushState('native');
          await PushNotifications.register();
        } else if (perm.receive === 'denied') {
          setPushState('denied');
        } else {
          setPushState('idle');
        }
      } catch {
        setPushState('error');
      }
      return;
    }
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      setPushState('unsupported');
      return;
    }
    setPushState('working');
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        await syncPushSubscription();
        setPushState('enabled');
      } else if (permission === 'denied') {
        setPushState('denied');
      } else {
        setPushState('idle');
      }
    } catch {
      setPushState('error');
    }
  };

  const openItem = async (item: AppNotification) => {
    if (!item.readAt) {
      await markNotificationRead(item.id, true).catch(() => {});
      setItems(prev => prev.map(x => x.id === item.id ? { ...x, readAt: Date.now(), actedAt: Date.now() } : x));
    }
    setOpen(false);
    onOpenNotification(item);
  };

  const markAll = async () => {
    triggerHaptic('light');
    await markAllNotificationsRead().catch(() => {});
    setItems(prev => prev.map(x => ({ ...x, readAt: x.readAt || Date.now() })));
  };

  const removeOne = async (id: string) => {
    triggerHaptic('light');
    const prev = items;
    setDeletingId(id);
    setItems(cur => cur.filter(x => x.id !== id));
    try {
      await deleteNotification(id);
    } catch {
      setItems(prev);
    } finally {
      setDeletingId(null);
    }
  };

  const removeAll = async () => {
    triggerHaptic('medium');
    const prev = items;
    setConfirmClearAll(false);
    setItems([]);
    try {
      await deleteAllNotifications();
    } catch {
      setItems(prev);
    }
  };

  if (!currentUser) return null;

  const androidBridge = typeof window !== 'undefined' ? (window as any).GChautariAndroid : null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          setConfirmClearAll(false);
          setOpen(true);
          void refresh();
          refreshNativeHealth();
        }}
        aria-label="सूचनाहरू (Notifications)"
        title="Notifications"
        className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-400/20 bg-white/5 text-emerald-100 hover:bg-white/10 active:bg-white/15"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-rose-500 px-1 text-center text-[10px] font-black leading-5 text-white shadow">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[15600] flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
            onPointerDown={e => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <section className="animate-sheet-up flex h-[min(88dvh,680px)] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-emerald-400/25 bg-[#121B26] text-white shadow-2xl sm:rounded-3xl">
              <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#162130] px-4 py-3.5">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-white">सूचनाहरू (Notifications)</h2>
                  <p className="text-xs text-slate-400">
                    {unread > 0 ? `${unread} नपढिएका सूचना` : items.length > 0 ? `${items.length} सूचना` : 'सबै सूचना सफा छ'}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={markAll}
                    disabled={!unread}
                    className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-emerald-300 hover:bg-white/10 disabled:opacity-30"
                    title="सबै पढेको चिन्ह लगाउनुहोस्"
                    aria-label="सबै पढेको चिन्ह लगाउनुहोस्"
                  >
                    <CheckCheck className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(v => !v)}
                    disabled={items.length === 0}
                    className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors disabled:opacity-30 ${
                      confirmClearAll ? 'bg-rose-500/25 text-rose-200' : 'bg-white/5 text-rose-300 hover:bg-rose-500/15'
                    }`}
                    title="सबै सूचना मेटाउनुहोस्"
                    aria-label="सबै सूचना मेटाउनुहोस्"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
                    aria-label="बन्द गर्नुहोस्"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </header>

              {confirmClearAll && items.length > 0 && (
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-rose-400/25 bg-rose-500/15 px-4 py-2.5 text-xs">
                  <span className="font-medium text-rose-100">सबै {items.length} सूचना मेटाउने?</span>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200"
                    >
                      रद्द
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeAll()}
                      className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white"
                    >
                      सबै मेटाउनुहोस्
                    </button>
                  </div>
                </div>
              )}

              <div className="min-h-0 flex-1 overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))]">
                {/* Push & Call Health Section */}
                <div className="space-y-2.5 border-b border-white/10 bg-[#0E1621]/70 px-4 py-3">
                  <div className="rounded-xl border border-white/10 bg-[#15202E] px-3.5 py-2.5">
                    {pushState === 'enabled' ? (
                      <div className="flex items-center gap-2.5 text-xs font-medium text-emerald-300">
                        <BellRing className="h-4 w-4 shrink-0" />
                        <span>पुश नोटिफिकेसन सक्रिय छ</span>
                      </div>
                    ) : pushState === 'native' ? (
                      <div className="flex items-center gap-2.5 text-xs font-medium text-emerald-300">
                        <BellRing className="h-4 w-4 shrink-0" />
                        <span>Android एपमा लाइभ सन्देश र कल अलर्ट चालु छ</span>
                      </div>
                    ) : pushState === 'denied' ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                        <span className="min-w-0 flex-1 leading-relaxed">
                          {isNativePlatform()
                            ? 'नोटिफिकेसन अनुमति बन्द छ। फोनको App Settings बाट Allow गर्नुहोस्।'
                            : 'ब्राउजर नोटिफिकेसन रोकिएको छ। Site Settings बाट अनुमति दिनुहोस्।'}
                        </span>
                        {isNativePlatform() && typeof androidBridge?.openAppSettings === 'function' && (
                          <button
                            type="button"
                            onClick={() => androidBridge.openAppSettings()}
                            className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white"
                          >
                            सेटिङ खोल्नुहोस्
                          </button>
                        )}
                      </div>
                    ) : pushState === 'unsupported' ? (
                      <p className="text-xs text-slate-400">यो ब्राउजरमा पुश नोटिफिकेसन उपलब्ध छैन।</p>
                    ) : (
                      <button
                        type="button"
                        onClick={enablePush}
                        disabled={pushState === 'working'}
                        className="w-full rounded-lg bg-emerald-500/20 px-3 py-2 text-center text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30"
                      >
                        {pushState === 'working' ? 'सक्रिय हुँदैछ…' : 'पुश नोटिफिकेसन अन गर्नुहोस्'}
                      </button>
                    )}
                    {pushState === 'error' && (
                      <p className="mt-1.5 text-[11px] text-rose-300">नोटिफिकेसन अन गर्न सकिएन। फेरि प्रयास गर्नुहोस्।</p>
                    )}
                  </div>

                  {isNativePlatform() && !batteryOk && typeof androidBridge?.requestIgnoreBatteryOptimizations === 'function' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100">
                      <span className="min-w-0 flex-1 leading-relaxed">
                        एप बन्द हुँदा पनि कल/म्यासेज नरोकियोस् भन्न Battery Unrestricted अन गर्नुहोस्।
                      </span>
                      <button
                        type="button"
                        onClick={() => androidBridge.requestIgnoreBatteryOptimizations()}
                        className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950"
                      >
                        अन गर्नुहोस्
                      </button>
                    </div>
                  )}

                  {isNativePlatform() && !fullScreenOk && typeof androidBridge?.openFullScreenIntentSettings === 'function' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-100">
                      <span className="min-w-0 flex-1 leading-relaxed">
                        लक स्क्रिनमा कल देखिन Full-screen notification अनुमति दिनुहोस्।
                      </span>
                      <button
                        type="button"
                        onClick={() => androidBridge.openFullScreenIntentSettings()}
                        className="shrink-0 rounded-lg bg-sky-500 px-3 py-1.5 text-[11px] font-bold text-slate-950"
                      >
                        अनुमति दिनुहोस्
                      </button>
                    </div>
                  )}
                </div>

                {/* Notifications Feed */}
                {items.length === 0 ? (
                  <div className="px-6 py-14 text-center text-sm text-slate-400">
                    अहिले कुनै नयाँ सूचना छैन।
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06]">
                    {items.map(item => {
                      const Icon = iconFor(item.type);
                      return (
                        <div key={item.id} className={item.readAt ? 'opacity-80' : 'bg-emerald-400/[0.06]'}>
                          <div className="flex items-start gap-2 px-4 py-3.5">
                            <button
                              type="button"
                              onClick={() => void openItem(item)}
                              className="flex min-w-0 flex-1 items-start gap-3 text-left active:opacity-80"
                            >
                              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-400/15 text-emerald-200">
                                <Icon className="h-4 w-4" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-2">
                                  <strong className="truncate text-sm font-semibold text-white">{item.title}</strong>
                                  {!item.readAt && <i className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />}
                                </span>
                                <span className="mt-1 block break-words text-xs leading-relaxed text-slate-300">{item.body}</span>
                                <span className="mt-1.5 block text-[11px] text-slate-500">
                                  {new Date(item.createdAt).toLocaleString()}
                                </span>
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === item.id}
                              onClick={e => {
                                e.stopPropagation();
                                void removeOne(item.id);
                              }}
                              aria-label="सूचना मेटाउनुहोस्"
                              title="मेटाउनुहोस्"
                              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 active:bg-rose-500/25 disabled:opacity-40"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          {item.type === 'missed_call' && item.actorUid && (
                            <div className="flex justify-end px-4 pb-3">
                              <button
                                type="button"
                                onClick={() => {
                                  void markNotificationRead(item.id, true).catch(() => {});
                                  setItems(prev => prev.map(x => x.id === item.id ? { ...x, readAt: Date.now(), actedAt: Date.now() } : x));
                                  setOpen(false);
                                  window.dispatchEvent(new CustomEvent('khelghar:start-call', {
                                    detail: { friendUid: item.actorUid, mode: item.actionData?.mode === 'video' ? 'video' : 'audio' },
                                  }));
                                }}
                                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                              >
                                Call Back
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>,
          document.body
        )}
    </>
  );
};
