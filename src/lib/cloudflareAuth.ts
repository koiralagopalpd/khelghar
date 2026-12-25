import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Preferences } from '@capacitor/preferences';
import { wipeAllLocalUserData } from './localCleanup';

export interface CloudflareUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  dateOfBirth?: string | null;
  termsVersion?: string | null;
  termsAcceptedAt?: number | null;
  isAdmin?: boolean;
  isBanned?: boolean;
  aiVoiceAllowed?: boolean;
  aiVoiceDailyLimit?: number;
  selectedWallpaperId?: string;
  birthday?: string;
}

const API_ORIGIN = 'https://khelghar-b8z.pages.dev';
const CACHED_USER_KEY = 'gchautari.cached.user.v1';
function readCachedUser(): CloudflareUser | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CACHED_USER_KEY) : null;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CloudflareUser;
    return parsed && typeof parsed.uid === 'string' && parsed.uid ? parsed : null;
  } catch {
    return null;
  }
}
function writeCachedUser(user: CloudflareUser | null) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (user && user.uid) localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(CACHED_USER_KEY);
  } catch {}
}
let nativeToken: string | null = null;
let tokenReady: Promise<void> | null = null;
const listeners = new Set<(user: CloudflareUser | null) => void>();
let current: CloudflareUser | null = readCachedUser();
let ready = current !== null;

export const isNativePlatform = () => Capacitor.isNativePlatform();
const isNative = isNativePlatform;

export function getApiBase(): string {
  if (typeof window !== 'undefined' && window.location.origin === API_ORIGIN) return '';
  return isNative() ? API_ORIGIN : '';
}

export function apiUrl(path: string): string {
  return `${getApiBase()}${path}`;
}

export function isSafeExternalHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(String(raw || '').trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const DEFAULT_WP_CSS = 'linear-gradient(180deg, #0E141B 0%, #12202E 100%)';

export function sanitizeWallpaperCss(raw?: string | null): string {
  const s = String(raw || '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!s || /[;{}<>]|url\s*\(|expression\s*\(|@import|javascript:/i.test(s)) {
    return DEFAULT_WP_CSS;
  }
  return s;
}

export function sanitizeWallpaperImageUrl(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\/api\/wallpapers\/image\/[A-Za-z0-9_-]{3,80}$/.test(s)) return apiUrl(s);
  if (/^https:\/\/[^\s"'()<>\\]+$/i.test(s)) return s;
  return '';
}

async function loadNativeToken() {
  if (!tokenReady) {
    tokenReady = Preferences.get({ key: 'gchautari.native.session' })
      .then((v) => {
        nativeToken = v.value || null;
      })
      .catch(() => {
        nativeToken = null;
      });
  }
  await tokenReady;
  return nativeToken;
}

export function getCloudflareAccessToken() {
  return nativeToken;
}

export async function buildAuthenticatedWsUrl(pathWithQuery: string): Promise<string> {
  const base = getApiBase();
  const originUrl = base ? new URL(base) : new URL(window.location.href);
  const protocol = originUrl.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = new URL(`${protocol}//${originUrl.host}${pathWithQuery}`);
  try {
    const token = isNative() ? await loadNativeToken() : nativeToken;
    if (token) {
      const response = await fetch(apiUrl('/api/auth/ws-ticket'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      if (response.ok) {
        const data = await response.json().catch(() => ({}));
        if (typeof data?.ticket === 'string' && data.ticket) {
          wsUrl.searchParams.set('ticket', data.ticket);
        }
      }
    }
  } catch {
    // WebView cookies act as fallback when WS ticket fetch is offline.
  }
  return wsUrl.toString();
}

export async function cloudflareRequest<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  if (isNative()) await loadNativeToken();
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (isNative()) headers['X-Client-Platform'] = 'capacitor-android';
  if (nativeToken) headers.Authorization = 'Bearer ' + nativeToken;
  const r = await fetch(apiUrl('/api' + path), {
    method,
    credentials: 'include',
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(d.error || 'लगइन सेवा उपलब्ध भएन।') as Error & { status?: number };
    err.status = r.status;
    throw err;
  }
  return d as T;
}

export async function refreshCloudflareSession() {
  try {
    const r = await cloudflareRequest<{ user: CloudflareUser | null }>('/auth/session');
    current = r.user ? { ...r.user, emailVerified: !!r.user.emailVerified } : null;
    writeCachedUser(current);
    if (!current && isNative()) {
      nativeToken = null;
      await Preferences.remove({ key: 'gchautari.native.session' }).catch(() => {});
    }
  } catch (err) {
    const status = (err as { status?: number } | null)?.status;
    if (status === 401 || status === 403) {
      current = null;
      writeCachedUser(null);
      if (isNative()) {
        nativeToken = null;
        await Preferences.remove({ key: 'gchautari.native.session' }).catch(() => {});
      }
    } else {
      // Offline / transient network error: keep last verified session like WhatsApp/Messenger.
      current = current ?? readCachedUser();
    }
  }
  ready = true;
  listeners.forEach((fn) => fn(current));
}

export function notifyWsSessionRevoked() {
  void refreshCloudflareSession();
}

const refresh = refreshCloudflareSession;

export function onCloudflareAuthStateChanged(fn: (user: CloudflareUser | null) => void) {
  listeners.add(fn);
  if (ready) fn(current);
  else void refresh();
  return () => {
    listeners.delete(fn);
  };
}

async function persistNativeAuthToken(data: any) {
  if (isNative() && typeof data?.token === 'string' && data.token) {
    nativeToken = data.token;
    await Preferences.set({ key: 'gchautari.native.session', value: data.token }).catch(() => {});
  }
}

export async function signInWithEmail(email: string, password: string) {
  if (isNative()) {
    nativeToken = null;
    await Preferences.remove({ key: 'gchautari.native.session' });
  }
  const res = await cloudflareRequest<{ token?: string }>('/auth/login', 'POST', { email, password });
  await persistNativeAuthToken(res);
  await refresh();
}

export async function createAccountWithEmail(
  email: string,
  password: string,
  dateOfBirth: string,
  acceptTerms: boolean,
  acceptPrivacy: boolean
): Promise<{ verificationRequired?: boolean; message?: string }> {
  if (isNative()) {
    nativeToken = null;
    await Preferences.remove({ key: 'gchautari.native.session' });
  }
  return cloudflareRequest<{ verificationRequired?: boolean; message?: string }>('/auth/register', 'POST', {
    email,
    password,
    dateOfBirth,
    acceptTerms,
    acceptPrivacy,
  });
}

export async function verifyEmailRegistration(email: string, code: string): Promise<void> {
  const res = await cloudflareRequest<{ token?: string }>('/auth/verify-email', 'POST', { email, code });
  await persistNativeAuthToken(res);
  await refresh();
}

export async function completeLegalAcceptance(
  dateOfBirth: string,
  acceptTerms: boolean,
  acceptPrivacy: boolean
) {
  await cloudflareRequest('/auth/complete-legal', 'POST', {
    dateOfBirth,
    acceptTerms,
    acceptPrivacy,
  });
  await refresh();
}

export async function signOutCloudflare() {
  const prevUid = current?.uid || null;
  try {
    const lastFcm = typeof localStorage !== 'undefined' ? localStorage.getItem('gchautari.lastFcmToken') || '' : '';
    if (lastFcm) {
      await cloudflareRequest('/push/fcm/subscribe', 'DELETE', { token: lastFcm }).catch(() => {});
    }
    if (!isNative() && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const reg of regs) {
          const sub = await reg.pushManager?.getSubscription?.();
          if (sub?.endpoint) {
            const endpoint = sub.endpoint;
            await sub.unsubscribe().catch(() => {});
            await cloudflareRequest('/push/subscribe', 'DELETE', { endpoint }).catch(() => {});
          }
        }
      } catch {}
    }
    await cloudflareRequest('/auth/logout', 'POST', {});
  } finally {
    nativeToken = null;
    if (isNative()) await Preferences.remove({ key: 'gchautari.native.session' }).catch(() => {});
    current = null;
    await wipeAllLocalUserData(prevUid);
    ready = true;
    try {
      window.dispatchEvent(new Event('gchautari:auth-signout'));
    } catch {}
    listeners.forEach((fn) => fn(null));
  }
}

export async function requestPasswordReset(email: string): Promise<{ message?: string }> {
  return cloudflareRequest<{ ok: boolean; message?: string }>('/auth/forgot-password', 'POST', { email });
}

export async function confirmPasswordReset(email: string, code: string, newPassword: string): Promise<void> {
  const res = await cloudflareRequest<{ token?: string }>('/auth/reset-password', 'POST', { email, code, newPassword });
  await persistNativeAuthToken(res);
  await refresh();
}

export async function deleteCloudflareAccount(input: { password?: string; confirmText?: string }): Promise<void> {
  const prevUid = current?.uid || null;
  await cloudflareRequest('/auth/account', 'DELETE', input);
  nativeToken = null;
  if (isNative()) await Preferences.remove({ key: 'gchautari.native.session' }).catch(() => {});
  current = null;
  await wipeAllLocalUserData(prevUid, { deleteE2eeKeys: true });
  ready = true;
  try {
    window.dispatchEvent(new Event('gchautari:auth-signout'));
  } catch {}
  listeners.forEach((fn) => fn(null));
}

let deepLinkListenerReady = false;
async function completeNativeDeepLink(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'gchautari:') return;
    if (parsed.hostname === 'add') {
      const uname = String(
        parsed.searchParams.get('u') || parsed.searchParams.get('username') || parsed.pathname.replace(/^\/+/, '') || ''
      ).trim();
      if (uname) {
        window.dispatchEvent(
          new CustomEvent('khelghar:deep-link', { detail: { action: 'add_friend', username: uname } })
        );
      }
      return;
    }
    if (parsed.hostname !== 'auth') return;
    const code = parsed.searchParams.get('code');
    if (!code) return;
    await Browser.close().catch(() => {});
    const response = await fetch(apiUrl('/api/auth/native/exchange'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.token) {
      throw new Error(data.error || 'Google Login पूरा भएन।');
    }
    const accessToken = String(data.token);
    nativeToken = accessToken;
    await Preferences.set({ key: 'gchautari.native.session', value: accessToken });
    current = data.user || null;
    writeCachedUser(current);
    ready = true;
    listeners.forEach((fn) => fn(current));
    await refresh();
  } catch (error) {
    console.error('Native Google sign-in failed', error);
    try {
      window.dispatchEvent(
        new CustomEvent('gchautari:native-auth-error', {
          detail: { message: error instanceof Error ? error.message : 'Google Login पूरा भएन।' },
        })
      );
    } catch {}
  }
}

async function setupNativeDeepLinks() {
  if (!isNative() || deepLinkListenerReady) return;
  deepLinkListenerReady = true;
  await App.addListener('appUrlOpen', ({ url }) => completeNativeDeepLink(url));
  const launch = await App.getLaunchUrl();
  if (launch?.url) await completeNativeDeepLink(launch.url);
}

if (isNative()) {
  void setupNativeDeepLinks()
    .then(() => loadNativeToken())
    .then(() => refresh());
}

export async function startGoogleSignIn() {
  if (isNative()) {
    await setupNativeDeepLinks();
    await Browser.open({
      url: API_ORIGIN + '/api/auth/google/start?native=1',
      presentationStyle: 'fullscreen',
    });
    return;
  }
  window.location.assign('/api/auth/google/start');
}

export function getCurrentCloudflareUser() {
  return current;
}
