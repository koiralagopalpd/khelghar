import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, Check, CheckCheck, MessageCircle, Phone, UserPlus, Gamepad2, Users, X, BellRing } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import type { UserProfile } from '../types/game';
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  saveFcmToken,
  savePushSubscription,
  type AppNotification,
} from '../lib/cloudflareService';
import { apiUrl, getCloudflareAccessToken, isNativePlatform } from '../lib/cloudflareAuth';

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
const iconFor = (type: string) => type === 'message' ? MessageCircle : type === 'incoming_call' || type === 'missed_call' ? Phone : type === 'friend_request' ? UserPlus : type === 'game_invite' ? Gamepad2 : Users;
export const NotificationsCenter: React.FC<Props> = ({ currentUser, onOpenNotification }) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [pushState, setPushState] = useState<'idle'|'working'|'enabled'|'denied'|'unsupported'|'native'|'error'>('idle');
  const [batteryOk, setBatteryOk] = useState(true);
  const [fullScreenOk, setFullScreenOk] = useState(true);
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
  const refresh = useCallback(async () => { if (!currentUser) { setItems([]); return; } try { setItems(await getNotifications()); } catch {} }, [currentUser?.uid]);
  useEffect(() => {
    if (!currentUser) { setItems([]); return; }
    void refresh();
    refreshNativeHealth();
    let timer: number | null = null;
    const schedule = () => {
      if (timer) clearInterval(timer);
      timer = null;
      if (document.visibilityState === 'visible') timer = window.setInterval(() => { void refresh(); }, 25000);
    };
    const onVisible = () => { if (document.visibilityState === 'visible') { void refresh(); refreshNativeHealth(); } schedule(); };
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    return () => { if (timer) clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh, refreshNativeHealth, currentUser?.uid]);

  useEffect(() => {
    if (!currentUser) return;
    if (!isNativePlatform()) {
      if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) { setPushState('unsupported'); return; }
      if (Notification.permission === 'granted') { void syncPushSubscription().then(() => setPushState('enabled')).catch(() => setPushState('error')); }
      else if (Notification.permission === 'denied') setPushState('denied');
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
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) { setPushState('unsupported'); return; }
    setPushState('working');
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') { await syncPushSubscription(); setPushState('enabled'); }
      else if (permission === 'denied') setPushState('denied');
      else setPushState('idle');
    } catch { setPushState('error'); }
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
    await markAllNotificationsRead().catch(() => {});
    setItems(prev => prev.map(x => ({ ...x, readAt: x.readAt || Date.now() })));
  };
  if (!currentUser) return null;
  return <>
    <button type="button" onClick={() => { setOpen(true); void refresh(); refreshNativeHealth(); }} aria-label="Notifications" title="Notifications" className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-400/20 bg-white/5 text-emerald-100 hover:bg-white/10">
      <Bell className="h-5 w-5" />
      {unread > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-rose-500 px-1 text-center text-[10px] font-black leading-5 text-white">{unread > 99 ? '99+' : unread}</span>}
    </button>
    {open && <div className="fixed inset-0 z-[12000] flex items-start justify-center bg-black/70 p-3 pt-[max(12px,env(safe-area-inset-top))]" onPointerDown={e => { if (e.target === e.currentTarget) setOpen(false); }}>
      <section className="mt-2 flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-emerald-400/25 bg-[#141E2B] shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div><h2 className="font-bold text-white">Notifications</h2><p className="text-[11px] text-slate-400">{unread} unread · saved to your account</p></div>
          <div className="flex items-center gap-2"><button type="button" onClick={markAll} disabled={!unread} className="rounded-lg p-2.5 text-emerald-300 disabled:opacity-30" title="Mark all read"><CheckCheck className="h-4 w-4"/></button><button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2.5 text-slate-300" aria-label="Close"><X className="h-5 w-5"/></button></div>
        </header>
        <div className="border-b border-white/10 px-4 py-3 space-y-2">
          {pushState === 'enabled' ? <div className="flex items-center gap-2 text-xs text-emerald-300"><BellRing className="h-4 w-4"/> Push notifications enabled</div> :
           pushState === 'native' ? <div className="flex items-center gap-2 text-xs text-emerald-300"><BellRing className="h-4 w-4"/> Android एपमा लाइव सन्देश र कल अलर्ट चालु छ।</div> :
           pushState === 'denied' ? (
             <div className="flex items-center justify-between gap-2 text-xs text-amber-200">
               <span>{isNativePlatform() ? 'अधिसूचना अनुमति रोकिएको छ। फोनको App Settings मा Notifications Allow गर्नुहोस्।' : 'Browser notifications are blocked. Allow them in your browser\'s Site settings.'}</span>
               {isNativePlatform() && typeof (window as any).GChautariAndroid?.openAppSettings === 'function' && (
                 <button type="button" onClick={() => (window as any).GChautariAndroid.openAppSettings()} className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer">
                   सेटिङ खोल्नुहोस्
                 </button>
               )}
             </div>
           ) :
           pushState === 'unsupported' ? <p className="text-xs text-slate-400">Push notifications are not supported in this browser.</p> :
           <button type="button" onClick={enablePush} disabled={pushState === 'working'} className="w-full rounded-xl bg-emerald-500/15 px-3 py-2.5 text-left text-xs font-semibold text-emerald-100 hover:bg-emerald-500/25">{pushState === 'working' ? 'Enabling…' : 'Enable push notifications'}</button>}
          {pushState === 'error' && <p className="mt-1 text-[11px] text-rose-300">Could not enable push. Please try again.</p>}
          {isNativePlatform() && !batteryOk && typeof (window as any).GChautariAndroid?.requestIgnoreBatteryOptimizations === 'function' && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
              <span>एप बन्द हुँदा पनि कल/म्यासेज नरोकियोस् भन्न Battery Unrestricted अन गर्नुहोस्।</span>
              <button type="button" onClick={() => (window as any).GChautariAndroid.requestIgnoreBatteryOptimizations()} className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1.5 font-bold text-slate-950 cursor-pointer">
                अन गर्नुहोस्
              </button>
            </div>
          )}
          {isNativePlatform() && !fullScreenOk && typeof (window as any).GChautariAndroid?.openFullScreenIntentSettings === 'function' && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-100">
              <span>लक स्क्रिनमा कल स्क्रिन देखिन Full-screen notification अनुमति दिनुहोस्।</span>
              <button type="button" onClick={() => (window as any).GChautariAndroid.openFullScreenIntentSettings()} className="shrink-0 rounded-lg bg-sky-500 px-2.5 py-1.5 font-bold text-slate-950 cursor-pointer">
                अनुमति दिनुहोस्
              </button>
            </div>
          )}
          {isNativePlatform() && typeof (window as any).GChautariAndroid?.getAppVersionCode === 'function' && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[11px] text-slate-200">
              <span>
                एप संस्करण: <strong>v{String((window as any).GChautariAndroid.getAppVersionName?.() || '1.0')}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  window.dispatchEvent(new CustomEvent('khelghar:check-app-update'));
                }}
                className="shrink-0 rounded-lg bg-emerald-500/20 px-2.5 py-1.5 font-bold text-emerald-200 hover:bg-emerald-500/30 cursor-pointer"
              >
                अपडेट जाँच्नुहोस्
              </button>
            </div>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {items.length === 0 ? <div className="px-5 py-12 text-center text-sm text-slate-400">No notifications yet.</div> : items.map(item => {
            const Icon = iconFor(item.type);
            return <div key={item.id} className={`border-b border-white/[0.06] ${item.readAt ? 'opacity-65' : 'bg-emerald-400/[0.06]'}`}>
              <button type="button" onClick={() => void openItem(item)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-white/[0.05]">
                <span className="mt-0.5 rounded-xl bg-emerald-400/10 p-2 text-emerald-200"><Icon className="h-4 w-4"/></span>
                <span className="min-w-0 flex-1"><span className="flex items-center gap-2"><strong className="truncate text-sm text-white">{item.title}</strong>{!item.readAt && <i className="h-2 w-2 shrink-0 rounded-full bg-emerald-300"/>}</span><span className="mt-1 block text-xs leading-relaxed text-slate-300">{item.body}</span><span className="mt-1 block text-[10px] text-slate-500">{new Date(item.createdAt).toLocaleString()}</span></span>
                {!item.readAt && <Check className="mt-1 h-4 w-4 shrink-0 text-emerald-300"/>}
              </button>
              {item.type === 'missed_call' && item.actorUid && <div className="flex justify-end px-4 pb-3"><button type="button" onClick={() => { void markNotificationRead(item.id, true).catch(() => {}); setItems(prev => prev.map(x => x.id === item.id ? { ...x, readAt: Date.now(), actedAt: Date.now() } : x)); setOpen(false); window.dispatchEvent(new CustomEvent('khelghar:start-call', { detail: { friendUid: item.actorUid, mode: item.actionData?.mode === 'video' ? 'video' : 'audio' } })); }} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500">Call Back</button></div>}
            </div>;
          })}
        </div>
      </section>
    </div>}
  </>;
};
