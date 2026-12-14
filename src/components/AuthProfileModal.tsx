import React, { useEffect, useRef, useState } from 'react';
import {
  apiUrl,
  CloudflareUser,
  completeLegalAcceptance,
  confirmPasswordReset,
  createAccountWithEmail,
  deleteCloudflareAccount,
  isNativePlatform,
  requestPasswordReset,
  sanitizeWallpaperCss,
  sanitizeWallpaperImageUrl,
  signInWithEmail,
  verifyEmailRegistration,
  signOutCloudflare,
  startGoogleSignIn,
} from '../lib/cloudflareAuth';
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronRight,
  Copy,
  Download,
  Image as ImageIcon,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  QrCode,
  RefreshCw,
  Shield,
  ShieldBan,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';

import {
  AVATAR_COLORS,
  BlockedUserItem,
  createE2eeBackupWithSavedMigration,
  createUserProfile,
  formatSafetyCode,
  getBlockedUsers,
  removeProfileAvatar,
  unblockUser,
  updateUserDisplayName,
  uploadProfileAvatar,
} from '../lib/cloudflareService';
import {
  type E2eeBackupStatus,
  getE2eeBackupStatus,
  getLocalE2eeIdentitySnapshot,
  isWebCryptoSupported,
  resetAndGenerateE2eeIdentity,
  restoreE2eeBackup,
} from '../lib/e2ee';
import { UserProfile, WallpaperPreset, WallpaperQuota } from '../types/game';
import FamilyProfilePanel from './FamilyProfilePanel';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  authUser: CloudflareUser | null;
  profile: UserProfile | null;
  onProfileCreated: (profile: UserProfile) => void;
  onAuthRefreshed?: () => void;
  wallpapers?: WallpaperPreset[];
  selectedWallpaperId?: string;
  wallpaperQuota?: WallpaperQuota | null;
  onSelectWallpaper?: (wallpaperId: string) => Promise<void>;
  isAdmin?: boolean;
  onOpenAdmin?: () => void;
  onOpenQr?: () => void;
}

export const AuthProfileModal: React.FC<Props> = ({
  isOpen,
  onClose,
  authUser,
  profile,
  onProfileCreated,
  onAuthRefreshed,
  wallpapers = [],
  selectedWallpaperId = 'default-emerald',
  wallpaperQuota = null,
  onSelectWallpaper,
  isAdmin = false,
  onOpenAdmin,
  onOpenQr,
}) => {
  const [authTab, setAuthTab] = useState<'google' | 'email'>('google');
  const [emailMode, setEmailMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [emailVerifyCode, setEmailVerifyCode] = useState('');
  const [emailVerifyPending, setEmailVerifyPending] = useState(false);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [resetCodeSent, setResetCodeSent] = useState(false);
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState(authUser?.displayName || '');
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);
  const [editingProfile, setEditingProfile] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [blockedUsers, setBlockedUsers] = useState<BlockedUserItem[]>([]);
  const [showBlockedList, setShowBlockedList] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [unauthorizedHost, setUnauthorizedHost] = useState('');
  const [copiedHost, setCopiedHost] = useState(false);
  const [copiedUsername, setCopiedUsername] = useState(false);
  const [gMode, setGMode] = useState<'child' | 'adult'>('child');
  const [savingWallpaperId, setSavingWallpaperId] = useState<string | null>(null);
  const [e2eeFingerprint, setE2eeFingerprint] = useState('');
  const [e2eeBackup, setE2eeBackup] = useState<E2eeBackupStatus | null>(null);
  const [e2eePassphrase, setE2eePassphrase] = useState('');
  const [e2eeBusy, setE2eeBusy] = useState(false);
  const [e2eeCopied, setE2eeCopied] = useState(false);
  const [e2eeShowRestoreOld, setE2eeShowRestoreOld] = useState(false);
  const [settingsPage, setSettingsPage] = useState<
    'home' | 'profile' | 'account' | 'privacy' | 'chats' | 'ai' | 'updates'
  >('home');

  const refreshE2eeState = async (uid: string) => {
    if (!uid || !isWebCryptoSupported()) return;
    const [localId, backup] = await Promise.all([
      getLocalE2eeIdentitySnapshot(uid).catch(() => null),
      getE2eeBackupStatus(true).catch(() => null),
    ]);
    setE2eeFingerprint(localId?.fingerprint || '');
    setE2eeBackup(backup);
  };

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setAvatarColor(profile.avatarColor);
      try {
        setGMode(localStorage.getItem(`gchautari.gMode.${profile.uid}`) === 'adult' ? 'adult' : 'child');
      } catch {
        setGMode('child');
      }
    } else if (authUser?.displayName && !displayName) {
      setDisplayName(authUser.displayName);
    }
  }, [profile, authUser, displayName]);

  useEffect(() => {
    if (!isOpen || !profile) {
      setSettingsPage('home');
      setShowBlockedList(false);
      setShowDeleteAccount(false);
      setDeletePassword('');
      setDeleteConfirmText('');
      setE2eePassphrase('');
      setE2eeShowRestoreOld(false);
      setError('');
      setInfoMsg('');
      return;
    }
    void getBlockedUsers()
      .then(setBlockedUsers)
      .catch(() => setBlockedUsers([]));
    void refreshE2eeState(profile.uid);
  }, [isOpen, profile?.uid]);

  useEffect(() => {
    const onNativeAuthError = (event: Event) => {
      const msg = (event as CustomEvent<{ message?: string }>).detail?.message;
      if (msg) setError(msg);
      setLoading(false);
    };
    window.addEventListener('gchautari:native-auth-error', onNativeAuthError);
    return () => window.removeEventListener('gchautari:native-auth-error', onNativeAuthError);
  }, []);

  if (!isOpen) return null;

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError('');
    setInfoMsg('');
    setUnauthorizedHost('');
    setCopiedHost(false);
    try {
      await startGoogleSignIn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('unauthorized-domain')) {
        const host = window.location.hostname;
        setUnauthorizedHost(host);
        setError(
          `यो डोमेन (${host}) Google OAuth अनुमति नभएको डोमेन हो। Cloudflare Worker मा Google OAuth सेटअप जाँच्नुहोस्।`
        );
      } else if (msg.includes('popup-blocked')) {
        setError('ब्राउजरले Google Sign-In popup रोकेको छ। Popup अनुमति दिनुहोस् वा Email र Password बाट लगइन गर्नुहोस्।');
      } else {
        setError(msg || 'Google Sign-In असफल भयो।');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setInfoMsg('');
    try {
      if (emailMode === 'signup' && !emailVerifyPending) {
        const result = await createAccountWithEmail(emailInput.trim(), passwordInput, dateOfBirth, acceptTerms, acceptPrivacy);
        if (result.verificationRequired) {
          setEmailVerifyPending(true);
          setInfoMsg(result.message || 'तपाईंको Email मा ६ अंकको प्रमाणिकरण कोड पठाइएको छ।');
        }
      } else if (emailMode === 'signup' && emailVerifyPending) {
        await verifyEmailRegistration(emailInput.trim(), emailVerifyCode.trim());
        setEmailVerifyPending(false);
        setEmailVerifyCode('');
        setInfoMsg('Email प्रमाणित भयो। खाता सफलतापूर्वक बन्यो।');
        onAuthRefreshed?.();
      } else {
        await signInWithEmail(emailInput.trim(), passwordInput);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('operation-not-allowed')) {
        setError('Cloudflare Email/Password सेवा अहिले उपलब्ध छैन।');
      } else if (msg.includes('invalid-credential') || msg.includes('wrong-password')) {
        setError('Email वा Password मिलेन। कृपया जाँच गर्नुहोस्।');
      } else if (msg.includes('email-already-in-use')) {
        setError('यो Email पहिले नै दर्ता छ। Sign In छान्नुहोस्।');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setInfoMsg('');
    try {
      if (!resetCodeSent) {
        const res = await requestPasswordReset(emailInput.trim());
        setResetCodeSent(true);
        setInfoMsg(res.message || 'तपाईंको Email मा ६-अंकको OTP कोड पठाइयो।');
      } else {
        await confirmPasswordReset(emailInput.trim(), resetCode.trim(), newPasswordInput);
        setEmailMode('signin');
        setResetCodeSent(false);
        setResetCode('');
        setNewPasswordInput('');
        setInfoMsg('पासवर्ड सफलतापूर्वक बदलियो र लगइन भयो।');
        onAuthRefreshed?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'पासवर्ड रिसेट गर्न सकिएन।');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteLegal = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await completeLegalAcceptance(dateOfBirth, acceptTerms, acceptPrivacy);
      setInfoMsg('जन्ममिति र कानुनी सर्तहरू सुरक्षित भए।');
      onAuthRefreshed?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'जानकारी सुरक्षित गर्न सकिएन।');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) return;
    setLoading(true);
    setError('');
    try {
      const created = await createUserProfile({
        uid: authUser.uid,
        email: authUser.email || `${authUser.uid}@chautari.app`,
        username,
        displayName: displayName || username,
        avatarColor,
      });
      onProfileCreated(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'प्रोफाइल बनाउन सकिएन।');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setLoading(true);
    setError('');
    try {
      await updateUserDisplayName(profile.uid, displayName, avatarColor);
      onProfileCreated({ ...profile, displayName: displayName.trim().slice(0, 40), avatarColor });
      setEditingProfile(false);
      setInfoMsg('तपाईंको Display Name अद्यावधिक भयो।');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'नाम परिवर्तन गर्न सकिएन।');
    } finally {
      setLoading(false);
    }
  };

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !profile) return;
    setAvatarUploading(true);
    setError('');
    setInfoMsg('');
    try {
      const nextUrl = await uploadProfileAvatar(file);
      onProfileCreated({ ...profile, avatarUrl: nextUrl || `/api/avatar/${profile.uid}?v=${Date.now()}` });
      onAuthRefreshed?.();
      setInfoMsg('प्रोफाइल फोटो अपडेट भयो।');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'फोटो अपलोड गर्न सकिएन।');
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!profile) return;
    setAvatarUploading(true);
    setError('');
    setInfoMsg('');
    try {
      await removeProfileAvatar();
      onProfileCreated({ ...profile, avatarUrl: '' });
      onAuthRefreshed?.();
      setInfoMsg('प्रोफाइल फोटो हटाइयो।');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'फोटो हटाउन सकिएन।');
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleUnblock = async (targetUid: string) => {
    setError('');
    try {
      await unblockUser(targetUid);
      setBlockedUsers((prev) => prev.filter((item) => item.uid !== targetUid));
      setInfoMsg('प्रयोगकर्ता Unblock गरियो।');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unblock गर्न सकिएन।');
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      setError('खाता मेटाउन पुष्टि बक्समा DELETE लेख्नुहोस्।');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await deleteCloudflareAccount({
        password: deletePassword || undefined,
        confirmText: deleteConfirmText.trim(),
      });
      setShowDeleteAccount(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'खाता मेटाउन सकिएन।');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await signOutCloudflare();
    setEditingProfile(false);
    onClose();
  };

  const isSettingsView = Boolean(
    authUser &&
      authUser.dateOfBirth &&
      authUser.termsVersion === '2026-12-05' &&
      authUser.termsAcceptedAt &&
      profile
  );

  const settingsTitleMap: Record<typeof settingsPage, string> = {
    home: 'सेटिङ',
    profile: 'प्रोफाइल',
    account: 'खाता',
    privacy: 'गोपनीयता र ब्लक',
    chats: 'च्याट र Wallpaper',
    ai: 'G AI र परिवार',
    updates: 'एप अपडेट र संस्करण',
  };

  const hasNativeUpdater =
    isNativePlatform() && typeof (window as any).GChautariAndroid?.getAppVersionCode === 'function';
  const appVersionName = hasNativeUpdater
    ? String((window as any).GChautariAndroid.getAppVersionName?.() || '1.0')
    : '';
  const appVersionCode = hasNativeUpdater ? Number((window as any).GChautariAndroid.getAppVersionCode?.() || 0) : 0;
  const activeWallpaper = wallpapers.find((w) => w.id === (selectedWallpaperId || 'default-emerald')) || wallpapers[0];

  return (
    <div
      className={`fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-sm ${
        isSettingsView
          ? 'p-0 sm:p-4 sm:pt-[max(1rem,env(safe-area-inset-top))] sm:pb-[max(1rem,env(safe-area-inset-bottom))]'
          : 'p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]'
      }`}
    >
      <div
        className={`chautari-card flex w-full flex-col overflow-hidden ${
          isSettingsView
            ? 'h-[100dvh] rounded-none sm:h-auto sm:max-h-[88dvh] sm:max-w-lg sm:rounded-2xl'
            : 'max-h-[90dvh] max-w-md space-y-5 overflow-y-auto rounded-2xl p-5 sm:p-6'
        }`}
      >
        {isSettingsView ? (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0B1219]/95 px-2 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:pt-2.5">
            <div className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setInfoMsg('');
                  if (settingsPage !== 'home') {
                    setSettingsPage('home');
                  } else {
                    onClose();
                  }
                }}
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
                aria-label={settingsPage !== 'home' ? 'पछाडि जानुहोस्' : 'बन्द गर्नुहोस्'}
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <h2 className="truncate font-display text-lg font-semibold text-white">
                {settingsTitleMap[settingsPage]}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
              aria-label="बन्द गर्नुहोस्"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold text-white">
              {!authUser ? 'खाता लगइन गर्नुहोस्' : 'Display Name र प्रोफाइल बनाउनुहोस्'}
            </h2>
            {(!authUser || profile) && (
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                aria-label="बन्द गर्नुहोस्"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        )}

        <div className={isSettingsView ? 'flex-1 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]' : 'space-y-4'}>
          {(error || infoMsg) && (
            <div className={isSettingsView ? 'space-y-2 px-4 pt-3' : 'space-y-2'}>
              {error && (
                <div className="space-y-2 rounded-xl border border-rose-400/40 bg-rose-500/15 p-3 text-xs leading-relaxed text-rose-200">
                  <div>{error}</div>
                  {unauthorizedHost && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(unauthorizedHost);
                        setCopiedHost(true);
                      }}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-300/40 bg-rose-500/25 px-2.5 py-1.5 font-mono text-[11px] text-rose-100 hover:bg-rose-500/35"
                    >
                      {copiedHost ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedHost ? 'कपी भयो!' : `कपी गर्नुहोस्: ${unauthorizedHost}`}</span>
                    </button>
                  )}
                </div>
              )}

              {infoMsg && (
                <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 p-3 text-xs leading-relaxed text-emerald-200">
                  {infoMsg}
                </div>
              )}
            </div>
          )}

        {!authUser ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-[#0E141B]/80 p-3 text-xs text-slate-300">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                Email लगइनको लागि मात्र प्रयोग हुन्छ। अन्य प्रयोगकर्ताहरूले तपाईंको{' '}
                <strong className="text-emerald-300">Display Name</strong> मात्र देख्नेछन्।
              </span>
            </div>

            {/* Login Method Tabs */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-emerald-400/15 bg-[#09121C] p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('google');
                  setError('');
                  setInfoMsg('');
                  setUnauthorizedHost('');
                }}
                className={`cursor-pointer rounded-lg py-2 text-xs font-bold ${
                  authTab === 'google' ? 'chautari-btn-primary text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                Google (Gmail)
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('email');
                  setError('');
                  setInfoMsg('');
                  setUnauthorizedHost('');
                }}
                className={`cursor-pointer rounded-lg py-2 text-xs font-bold ${
                  authTab === 'email' ? 'chautari-btn-primary text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                Email र Password
              </button>
            </div>

            {authTab === 'google' ? (
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="chautari-btn-primary w-full cursor-pointer rounded-xl px-4 py-3 text-sm font-bold disabled:opacity-60"
              >
                {loading ? 'जोडिँदैछ...' : 'Google बाट साइन-इन गर्नुहोस्'}
              </button>
            ) : emailMode === 'forgot' ? (
              <form onSubmit={handleForgotPassword} className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-emerald-300">पासवर्ड रिसेट (OTP)</span>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('signin');
                      setResetCodeSent(false);
                      setError('');
                    }}
                    className="cursor-pointer font-medium text-slate-300 hover:text-white hover:underline"
                  >
                    लगइनमा फर्कनुहोस्
                  </button>
                </div>

                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="yourname@example.com"
                  className="w-full rounded-xl border border-white/15 bg-[#0E141B] px-3.5 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                />

                {resetCodeSent && (
                  <>
                    <input
                      type="text"
                      required
                      inputMode="numeric"
                      maxLength={6}
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="Email मा आएको ६-अंकको कोड"
                      className="w-full rounded-xl border border-white/15 bg-[#0E141B] px-3.5 py-2.5 text-sm tracking-widest text-white focus:border-emerald-400 focus:outline-none"
                    />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPasswordInput}
                      onChange={(e) => setNewPasswordInput(e.target.value)}
                      placeholder="नयाँ Password (कम्तिमा ८ अक्षर)"
                      className="w-full rounded-xl border border-white/15 bg-[#0E141B] px-3.5 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>
                    {loading
                      ? 'प्रक्रिया हुँदैछ...'
                      : resetCodeSent
                        ? 'कोड प्रमाणित गरेर पासवर्ड बदल्नुहोस्'
                        : 'OTP कोड पठाउनुहोस्'}
                  </span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleEmailAuth} className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">
                    {emailMode === 'signin' ? 'पहिले नै खाता छ?' : 'नयाँ खाता बनाउँदै हुनुहुन्छ?'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode(emailMode === 'signin' ? 'signup' : 'signin');
                      setError('');
                    }}
                    className="cursor-pointer font-medium text-emerald-300 hover:underline"
                  >
                    {emailMode === 'signin' ? 'नयाँ खाता खोल्नुहोस्' : 'साइन-इन गर्नुहोस्'}
                  </button>
                </div>

                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="yourname@example.com"
                  className="w-full rounded-xl border border-white/15 bg-[#0E141B] px-3.5 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                />
                {emailMode === 'signup' && emailVerifyPending && (
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={emailVerifyCode}
                    onChange={(e) => setEmailVerifyCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="Email मा आएको ६-अंकको प्रमाणिकरण कोड"
                    className="w-full rounded-xl border border-emerald-400/40 bg-[#0E141B] px-3.5 py-2.5 text-sm tracking-widest text-white focus:border-emerald-400 focus:outline-none"
                  />
                )}
                {emailMode === 'signup' && !emailVerifyPending && (
                  <>
                    <label className="block text-xs text-slate-300">
                      जन्ममिति (१८ वर्ष वा माथि)
                      <input
                        type="date"
                        required
                        max={new Date(Date.now() - 18 * 365.2425 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)}
                        value={dateOfBirth}
                        onChange={(e) => setDateOfBirth(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-white/15 bg-[#0E141B] px-3.5 py-2.5 text-sm text-white"
                      />
                    </label>
                    <div className="space-y-2 rounded-xl border border-white/10 bg-[#0E141B] p-3 text-xs text-slate-300">
                      <p>
                        <strong className="text-emerald-300">Terms & Conditions:</strong> नियमसम्मत प्रयोग, अरूको
                        अधिकार र गोपनीयताको सम्मान तथा दुरुपयोग नगर्ने सहमति।
                      </p>
                      <p>
                        <strong className="text-emerald-300">Privacy Policy:</strong> खाता र सेवा सञ्चालनका लागि
                        आवश्यक डेटा सुरक्षित Cloudflare सेवामा प्रशोधन हुन सक्छ।
                      </p>
                      <label className="flex gap-2">
                        <input
                          type="checkbox"
                          required
                          checked={acceptTerms}
                          onChange={(e) => setAcceptTerms(e.target.checked)}
                        />
                        Terms & Conditions स्वीकार गर्छु।
                      </label>
                      <label className="flex gap-2">
                        <input
                          type="checkbox"
                          required
                          checked={acceptPrivacy}
                          onChange={(e) => setAcceptPrivacy(e.target.checked)}
                        />
                        Privacy Policy स्वीकार गर्छु।
                      </label>
                    </div>
                  </>
                )}
                <input
                  type="password"
                  required
                  minLength={8}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Password (कम्तिमा ८ अक्षर)"
                  className="w-full rounded-xl border border-white/15 bg-[#0E141B] px-3.5 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                />
                {emailMode === 'signin' && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setEmailMode('forgot');
                        setResetCodeSent(false);
                        setError('');
                        setInfoMsg('');
                      }}
                      className="cursor-pointer text-xs text-cyan-300 hover:underline"
                    >
                      पासवर्ड बिर्सनुभयो?
                    </button>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  <Mail className="h-4 w-4" />
                  <span>
                    {loading
                      ? 'प्रक्रिया हुँदैछ...'
                      : emailMode === 'signin'
                        ? 'Email बाट साइन-इन गर्नुहोस्'
                        : emailVerifyPending ? 'OTP प्रमाणित गरी खाता खोल्नुहोस्' : 'Email मा OTP पठाउनुहोस्'}
                  </span>
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-full cursor-pointer py-2 text-xs text-slate-400 hover:text-slate-200"
            >
              अहिले पछि गर्नुहोस्
            </button>
          </div>
        ) : !authUser.dateOfBirth || authUser.termsVersion !== '2026-12-05' || !authUser.termsAcceptedAt ? (
          <form onSubmit={handleCompleteLegal} className="space-y-4">
            <p className="text-sm text-slate-300">
              पुरानो खाता भएका सबै प्रयोगकर्ताले नयाँ सुरक्षा नियम पूरा गर्नुपर्छ। जन्ममिति निजी रहनेछ र १८ वर्ष वा
              माथिका व्यक्तिले मात्र एप प्रयोग गर्न पाउनेछन्।
            </p>
            <label className="block text-xs text-slate-300">
              जन्ममिति (Date of Birth)
              <input
                type="date"
                required
                max={new Date(Date.now() - 18 * 365.2425 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)}
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/15 bg-[#0E141B] px-3.5 py-2.5 text-sm text-white"
              />
            </label>
            <div className="space-y-3 rounded-xl border border-white/10 bg-[#0E141B] p-3 text-xs text-slate-300">
              <p>
                <strong className="text-emerald-300">Terms & Conditions:</strong> एप प्रयोग गर्दा कानुनसम्मत व्यवहार
                गर्ने, अरूको अधिकार र गोपनीयताको सम्मान गर्ने, दुरुपयोग वा हानिकारक गतिविधि नगर्ने र नियम उल्लङ्घनमा
                पहुँच सीमित हुन सक्ने कुरामा सहमति जनाउनुहुन्छ।
              </p>
              <p>
                <strong className="text-emerald-300">Privacy Policy:</strong> खाता, प्रोफाइल, सन्देश/कल र एप
                सञ्चालनका लागि आवश्यक डेटा Cloudflare सेवामा प्रशोधन तथा सुरक्षित हुन सक्छ। निजी सामग्री अनधिकृत
                व्यक्तिसँग साझा गरिने छैन।
              </p>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  required
                  checked={acceptTerms}
                  onChange={(e) => setAcceptTerms(e.target.checked)}
                  className="mt-0.5"
                />
                <span>मैले Terms & Conditions पढेँ र स्वीकार गर्छु।</span>
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  required
                  checked={acceptPrivacy}
                  onChange={(e) => setAcceptPrivacy(e.target.checked)}
                  className="mt-0.5"
                />
                <span>मैले Privacy Policy पढेँ र स्वीकार गर्छु।</span>
              </label>
            </div>
            <button
              type="submit"
              disabled={loading || !dateOfBirth || !acceptTerms || !acceptPrivacy}
              className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white disabled:opacity-60"
            >
              {loading ? 'सुरक्षित हुँदैछ...' : 'स्वीकार गरेर अगाडि बढ्नुहोस्'}
            </button>
            <button type="button" onClick={handleLogout} className="w-full text-xs text-rose-300">
              स्वीकार नगर्ने / लगआउट
            </button>
          </form>
        ) : !profile ? (
          <form onSubmit={handleCreateProfile} className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-[#0E141B] p-3 text-xs text-slate-300">
              तपाईंको Email गोप्य रहनेछ। अरू प्रयोगकर्ताले तपाईंको{' '}
              <strong className="text-emerald-300">Display Name</strong> मात्र देख्नेछन्।
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">
                प्रदर्शन नाम (Display Name — अरूले देख्ने नाम)
              </label>
              <input
                type="text"
                required
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="जस्तै: गोपाल / हिमालय"
                className="w-full rounded-xl border border-white/15 bg-[#0E141B] px-3.5 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">
                अद्वितीय Username (साथी खोज्नको लागि, जस्तै: gopal_khel)
              </label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={24}
                pattern="[a-zA-Z0-9_]+"
                value={username}
                onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                placeholder="gopal_khel"
                className="w-full rounded-xl border border-white/15 bg-[#0E141B] px-3.5 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">प्रोफाइल रङ छान्नुहोस्</label>
              <div className="flex items-center gap-2.5">
                {AVATAR_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setAvatarColor(col)}
                    className={`h-9 w-9 cursor-pointer rounded-full border-2 transition-transform ${
                      avatarColor === col ? 'scale-110 border-white' : 'border-transparent opacity-75'
                    }`}
                    style={{ backgroundColor: col }}
                  />
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
            >
              <UserCheck className="h-4 w-4" />
              <span>{loading ? 'बन्दैछ...' : 'प्रोफाइल सेभ गर्नुहोस्'}</span>
            </button>
          </form>
        ) : (
          <div>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handleAvatarSelected}
            />

            {settingsPage === 'home' && (
              <div className="divide-y divide-white/[0.07]">
                {/* WhatsApp-style Profile Header Row */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setError('');
                    setInfoMsg('');
                    setSettingsPage('profile');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSettingsPage('profile');
                    }
                  }}
                  className="flex w-full cursor-pointer items-center gap-3.5 px-4 py-4 text-left transition-colors hover:bg-white/[0.03] active:bg-white/[0.06]"
                >
                  <div
                    className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full text-lg font-bold text-white ring-2 ring-white/15"
                    style={{ backgroundColor: profile.avatarColor }}
                  >
                    {profile.avatarUrl ? (
                      <img src={apiUrl(profile.avatarUrl)} alt="" className="h-full w-full object-cover" />
                    ) : (
                      profile.displayName.slice(0, 1).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-semibold text-white">{profile.displayName}</div>
                    <div className="mt-0.5 truncate text-xs text-slate-400">
                      <span className="font-mono text-emerald-300">@{profile.username}</span>
                      <span aria-hidden="true"> · </span>
                      <span>प्रोफाइल र फोटो सम्पादन</span>
                    </div>
                  </div>
                  {onOpenQr && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onClose();
                        onOpenQr();
                      }}
                      className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-emerald-300 transition-colors hover:bg-emerald-500/15"
                      title="मेरो QR कोड / Scan"
                      aria-label="मेरो QR कोड / Scan"
                    >
                      <QrCode className="h-5 w-5" />
                    </button>
                  )}
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" />
                </div>

                {/* Settings Navigation List */}
                <div className="divide-y divide-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => setSettingsPage('account')}
                    className="flex min-h-[62px] w-full cursor-pointer items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-white/[0.03] active:bg-white/[0.06]"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-300">
                      <KeyRound className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-medium text-white">खाता</div>
                      <div className="truncate text-xs text-slate-400">इमेल, लगआउट र खाता मेटाउने</div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setSettingsPage('privacy')}
                    className="flex min-h-[62px] w-full cursor-pointer items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-white/[0.03] active:bg-white/[0.06]"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-500/12 text-sky-300">
                      <ShieldBan className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[15px] font-medium text-white">
                        <span>गोपनीयता र ब्लक</span>
                        {!e2eeFingerprint && e2eeBackup?.hasBackup && (
                          <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                            Key Restore बाँकी
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-slate-400">
                        E2EE ब्याकअप · ब्लक गरिएका ({blockedUsers.length})
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                  </button>

                  {wallpapers.length > 0 && onSelectWallpaper && (
                    <button
                      type="button"
                      onClick={() => setSettingsPage('chats')}
                      className="flex min-h-[62px] w-full cursor-pointer items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-white/[0.03] active:bg-white/[0.06]"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cyan-500/12 text-cyan-300">
                        <ImageIcon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-medium text-white">च्याट र Wallpaper</div>
                        <div className="truncate text-xs text-slate-400">
                          {activeWallpaper?.name || 'Default Wallpaper'}
                          {wallpaperQuota
                            ? ` · आज बाँकी ${wallpaperQuota.remainingToday}/${wallpaperQuota.dailyLimit}`
                            : ''}
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setSettingsPage('ai')}
                    className="flex min-h-[62px] w-full cursor-pointer items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-white/[0.03] active:bg-white/[0.06]"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-violet-500/12 text-violet-300">
                      <Sparkles className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-medium text-white">G AI र परिवार</div>
                      <div className="truncate text-xs text-slate-400">
                        {gMode === 'child' ? 'बच्चा मोड' : 'वयस्क मोड'} · पारिवारिक ज्ञान र PIN
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                  </button>

                  {hasNativeUpdater && (
                    <button
                      type="button"
                      onClick={() => setSettingsPage('updates')}
                      className="flex min-h-[62px] w-full cursor-pointer items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-white/[0.03] active:bg-white/[0.06]"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-300">
                        <Download className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-medium text-white">एप अपडेट र संस्करण</div>
                        <div className="truncate text-xs text-slate-400">
                          v{appVersionName} ({appVersionCode})
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                    </button>
                  )}

                  {isAdmin && onOpenAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAdmin();
                      }}
                      className="flex min-h-[62px] w-full cursor-pointer items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-amber-500/10 active:bg-amber-500/15"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-300">
                        <Shield className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-medium text-amber-200">Admin Control Panel</div>
                        <div className="truncate text-xs text-amber-200/70">
                          सिस्टम नियम, प्रयोगकर्ता र सीमा व्यवस्थापन
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-amber-300/70" />
                    </button>
                  )}
                </div>

                {/* Bottom Logout Row */}
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex min-h-[58px] w-full cursor-pointer items-center gap-3.5 px-4 py-3 text-left text-rose-300 transition-colors hover:bg-rose-500/10"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-500/12 text-rose-300">
                    <LogOut className="h-5 w-5" />
                  </span>
                  <span className="text-[15px] font-medium">खाता लगआउट गर्नुहोस्</span>
                </button>
              </div>
            )}

            {settingsPage === 'profile' && (
              <div className="divide-y divide-white/[0.07]">
                <div className="flex flex-col items-center py-6">
                  <div className="relative">
                    <div
                      className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full text-2xl font-bold text-white ring-2 ring-white/15"
                      style={{ backgroundColor: profile.avatarColor }}
                    >
                      {profile.avatarUrl ? (
                        <img src={apiUrl(profile.avatarUrl)} alt="" className="h-full w-full object-cover" />
                      ) : (
                        profile.displayName.slice(0, 1).toUpperCase()
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={avatarUploading}
                      onClick={() => avatarInputRef.current?.click()}
                      className="absolute bottom-0 right-0 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border-2 border-[#0E141B] bg-emerald-600 text-white shadow hover:bg-emerald-500 disabled:opacity-50"
                      title="प्रोफाइल फोटो परिवर्तन गर्नुहोस्"
                      aria-label="प्रोफाइल फोटो परिवर्तन गर्नुहोस्"
                    >
                      <Camera className="h-4 w-4" />
                    </button>
                  </div>
                  {profile.avatarUrl && (
                    <button
                      type="button"
                      disabled={avatarUploading}
                      onClick={() => void handleRemoveAvatar()}
                      className="mt-3 cursor-pointer text-xs font-medium text-rose-300 hover:underline disabled:opacity-50"
                    >
                      {avatarUploading ? 'प्रक्रिया हुँदैछ…' : 'प्रोफाइल फोटो हटाउनुहोस्'}
                    </button>
                  )}
                </div>

                <form onSubmit={handleUpdateDisplayName} className="space-y-4 px-4 py-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-400">नाम (Display Name)</label>
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-[#0E141B] px-3.5 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-slate-400">Avatar रङ</label>
                    <div className="flex items-center gap-3">
                      {AVATAR_COLORS.map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => setAvatarColor(col)}
                          className={`h-9 w-9 cursor-pointer rounded-full border-2 transition-transform ${
                            avatarColor === col ? 'scale-110 border-white' : 'border-transparent opacity-75'
                          }`}
                          style={{ backgroundColor: col }}
                          aria-label={`Avatar रङ ${col}`}
                        />
                      ))}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                  >
                    <Check className="h-4 w-4" />
                    <span>{loading ? 'सेभ हुँदैछ...' : 'परिवर्तन सेभ गर्नुहोस्'}</span>
                  </button>
                </form>

                <div className="flex items-center justify-between gap-3 px-4 py-4">
                  <div className="min-w-0">
                    <div className="text-xs text-slate-400">Username</div>
                    <div className="mt-0.5 font-mono text-sm font-medium text-emerald-300">@{profile.username}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(profile.username);
                      setCopiedUsername(true);
                      setTimeout(() => setCopiedUsername(false), 1800);
                    }}
                    className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl bg-white/8 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/15"
                  >
                    {copiedUsername ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedUsername ? 'कपी भयो' : 'कपी'}</span>
                  </button>
                </div>
              </div>
            )}

            {settingsPage === 'account' && (
              <div className="divide-y divide-white/[0.07]">
                <div className="px-4 py-4">
                  <div className="text-xs text-slate-400">दर्ता इमेल</div>
                  <div className="mt-1 truncate text-sm font-medium text-white">{authUser.email}</div>
                  <div className="mt-1 text-xs text-emerald-300">१८+ उमेर र गोपनीयता सर्त प्रमाणित</div>
                </div>

                {onOpenQr && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenQr();
                    }}
                    className="flex min-h-[56px] w-full cursor-pointer items-center justify-between px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
                  >
                    <span className="flex items-center gap-3 text-sm font-medium text-white">
                      <QrCode className="h-5 w-5 text-emerald-300" />
                      <span>मेरो QR कोड / Scan गर्नुहोस्</span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-slate-500" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex min-h-[56px] w-full cursor-pointer items-center gap-3 px-4 py-3 text-left text-sm font-medium text-slate-200 transition-colors hover:bg-white/[0.03]"
                >
                  <LogOut className="h-5 w-5 text-slate-400" />
                  <span>खाता लगआउट गर्नुहोस्</span>
                </button>

                <div className="px-4 py-4">
                  <button
                    type="button"
                    onClick={() => setShowDeleteAccount((v) => !v)}
                    className="flex min-h-[44px] w-full cursor-pointer items-center justify-between text-left text-sm font-medium text-rose-300"
                  >
                    <span className="flex items-center gap-3">
                      <Trash2 className="h-5 w-5" />
                      <span>स्थायी रूपमा खाता मेटाउनुहोस्</span>
                    </span>
                    <span className="text-xs text-rose-300/80">{showDeleteAccount ? 'बन्द' : 'खोल्नुहोस्'}</span>
                  </button>
                  {showDeleteAccount && (
                    <form onSubmit={handleDeleteAccount} className="mt-3 space-y-2.5 border-t border-rose-400/20 pt-3">
                      <p className="text-xs leading-relaxed text-rose-200/80">
                        तपाईंको खाता, प्रोफाइल फोटो, च्याट विवरण र साथी सूची स्थायी रूपमा हटाइनेछ। यो प्रक्रिया फिर्ता हुँदैन।
                      </p>
                      <input
                        type="password"
                        value={deletePassword}
                        onChange={(e) => setDeletePassword(e.target.value)}
                        placeholder="Email Password (Google खाता भए खाली छोड्नुहोस्)"
                        className="w-full rounded-xl border border-white/15 bg-[#0E141B] px-3.5 py-2.5 text-xs text-white focus:border-rose-400 focus:outline-none"
                      />
                      <input
                        type="text"
                        required
                        value={deleteConfirmText}
                        onChange={(e) => setDeleteConfirmText(e.target.value)}
                        placeholder="पुष्टि गर्न DELETE लेख्नुहोस्"
                        className="w-full rounded-xl border border-rose-400/30 bg-[#0E141B] px-3.5 py-2.5 text-xs text-white focus:border-rose-400 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={loading}
                        className="min-h-[44px] w-full cursor-pointer rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                      >
                        {loading ? 'मेटाउँदैछ…' : 'खाता स्थायी रूपमा मेटाउनुहोस्'}
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}

            {settingsPage === 'privacy' && (
              <div className="divide-y divide-white/[0.07]">
                {isWebCryptoSupported() && (
                  <div className="space-y-3 px-4 py-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                          <Lock className="h-4 w-4 text-emerald-300" />
                          <span>सुरक्षा साँचो र ब्याकअप (E2EE Recovery)</span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-400">
                          फोन हराएमा वा ब्राउजर डेटा मेटिएमा पुराना सेभ र गोप्य सन्देश पुनः खोल्न सुरक्षित Recovery Passphrase सेट गर्नुहोस्।
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold ${
                          e2eeBackup?.hasBackup
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {e2eeBackup?.hasBackup ? 'ब्याकअप सुरक्षित छ' : 'ब्याकअप छैन'}
                      </span>
                    </div>

                    {(e2eeFingerprint || e2eeBackup?.fingerprint) && (
                      <div className="rounded-xl border border-white/10 bg-[#0E141B] px-3 py-2 text-xs">
                        <div className="text-[10px] text-slate-400">
                          {e2eeFingerprint ? 'यो उपकरणको सुरक्षा कोड' : 'ब्याकअपको सुरक्षा कोड'}
                        </div>
                        <div className="mt-0.5 font-mono text-xs font-semibold tracking-wider text-emerald-300">
                          {formatSafetyCode(e2eeFingerprint || e2eeBackup?.fingerprint || '')}
                        </div>
                      </div>
                    )}

                    {(!e2eeFingerprint && e2eeBackup?.hasBackup) || e2eeShowRestoreOld ? (
                      <div className="space-y-2.5 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3">
                        <div className="text-xs font-semibold text-amber-200">
                          पुरानो खाताको सुरक्षा साँचो Restore गर्नुहोस्
                        </div>
                        <input
                          type="password"
                          value={e2eePassphrase}
                          onChange={(e) => setE2eePassphrase(e.target.value)}
                          placeholder="तपाईंको Recovery Passphrase / कोड लेख्नुहोस्"
                          className="w-full rounded-xl border border-white/15 bg-[#0E141B] px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={e2eeBusy || e2eePassphrase.trim().length < 8}
                            onClick={async () => {
                              setE2eeBusy(true);
                              setError('');
                              setInfoMsg('');
                              try {
                                const res = await restoreE2eeBackup(profile.uid, e2eePassphrase);
                                setE2eeFingerprint(res.fingerprint);
                                setE2eePassphrase('');
                                setE2eeShowRestoreOld(false);
                                await refreshE2eeState(profile.uid);
                                setInfoMsg('✓ तपाईंको सुरक्षा साँचो सफलतापूर्वक Restore भयो!');
                              } catch (e) {
                                setError(e instanceof Error ? e.message : 'साँचो Restore हुन सकेन।');
                              } finally {
                                setE2eeBusy(false);
                              }
                            }}
                            className="flex-1 cursor-pointer rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                          >
                            {e2eeBusy ? 'प्रक्रियामा…' : 'साँचो Restore गर्नुहोस्'}
                          </button>
                          {!e2eeFingerprint && (
                            <button
                              type="button"
                              disabled={e2eeBusy}
                              onClick={async () => {
                                setE2eeBusy(true);
                                setError('');
                                try {
                                  const id = await resetAndGenerateE2eeIdentity(profile.uid);
                                  if (id) setE2eeFingerprint(id.fingerprint);
                                  await refreshE2eeState(profile.uid);
                                  setInfoMsg('नयाँ सुरक्षा साँचो सुरु गरियो।');
                                } catch (e) {
                                  setError(e instanceof Error ? e.message : 'नयाँ साँचो बनाउन सकिएन।');
                                } finally {
                                  setE2eeBusy(false);
                                }
                              }}
                              className="cursor-pointer rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50"
                            >
                              नयाँ साँचो बनाउनुहोस्
                            </button>
                          )}
                        </div>
                        {e2eeShowRestoreOld && (
                          <button
                            type="button"
                            onClick={() => {
                              setE2eeShowRestoreOld(false);
                              setE2eePassphrase('');
                            }}
                            className="text-[11px] text-slate-300 underline"
                          >
                            ब्याकअप बनाउने/बदल्ने विकल्पमा फर्कनुहोस्
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#0E141B] p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-200">
                            {e2eeBackup?.hasBackup ? 'नयाँ ब्याकअप पासफ्रेज अपडेट गर्नुहोस्' : 'नयाँ Recovery ब्याकअप सेट गर्नुहोस्'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
                              const bytes = crypto.getRandomValues(new Uint8Array(20));
                              const raw = Array.from(bytes, (b) => chars[b % chars.length]).join('');
                              const formatted = raw.match(/.{1,4}/g)?.join('-') || raw;
                              setE2eePassphrase(formatted);
                              setE2eeCopied(false);
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[10px] font-semibold text-cyan-300 hover:bg-white/15"
                          >
                            <RefreshCw className="h-3 w-3" /> कोड बनाउनुहोस्
                          </button>
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={e2eePassphrase}
                            onChange={(e) => {
                              setE2eePassphrase(e.target.value);
                              setE2eeCopied(false);
                            }}
                            placeholder="कम्तीमा ८ अक्षरको गोप्य Passphrase लेख्नुहोस्"
                            className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#121D2B] px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                          />
                          {e2eePassphrase.trim().length >= 8 && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(e2eePassphrase.trim());
                                setE2eeCopied(true);
                                setTimeout(() => setE2eeCopied(false), 2000);
                              }}
                              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl bg-white/10 px-2.5 py-2 text-[11px] font-semibold text-slate-200 hover:bg-white/15"
                            >
                              {e2eeCopied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={e2eeBusy || e2eePassphrase.trim().length < 8}
                            onClick={async () => {
                              setE2eeBusy(true);
                              setError('');
                              setInfoMsg('');
                              try {
                                const res = await createE2eeBackupWithSavedMigration(profile.uid, e2eePassphrase);
                                setE2eeFingerprint(res.fingerprint);
                                setE2eePassphrase('');
                                await refreshE2eeState(profile.uid);
                                setInfoMsg('✓ Encrypted E2EE Backup सुरक्षित भयो! यो पासफ्रेज सुरक्षित राख्नुहोस्।');
                              } catch (e) {
                                setError(e instanceof Error ? e.message : 'ब्याकअप सेभ गर्न सकिएन।');
                              } finally {
                                setE2eeBusy(false);
                              }
                            }}
                            className="cursor-pointer rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                          >
                            {e2eeBusy ? 'सुरक्षित हुँदैछ…' : 'Encrypted Backup सुरक्षित गर्नुहोस्'}
                          </button>
                          {e2eeBackup?.hasBackup && (
                            <button
                              type="button"
                              onClick={() => {
                                setE2eeShowRestoreOld(true);
                                setE2eePassphrase('');
                              }}
                              className="cursor-pointer text-[11px] font-medium text-cyan-300 hover:underline"
                            >
                              अर्को उपकरणको Backup Restore गर्ने?
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="px-4 py-3 text-xs leading-relaxed text-slate-400">
                  ब्लक गरिएका प्रयोगकर्ताहरूले तपाईंलाई सन्देश पठाउन वा कल गर्न सक्दैनन्।
                </div>
                {blockedUsers.length === 0 ? (
                  <div className="px-4 py-8 text-center text-sm text-slate-400">
                    कुनै प्रयोगकर्ता ब्लक गरिएको छैन।
                  </div>
                ) : (
                  blockedUsers.map((item) => (
                    <div key={item.uid} className="flex min-h-[60px] items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-white">{item.displayName}</div>
                        <div className="font-mono text-xs text-slate-400">@{item.username}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleUnblock(item.uid)}
                        className="min-h-[40px] shrink-0 cursor-pointer rounded-xl bg-emerald-600/25 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-600/40"
                      >
                        Unblock
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {settingsPage === 'chats' && wallpapers.length > 0 && onSelectWallpaper && (
              <div className="space-y-4 px-4 py-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>सबै च्याटको Default Wallpaper</span>
                  {wallpaperQuota && (
                    <span
                      className={`tabular-nums font-medium ${
                        wallpaperQuota.remainingToday <= 0 ? 'text-rose-300' : 'text-emerald-300'
                      }`}
                    >
                      आज बाँकी: {wallpaperQuota.remainingToday}/{wallpaperQuota.dailyLimit}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {wallpapers.map((wp) => {
                    const isSelected = (selectedWallpaperId || 'default-emerald') === wp.id;
                    return (
                      <button
                        key={wp.id}
                        type="button"
                        disabled={savingWallpaperId !== null}
                        onClick={async () => {
                          setSavingWallpaperId(wp.id);
                          setError('');
                          try {
                            await onSelectWallpaper(wp.id);
                            setInfoMsg(`Wallpaper "${wp.name}" लागू गरियो।`);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Wallpaper लागू गर्न सकिएन।');
                          } finally {
                            setSavingWallpaperId(null);
                          }
                        }}
                        className={`relative flex h-24 cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border p-2.5 text-left transition ${
                          isSelected
                            ? 'border-emerald-400 ring-2 ring-emerald-400/40'
                            : 'border-white/10 hover:border-white/25'
                        }`}
                        style={{
                          background: sanitizeWallpaperImageUrl(wp.imageUrl)
                            ? `linear-gradient(180deg, rgba(10,16,24,0.35), rgba(10,16,24,0.82)), url(${sanitizeWallpaperImageUrl(wp.imageUrl)}) center/cover no-repeat`
                            : sanitizeWallpaperCss(wp.bgCss),
                        }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-white/40"
                            style={{ backgroundColor: wp.accentColor }}
                          />
                          {isSelected && (
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                        <span className="truncate text-xs font-semibold text-white drop-shadow">
                          {savingWallpaperId === wp.id ? 'लागू हुँदै…' : wp.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {settingsPage === 'ai' && (
              <div className="space-y-4 px-4 py-4">
                <div className="space-y-2.5 border-b border-white/[0.08] pb-4">
                  <div className="text-sm font-medium text-white">G AI साथी मोड</div>
                  <p className="text-xs text-slate-400">
                    Default मा बच्चा मोड सक्रिय रहन्छ। यहाँबाट वयस्क मोड वा बच्चा मोड छान्न सक्नुहुन्छ।
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(['child', 'adult'] as const).map((modeOption) => {
                      const key = `gchautari.gMode.${profile.uid}`;
                      const active = gMode === modeOption;
                      return (
                        <button
                          key={modeOption}
                          type="button"
                          onClick={() => {
                            setGMode(modeOption);
                            try {
                              localStorage.setItem(key, modeOption);
                            } catch {}
                            window.dispatchEvent(
                              new CustomEvent('gchautari:gmode-changed', { detail: { mode: modeOption } })
                            );
                            setInfoMsg(
                              modeOption === 'child'
                                ? 'G अब बच्चा मोडमा सेट गरियो।'
                                : 'G अब वयस्क मोडमा सेट गरियो।'
                            );
                          }}
                          className={`min-h-[44px] cursor-pointer rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                            active
                              ? 'border-violet-400 bg-violet-600/35 text-white'
                              : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {modeOption === 'child' ? 'बच्चा मोड (Default)' : 'वयस्क मोड'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <FamilyProfilePanel uid={profile.uid} />
              </div>
            )}

            {settingsPage === 'updates' && hasNativeUpdater && (
              <div className="space-y-4 px-4 py-6">
                <div className="space-y-1">
                  <div className="text-xs text-slate-400">हालको एप संस्करण</div>
                  <div className="text-base font-semibold text-white">
                    v{appVersionName} ({appVersionCode})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    window.dispatchEvent(new CustomEvent('khelghar:check-app-update'));
                  }}
                  className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-500"
                >
                  <Download className="h-4 w-4" />
                  <span>नयाँ अपडेट जाँच्नुहोस्</span>
                </button>
              </div>
            )}
          </div>
        )}
        </div>
      </div>
    </div>
  );
};
