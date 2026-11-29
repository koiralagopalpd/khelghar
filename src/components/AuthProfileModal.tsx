import React, { useEffect, useState } from 'react';
import {
  User as FirebaseUser,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { Award, Check, Copy, Edit3, LogOut, Mail, RefreshCw, ShieldCheck, Trophy, UserCheck, X } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { AVATAR_COLORS, createUserProfile, updateUserDisplayName } from '../lib/firestoreService';
import { UserProfile } from '../types/game';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  onProfileCreated: (profile: UserProfile) => void;
  onAuthRefreshed?: () => void;
}

export const AuthProfileModal: React.FC<Props> = ({
  isOpen,
  onClose,
  firebaseUser,
  profile,
  onProfileCreated,
  onAuthRefreshed,
}) => {
  const [authTab, setAuthTab] = useState<'google' | 'email'>('google');
  const [emailMode, setEmailMode] = useState<'signin' | 'signup'>('signin');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState(firebaseUser?.displayName || '');
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);
  const [editingProfile, setEditingProfile] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [unauthorizedHost, setUnauthorizedHost] = useState('');
  const [copiedHost, setCopiedHost] = useState(false);
  const [copiedUsername, setCopiedUsername] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setAvatarColor(profile.avatarColor);
    } else if (firebaseUser?.displayName && !displayName) {
      setDisplayName(firebaseUser.displayName);
    }
  }, [profile, firebaseUser, displayName]);

  if (!isOpen) return null;

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError('');
    setInfoMsg('');
    setUnauthorizedHost('');
    setCopiedHost(false);
    try {
      const res = await signInWithPopup(auth, googleProvider);
      if (!displayName && res.user.displayName) {
        setDisplayName(res.user.displayName);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('unauthorized-domain')) {
        const host = window.location.hostname;
        setUnauthorizedHost(host);
        setError(
          `यो डोमेन (${host}) Firebase मा Authorized छैन। तलबाट कपी गरी Firebase Console → Authentication → Settings → Authorized domains मा थप्नुहोस्।`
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
      if (emailMode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, emailInput.trim(), passwordInput);
        await sendEmailVerification(cred.user);
        setInfoMsg('तपाईंको Email मा verification link पठाइएको छ। Verify गरेपछि तलको बटन थिच्नुहोस्।');
      } else {
        await signInWithEmailAndPassword(auth, emailInput.trim(), passwordInput);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('operation-not-allowed')) {
        setError(
          'Firebase Console → Authentication → Sign-in method मा गएर Email/Password Enable गर्नुहोस्, वा अहिले Google बाट सिधै लगइन गर्नुहोस्।'
        );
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

  const handleCheckVerification = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError('');
    try {
      await firebaseUser.reload();
      await firebaseUser.getIdToken(true);
      onAuthRefreshed?.();
      if (!auth.currentUser?.emailVerified) {
        setError('Email अझै verify भएको छैन। कृपया inbox / spam folder हेर्नुहोस्।');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'जाँच गर्न सकिएन।');
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError('');
    try {
      await sendEmailVerification(firebaseUser);
      setInfoMsg('Verification link फेरि पठाइएको छ।');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'पठाउन सकिएन।');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setLoading(true);
    setError('');
    try {
      const created = await createUserProfile({
        uid: firebaseUser.uid,
        email: firebaseUser.email || `${firebaseUser.uid}@chautari.app`,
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
      setEditingProfile(false);
      setInfoMsg('तपाईंको Display Name अद्यावधिक भयो।');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'नाम परिवर्तन गर्न सकिएन।');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
    setEditingProfile(false);
    onClose();
  };

  const needsEmailVerification = Boolean(firebaseUser && !firebaseUser.emailVerified);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#1E1712] border border-amber-500/30 rounded-2xl p-6 space-y-5 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold text-amber-100">
            {!firebaseUser
              ? 'खाता लगइन गर्नुहोस्'
              : needsEmailVerification
              ? 'Email प्रमाणिकरण गर्नुहोस्'
              : !profile
              ? 'Display Name र प्रोफाइल बनाउनुहोस्'
              : 'खेलाडी प्रोफाइल र स्कोर'}
          </h2>
          {(!firebaseUser || profile) && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/10 text-[#A89682] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200 leading-relaxed space-y-2">
            <div>{error}</div>
            {unauthorizedHost && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(unauthorizedHost);
                  setCopiedHost(true);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/25 hover:bg-rose-500/35 border border-rose-300/40 text-rose-100 font-mono text-[11px] cursor-pointer"
              >
                {copiedHost ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedHost ? 'कपी भयो!' : `कपी गर्नुहोस्: ${unauthorizedHost}`}</span>
              </button>
            )}
          </div>
        )}

        {infoMsg && (
          <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-200 leading-relaxed">
            {infoMsg}
          </div>
        )}

        {!firebaseUser ? (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-black/30 border border-white/10 flex items-start gap-2.5 text-xs text-[#CBBBA6]">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                Email लगइनको लागि मात्र प्रयोग हुन्छ। अन्य खेलाडीहरूले तपाईंको{' '}
                <strong className="text-amber-200">Display Name</strong> मात्र देख्नेछन्।
              </span>
            </div>

            {/* Login Method Tabs */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/35 border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('google');
                  setError('');
                  setUnauthorizedHost('');
                }}
                className={`py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  authTab === 'google' ? 'bg-amber-600 text-white' : 'text-[#CBBBA6] hover:text-white'
                }`}
              >
                Google (Gmail)
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('email');
                  setError('');
                  setUnauthorizedHost('');
                }}
                className={`py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  authTab === 'email' ? 'bg-amber-600 text-white' : 'text-[#CBBBA6] hover:text-white'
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
                className="w-full py-3 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                {loading ? 'जोडिँदैछ...' : 'Google बाट साइन-इन गर्नुहोस्'}
              </button>
            ) : (
              <form onSubmit={handleEmailAuth} className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#CBBBA6]">
                    {emailMode === 'signin' ? 'पहिले नै खाता छ?' : 'नयाँ खाता बनाउँदै हुनुहुन्छ?'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode(emailMode === 'signin' ? 'signup' : 'signin');
                      setError('');
                    }}
                    className="text-amber-300 hover:underline cursor-pointer font-medium"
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
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/35 border border-white/15 text-sm text-[#F5EFE6] focus:outline-none focus:border-amber-400"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Password (कम्तिमा ६ अक्षर)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/35 border border-white/15 text-sm text-[#F5EFE6] focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-sm cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  <Mail className="w-4 h-4" />
                  <span>
                    {loading
                      ? 'प्रक्रिया हुँदैछ...'
                      : emailMode === 'signin'
                      ? 'Email बाट साइन-इन गर्नुहोस्'
                      : 'खाता खोल्नुहोस्'}
                  </span>
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 text-xs text-[#A89682] hover:text-[#E6D9C7] cursor-pointer"
            >
              अहिले AI विरुद्ध खेल्नुहोस्
            </button>
          </div>
        ) : needsEmailVerification ? (
          <div className="space-y-4">
            <p className="text-sm text-[#CBBBA6] leading-relaxed">
              तपाईंको लगइन Email (<span className="text-amber-200">{firebaseUser.email}</span>) मा verification link पठाइएको छ। लिंक क्लिक गरेपछि तलको बटन थिचेर Display Name राख्नुहोस्।
            </p>
            <button
              type="button"
              onClick={handleCheckVerification}
              disabled={loading}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>मैले Email Verify गरें · अगाडि बढ्नुहोस्</span>
            </button>
            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={handleResendVerification}
                className="text-amber-300 hover:underline cursor-pointer"
              >
                लिंक फेरि पठाउनुहोस्
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="text-rose-300 hover:underline cursor-pointer"
              >
                अर्को खाताबाट लगइन
              </button>
            </div>
          </div>
        ) : !profile ? (
          <form onSubmit={handleCreateProfile} className="space-y-4">
            <div className="p-3 rounded-xl bg-black/30 border border-white/10 text-xs text-[#CBBBA6]">
              तपाईंको Email गोप्य रहनेछ। अरू खेलाडीले तपाईंको <strong className="text-amber-200">Display Name</strong> मात्र देख्नेछन्।
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#CBBBA6]">
                प्रदर्शन नाम (Display Name — अरूले देख्ने नाम)
              </label>
              <input
                type="text"
                required
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="जस्तै: गोपाल / हिमालय टाइगर"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/35 border border-white/15 text-sm text-[#F5EFE6] focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#CBBBA6]">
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
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/35 border border-white/15 text-sm text-[#F5EFE6] focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#CBBBA6]">प्रोफाइल रङ छान्नुहोस्</label>
              <div className="flex items-center gap-2.5">
                {AVATAR_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setAvatarColor(col)}
                    className={`w-9 h-9 rounded-full border-2 cursor-pointer transition-transform ${
                      avatarColor === col ? 'border-white scale-110' : 'border-transparent opacity-75'
                    }`}
                    style={{ backgroundColor: col }}
                  />
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-sm cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
            >
              <UserCheck className="w-4 h-4" />
              <span>{loading ? 'बन्दैछ...' : 'प्रोफाइल सेभ गर्नुहोस्'}</span>
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-black/30 border border-white/10">
              <div
                className="w-12 h-12 rounded-full flex items-center justify-center text-white font-bold text-lg shrink-0"
                style={{ backgroundColor: profile.avatarColor }}
              >
                {profile.displayName.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[#F5EFE6] truncate">{profile.displayName}</span>
                  <button
                    type="button"
                    onClick={() => setEditingProfile(!editingProfile)}
                    className="p-1 rounded hover:bg-white/10 text-amber-300 cursor-pointer"
                    title="Display Name परिवर्तन गर्नुहोस्"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono text-amber-300">@{profile.username}</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(profile.username);
                      setCopiedUsername(true);
                      setTimeout(() => setCopiedUsername(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] text-[#CBBBA6] cursor-pointer"
                    title="साथीलाई पठाउन username कपी गर्नुहोस्"
                  >
                    {copiedUsername ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedUsername ? 'कपी भयो' : 'कपी'}</span>
                  </button>
                </div>
                <div className="text-[11px] text-[#8C7A68] truncate">
                  लगइन Email (गोप्य): {firebaseUser.email}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[11px] text-[#A89682]">कुल स्कोर</div>
                <div className="font-mono-tabular text-xl font-bold text-amber-300">
                  {profile.totalScore}
                </div>
              </div>
            </div>

            {editingProfile && (
              <form onSubmit={handleUpdateDisplayName} className="p-3.5 rounded-xl bg-black/35 border border-amber-500/30 space-y-3">
                <div className="space-y-1">
                  <label className="text-xs text-[#CBBBA6]">नयाँ Display Name</label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-black/40 border border-white/15 text-sm text-[#F5EFE6] focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {AVATAR_COLORS.map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setAvatarColor(col)}
                        className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                          avatarColor === col ? 'border-white scale-110' : 'border-transparent opacity-70'
                        }`}
                        style={{ backgroundColor: col }}
                      />
                    ))}
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>सेभ</span>
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-xl bg-black/25 border border-white/10">
                <div className="text-[11px] text-[#A89682]">खेलिएको</div>
                <div className="font-mono-tabular text-lg font-semibold text-[#F5EFE6]">
                  {profile.gamesPlayed}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-black/25 border border-white/10">
                <div className="text-[11px] text-[#A89682]">जीत</div>
                <div className="font-mono-tabular text-lg font-semibold text-emerald-400">
                  {profile.wins}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-black/25 border border-white/10">
                <div className="text-[11px] text-[#A89682]">हार</div>
                <div className="font-mono-tabular text-lg font-semibold text-rose-400">
                  {profile.losses}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-black/25 border border-white/10 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-amber-200 mb-1">
                <Award className="w-4 h-4" />
                <span>खेल अनुसार जीत विवरण</span>
              </div>
              <div className="flex justify-between text-[#CBBBA6]">
                <span>पासा लुडो</span>
                <span className="font-mono-tabular text-[#F5EFE6]">{profile.ludoWins} जीत</span>
              </div>
              <div className="flex justify-between text-[#CBBBA6]">
                <span>कौडी चाँगा-पो</span>
                <span className="font-mono-tabular text-[#F5EFE6]">{profile.kaudiWins} जीत</span>
              </div>
              <div className="flex justify-between text-[#CBBBA6]">
                <span>बाघचाल</span>
                <span className="font-mono-tabular text-[#F5EFE6]">{profile.baghChalWins} जीत</span>
              </div>
              <div className="flex justify-between text-[#CBBBA6]">
                <span>क्याराम बोर्ड</span>
                <span className="font-mono-tabular text-[#F5EFE6]">{profile.carromWins} जीत</span>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-white/10">
              <span className="text-xs text-[#A89682] flex items-center gap-1">
                <Trophy className="w-3.5 h-3.5 text-amber-400" /> जीत = +२५ अंक
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-xs text-rose-300 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>लगआउट</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
