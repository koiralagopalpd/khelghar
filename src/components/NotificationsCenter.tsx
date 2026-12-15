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
const FULLSCREEN_HANDLED_KEY = 'gchautari.fullscreenHandled.v1';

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
  const [notifOk, setNotifOk] = useState(true);
  const [batteryOk, setBatteryOk] = useState(true);
  const [fullScreenOk, setFullScreenOk] = useState(true);
  const [fullScreenHandled, setFullScreenHandled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(FULLSCREEN_HANDLED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const unread = useMemo(() => items.filter(item => !item.readAt).length, [items]);

  const markFullScreenHandled = useCallback(() => {
    setFullScreenHandled(true);
    try {
      localStorage.setItem(FULLSCREEN_HANDLED_KEY, '1');
    } catch {}
    try {
      const bridge = (window as any).GChautariAndroid;
      if (typeof bridge?.markFullScreenIntentHandled === 'function') {
        bridge.markFullScreenIntentHandled();
      }
    } catch {}
  }, []);

  const refreshNativeHealth = useCallback(() => {
    if (!isNativePlatform()) {
      if ('Notification' in window) {
        setNotifOk(Notification.permission === 'granted');
      }
      return;
    }
    try {
      const bridge = (window as any).GChautariAndroid;
      if (typeof bridge?.hasNotificationPermission === 'function') {
        setNotifOk(Boolean(bridge.hasNotificationPermission()));
      }
      if (typeof bridge?.isIgnoringBatteryOptimizations === 'function') {
        setBatteryOk(Boolean(bridge.isIgnoringBatteryOptimizations()));
      }
      if (typeof bridge?.canUseFullScreenIntent === 'function') {
        const rawFullScreen = Boolean(bridge.canUseFullScreenIntent());
        setFullScreenOk(rawFullScreen);
        if (rawFullScreen) {
          setFullScreenHandled(true);
          try {
            localStorage.setItem(FULLSCREEN_HANDLED_KEY, '1');
          } catch {}
        } else {
          const bridgeHandled = typeof bridge?.isFullScreenIntentHandled === 'function'
            ? Boolean(bridge.isFullScreenIntentHandled())
            : false;
          let localHandled = false;
          try {
            localHandled = localStorage.getItem(FULLSCREEN_HANDLED_KEY) === '1';
          } catch {}
          const resolvedHandled = bridgeHandled || localHandled;
          setFullScreenHandled(resolvedHandled);
          if (bridgeHandled && !localHandled) {
            try {
              localStorage.setItem(FULLSCREEN_HANDLED_KEY, '1');
            } catch {}
          } else if (localHandled && !bridgeHandled && typeof bridge?.markFullScreenIntentHandled === 'function') {
            bridge.markFullScreenIntentHandled();
          }
        }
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
    const onPermUpdated = () => refreshNativeHealth();
    const onNotifRefresh = () => { void refresh(); };
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('khelghar:permission-updated', onPermUpdated);
    window.addEventListener('khelghar:notifications-refresh', onNotifRefresh);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('khelghar:permission-updated', onPermUpdated);
      window.removeEventListener('khelghar:notifications-refresh', onNotifRefresh);
    };
  }, [refresh, refreshNativeHealth, currentUser?.uid]);

  useEffect(() => {
    if (!currentUser) return;
    if (!isNativePlatform()) {
      if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
        setPushState('unsupported');
        setNotifOk(true);
        return;
      }
      if (Notification.permission === 'granted') {
        setNotifOk(true);
        void syncPushSubscription().then(() => setPushState('enabled')).catch(() => setPushState('error'));
      } else if (Notification.permission === 'denied') {
        setNotifOk(false);
        setPushState('denied');
      } else {
        setNotifOk(false);
        setPushState('idle');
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
            .then(() => { if (mounted) { setPushState('enabled'); setNotifOk(true); } })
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
            setNotifOk(true);
            setPushState('native');
            await PushNotifications.register();
          } else if (perm.receive === 'denied') {
            setNotifOk(false);
            setPushState('denied');
          } else {
            setNotifOk(false);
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

  const enableAllMissingPermissions = async () => {
    triggerHaptic('medium');
    if (isNativePlatform()) {
      const bridge = (window as any).GChautariAndroid;
      setPushState('working');
      try {
        if (!notifOk) {
          if (Capacitor.isPluginAvailable('PushNotifications') && typeof bridge?.isFirebaseConfigured === 'function' && Boolean(bridge.isFirebaseConfigured())) {
            const perm = await PushNotifications.requestPermissions();
            if (perm.receive === 'granted') {
              setNotifOk(true);
              setPushState('native');
              await PushNotifications.register();
            } else if (perm.receive === 'denied') {
              setPushState('denied');
              if (typeof bridge?.openAppSettings === 'function') bridge.openAppSettings();
              return;
            }
          } else if (typeof bridge?.requestNotificationPermission === 'function') {
            bridge.requestNotificationPermission();
          }
        }
        if (!fullScreenOk && !fullScreenHandled && typeof bridge?.openFullScreenIntentSettings === 'function') {
          markFullScreenHandled();
          bridge.openFullScreenIntentSettings();
        } else if (!batteryOk && typeof bridge?.requestIgnoreBatteryOptimizations === 'function') {
          bridge.requestIgnoreBatteryOptimizations();
        }
      } catch {
        setPushState('error');
      } finally {
        window.setTimeout(refreshNativeHealth, 600);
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
        setNotifOk(true);
        await syncPushSubscription();
        setPushState('enabled');
      } else if (permission === 'denied') {
        setNotifOk(false);
        setPushState('denied');
      } else {
        setNotifOk(false);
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

  const missingList: string[] = [];
  if (isNativePlatform()) {
    if (!notifOk || pushState === 'denied' || pushState === 'idle') missingList.push('नोटिफिकेसन अनुमति');
    if (!fullScreenOk && !fullScreenHandled) missingList.push('Full-Screen कल अलर्ट');
    if (!batteryOk) missingList.push('Battery Unrestricted');
  } else {
    if (pushState !== 'enabled' && pushState !== 'unsupported') {
      missingList.push('ब्राउजर पुश नोटिफिकेसन');
    }
  }
  const hasMissingPermissions = missingList.length > 0;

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
        className="chautari-btn-icon relative flex h-10 w-10 items-center justify-center rounded-full text-amber-300"
      >
        <Bell className="h-4.5 w-4.5" />
        {(unread > 0 || hasMissingPermissions) && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-rose-500 px-1 text-center text-[10px] font-black leading-5 text-white shadow">
            {unread > 0 ? (unread > 99 ? '99+' : unread) : '!'}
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
            <section className="animate-sheet-up chautari-card flex h-[min(88dvh,680px)] w-full max-w-md flex-col overflow-hidden rounded-t-3xl text-white sm:rounded-3xl">
              <header className="chautari-topbar flex shrink-0 items-center justify-between gap-3 px-4 py-3.5">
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
                {/* Show ONLY missing permissions combined in one action card; hide completely once granted */}
                {hasMissingPermissions && (
                  <div className="border-b border-white/10 bg-[#0E1621]/75 px-4 py-3">
                    <div className="space-y-2.5 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3.5 text-xs">
                      <div className="flex items-start gap-2.5">
                        <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-amber-100">कल र सन्देशको लागि अनुमति सक्रिय गर्न बाँकी छ</div>
                          <p className="mt-1 text-[11px] leading-relaxed text-amber-200/85">
                            बाँकी अनुमति: {missingList.join(' · ')}
                          </p>
                          {pushState === 'error' && (
                            <p className="mt-1 text-[11px] text-rose-300">अनुमति सेट गर्न सकिएन। फेरि प्रयास गर्नुहोस्।</p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={pushState === 'working'}
                          onClick={() => void enableAllMissingPermissions()}
                          className="chautari-btn-primary flex-1 rounded-xl px-3.5 py-2.5 text-center text-xs font-bold text-white disabled:opacity-50"
                        >
                          {pushState === 'working'
                            ? 'सक्रिय हुँदैछ…'
                            : missingList.length > 1
                              ? `सबै अनुमति एकै साथ सक्रिय गर्नुहोस् (${missingList.length})`
                              : 'अनुमति सक्रिय गर्नुहोस्'}
                        </button>
                        {isNativePlatform() && !fullScreenOk && !fullScreenHandled && (
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('light');
                              markFullScreenHandled();
                            }}
                            className="shrink-0 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
                          >
                            पछि
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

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
                {isNativePlatform() && !fullScreenOk && fullScreenHandled && (
                  <div className="px-4 pt-3 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        const bridge = (window as any).GChautariAndroid;
                        if (typeof bridge?.openFullScreenIntentSettings === 'function') {
                          bridge.openFullScreenIntentSettings();
                        }
                      }}
                      className="text-[11px] font-medium text-slate-400 underline decoration-slate-600 underline-offset-2 hover:text-slate-200"
                    >
                      Full-Screen कल अलर्ट सेटिङ जाँच्नुहोस्
                    </button>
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
