import { apiUrl, getCloudflareAccessToken } from './cloudflareAuth';

export interface EcPublicJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
}

export interface E2eeEnvelopeMeta {
  v: 1;
  alg: 'ECDH-P256-HKDF-AES256GCM';
  iv: string;
  payloadKind: 'text' | 'file' | 'voice';
  origContentType: string;
  senderFp: string;
  recipientFp?: string;
  senderPublicJwk: EcPublicJwk;
}

export interface GroupKeyEnvelope {
  keyVersion: number;
  senderUid: string;
  senderPublicJwk: EcPublicJwk;
  wrappedKey: string;
  iv: string;
}

export interface E2eeBackupStatus {
  hasBackup: boolean;
  fingerprint?: string;
  publicJwk?: EcPublicJwk | null;
  encryptedBackup?: string;
  backupSalt?: string;
  backupKdfIters?: number;
  backupUpdatedAt?: number | null;
}

export interface StoredIdentity {
  uid: string;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicJwk: EcPublicJwk;
  fingerprint: string;
  updatedAt: number;
}

interface PeerKeyRecord {
  uid: string;
  publicJwk: EcPublicJwk;
  fingerprint: string;
  updatedAt: number;
  fetchedAt: number;
}

export const E2EE_DB_NAME = 'gchautari-e2ee';
const DB_NAME = E2EE_DB_NAME;
const STORE_NAME = 'keypairs';
const PEER_TTL_MS = 5 * 60_000;
const DEFAULT_BACKUP_KDF_ITERS = 210_000;

let keyDbPromise: Promise<IDBDatabase> | null = null;
const identityCache = new Map<string, StoredIdentity>();
const publishedInSession = new Set<string>();
const peerKeyCache = new Map<string, PeerKeyRecord | null>();
const pendingRecoveryMap = new Map<string, E2eeBackupStatus>();
const checkedServerBackupMap = new Map<string, E2eeBackupStatus>();
const groupEpochKeyCache = new Map<string, CryptoKey>();

export async function closeE2eeKeyDb(): Promise<void> {
  const pending = keyDbPromise;
  keyDbPromise = null;
  if (!pending) return;
  try {
    const db = await pending;
    db.close();
  } catch {
    // Ignore close errors during cleanup
  }
}

export function clearE2eeSessionCaches(): void {
  identityCache.clear();
  publishedInSession.clear();
  peerKeyCache.clear();
  pendingRecoveryMap.clear();
  checkedServerBackupMap.clear();
  groupEpochKeyCache.clear();
  void closeE2eeKeyDb();
}

if (typeof window !== 'undefined') {
  window.addEventListener('gchautari:auth-signout', () => {
    clearE2eeSessionCaches();
  });
}

export function isWebCryptoSupported(): boolean {
  return typeof crypto !== 'undefined' && Boolean(crypto.subtle) && typeof indexedDB !== 'undefined';
}

function b64urlEncode(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64urlDecode(value: string): Uint8Array {
  const s = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = s + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function validatePublicJwk(raw: unknown): EcPublicJwk | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.d !== undefined || obj.k !== undefined) return null;
  if (obj.kty !== 'EC' || obj.crv !== 'P-256') return null;
  const x = String(obj.x || '').trim();
  const y = String(obj.y || '').trim();
  if (!/^[A-Za-z0-9_-]{40,46}$/.test(x) || !/^[A-Za-z0-9_-]{40,46}$/.test(y)) return null;
  return { kty: 'EC', crv: 'P-256', x, y };
}

export async function computeJwkFingerprint(jwk: EcPublicJwk): Promise<string> {
  const canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const bytes = new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24).toUpperCase();
}

export function formatSafetyCode(fingerprint: string): string {
  const clean = fingerprint.replace(/[^A-F0-9]/gi, '').toUpperCase().slice(0, 24);
  return clean.match(/.{1,4}/g)?.join(' ') || clean;
}

function openKeyDb(): Promise<IDBDatabase> {
  if (keyDbPromise) return keyDbPromise;
  keyDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'uid' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {}
        keyDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      keyDbPromise = null;
      reject(req.error || new Error('E2EE key store failed to open'));
    };
  });
  return keyDbPromise;
}

async function readStoredIdentity(uid: string): Promise<StoredIdentity | null> {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(uid);
    req.onsuccess = () => resolve((req.result as StoredIdentity | undefined) || null);
    req.onerror = () => reject(req.error);
  });
}

async function writeStoredIdentity(identity: StoredIdentity): Promise<void> {
  const db = await openKeyDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(identity);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function publishPublicKey(publicJwk: EcPublicJwk, options?: { replace?: boolean }): Promise<void> {
  const token = getCloudflareAccessToken();
  const res = await fetch(apiUrl('/api/e2ee/keys'), {
    method: 'PUT',
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify({ publicJwk, ...(options?.replace ? { replace: true } : {}) }),
  });
  if (!res.ok) throw new Error('Failed to publish E2EE public key');
}

export async function getE2eeBackupStatus(_forceRefresh = false): Promise<E2eeBackupStatus> {
  const token = getCloudflareAccessToken();
  const res = await fetch(apiUrl('/api/e2ee/backup'), {
    credentials: 'include',
    cache: 'no-store',
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  });
  if (!res.ok) throw new Error('E2EE backup status could not be loaded');
  const data = (await res.json().catch(() => ({}))) as E2eeBackupStatus;
  return {
    hasBackup: Boolean(data?.hasBackup),
    fingerprint: data?.fingerprint ? String(data.fingerprint) : undefined,
    publicJwk: validatePublicJwk(data?.publicJwk),
    encryptedBackup: data?.encryptedBackup ? String(data.encryptedBackup) : undefined,
    backupSalt: data?.backupSalt ? String(data.backupSalt) : undefined,
    backupKdfIters: Number(data?.backupKdfIters) || DEFAULT_BACKUP_KDF_ITERS,
    backupUpdatedAt: data?.backupUpdatedAt ? Number(data.backupUpdatedAt) : null,
  };
}

export function getPendingE2eeRecovery(uid: string): E2eeBackupStatus | null {
  return pendingRecoveryMap.get(uid) || null;
}

export async function getLocalE2eeIdentitySnapshot(uid: string): Promise<StoredIdentity | null> {
  if (!uid || !isWebCryptoSupported()) return null;
  const cached = identityCache.get(uid);
  if (cached && cached.privateKey && validatePublicJwk(cached.publicJwk)) return cached;
  const stored = await readStoredIdentity(uid).catch(() => null);
  if (stored && stored.privateKey && validatePublicJwk(stored.publicJwk)) {
    identityCache.set(uid, stored);
    return stored;
  }
  return null;
}

export async function ensureMyE2eeIdentity(uid: string): Promise<StoredIdentity | null> {
  if (!uid || !isWebCryptoSupported()) return null;
  let identity = identityCache.get(uid) || null;
  if (!identity) {
    try {
      identity = await readStoredIdentity(uid);
    } catch {
      // Never generate/overwrite identity when IndexedDB read fails transiently.
      return null;
    }
  }
  if (!identity || !identity.privateKey || !validatePublicJwk(identity.publicJwk)) {
    let serverBackup = checkedServerBackupMap.get(uid) || null;
    if (!serverBackup) {
      try {
        serverBackup = await getE2eeBackupStatus(true);
        checkedServerBackupMap.set(uid, serverBackup);
      } catch {
        // Never generate/overwrite identity when server backup status cannot be verified.
        return null;
      }
    }
    if (serverBackup.hasBackup || serverBackup.publicJwk) {
      pendingRecoveryMap.set(uid, serverBackup);
      try {
        window.dispatchEvent(
          new CustomEvent('gchautari:e2ee-recovery-needed', {
            detail: { uid, fingerprint: serverBackup.fingerprint || '', hasBackup: serverBackup.hasBackup },
          })
        );
      } catch {}
      return null;
    }

    const pair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits']
    );
    const exported = await crypto.subtle.exportKey('jwk', pair.publicKey);
    const publicJwk = validatePublicJwk(exported);
    if (!publicJwk) return null;
    const fingerprint = await computeJwkFingerprint(publicJwk);
    identity = {
      uid,
      privateKey: pair.privateKey,
      publicKey: pair.publicKey,
      publicJwk,
      fingerprint,
      updatedAt: Date.now(),
    };
    try {
      await writeStoredIdentity(identity);
    } catch {
      // Never publish an ephemeral key that failed to persist on this device.
      return null;
    }
    publishedInSession.delete(uid);
    pendingRecoveryMap.delete(uid);
  }
  identityCache.set(uid, identity);
  if (!publishedInSession.has(uid)) {
    try {
      await publishPublicKey(identity.publicJwk);
      publishedInSession.add(uid);
    } catch {
      // Retry lazily on next call/chat open
    }
  }
  return identity;
}

export async function resetAndGenerateE2eeIdentity(uid: string): Promise<StoredIdentity | null> {
  if (!uid || !isWebCryptoSupported()) return null;
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const exported = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const publicJwk = validatePublicJwk(exported);
  if (!publicJwk) return null;
  const fingerprint = await computeJwkFingerprint(publicJwk);
  const identity: StoredIdentity = {
    uid,
    privateKey: pair.privateKey,
    publicKey: pair.publicKey,
    publicJwk,
    fingerprint,
    updatedAt: Date.now(),
  };
  await writeStoredIdentity(identity);
  identityCache.set(uid, identity);
  pendingRecoveryMap.delete(uid);
  checkedServerBackupMap.set(uid, { hasBackup: false });
  groupEpochKeyCache.clear();
  await publishPublicKey(identity.publicJwk, { replace: true });
  publishedInSession.add(uid);
  try {
    window.dispatchEvent(new CustomEvent('gchautari:e2ee-identity-ready', { detail: { uid, fingerprint } }));
  } catch {}
  return identity;
}

async function deriveBackupWrapKey(passphrase: string, salt: Uint8Array, iterations: number, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const pbkdf2Key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: salt as BufferSource,
      iterations,
    },
    pbkdf2Key,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  );
}

export async function createAndUploadE2eeBackup(
  uid: string,
  passphrase: string
): Promise<{ fingerprint: string; publicJwk: EcPublicJwk }> {
  if (!uid || !isWebCryptoSupported()) {
    throw new Error('यो उपकरणमा WebCrypto उपलब्ध छैन।');
  }
  const cleanPass = passphrase.trim();
  if (cleanPass.length < 8) {
    throw new Error('Recovery Passphrase कम्तीमा ८ अक्षरको हुनुपर्छ।');
  }

  // Never rotate an existing identity while creating a backup. Existing chat and
  // group ciphertext is tied to this exact public/private key pair.
  const existingIdentity = await getLocalE2eeIdentitySnapshot(uid);
  let exportedPriv: JsonWebKey;
  let exportedPub: EcPublicJwk;
  let fingerprint: string;
  let newIdentity = false;

  if (existingIdentity) {
    if (!existingIdentity.privateKey.extractable) {
      throw new Error('यो खाताको हालको E2EE साँचो यस उपकरणमा सुरक्षित (non-exportable) छ। पुराना सन्देश जोगाउन यसलाई बदलिएको छैन; नयाँ Recovery Backup बनाउन हालको साँचो export गर्न सकिने सुरक्षित प्रक्रिया आवश्यक छ।');
    }
    exportedPriv = await crypto.subtle.exportKey('jwk', existingIdentity.privateKey);
    exportedPub = existingIdentity.publicJwk;
    fingerprint = existingIdentity.fingerprint;
  } else {
    // If a server backup already exists, restore it instead of replacing its key.
    const currentBackup = await getE2eeBackupStatus(true);
    if (currentBackup.hasBackup) {
      throw new Error('यो खातामा पहिलेको E2EE Backup छ। नयाँ साँचो नबनाई पहिले पुरानो Recovery Backup Restore गर्नुहोस्।');
    }
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits']
    );
    exportedPriv = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const publicJwk = validatePublicJwk(await crypto.subtle.exportKey('jwk', pair.publicKey));
    if (!publicJwk || !exportedPriv?.d) {
      throw new Error('E2EE साँचो तयार पार्न सकिएन।');
    }
    exportedPub = publicJwk;
    fingerprint = await computeJwkFingerprint(exportedPub);
    newIdentity = true;
  }

  if (!exportedPriv.d) throw new Error('E2EE निजी साँचो Backup गर्न सकिएन।');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapKey = await deriveBackupWrapKey(cleanPass, salt, DEFAULT_BACKUP_KDF_ITERS, 'encrypt');
  const payload = JSON.stringify({ v: 1, uid, privJwk: exportedPriv });
  const aad = new TextEncoder().encode(`gchautari-e2ee-backup-v1:${uid}`);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
    wrapKey,
    new TextEncoder().encode(payload)
  );
  const encryptedBackup = JSON.stringify({
    v: 1,
    iv: b64urlEncode(iv),
    ct: b64urlEncode(new Uint8Array(cipherBuf)),
  });

  const token = getCloudflareAccessToken();
  const res = await fetch(apiUrl('/api/e2ee/backup'), {
    method: 'PUT',
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify({
      publicJwk: exportedPub,
      encryptedBackup,
      backupSalt: b64urlEncode(salt),
      backupKdfIters: DEFAULT_BACKUP_KDF_ITERS,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(String(data?.error || 'ब्याकअप सुरक्षित गर्न सकिएन।'));
  }

  if (newIdentity) {
    const importedPriv = await crypto.subtle.importKey(
      'jwk',
      exportedPriv,
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits']
    );
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      exportedPub,
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      []
    );
    const identity: StoredIdentity = {
      uid,
      privateKey: importedPriv,
      publicKey,
      publicJwk: exportedPub,
      fingerprint,
      updatedAt: Date.now(),
    };
    await writeStoredIdentity(identity);
    identityCache.set(uid, identity);
    pendingRecoveryMap.delete(uid);
    publishedInSession.add(uid);
  }

  checkedServerBackupMap.set(uid, {
    hasBackup: true,
    fingerprint,
    publicJwk: exportedPub,
    backupUpdatedAt: Date.now(),
  });
  try {
    window.dispatchEvent(new CustomEvent('gchautari:e2ee-identity-ready', { detail: { uid, fingerprint } }));
  } catch {}
  return { fingerprint, publicJwk: exportedPub };
}

export async function restoreE2eeBackup(
  uid: string,
  passphrase: string
): Promise<{ fingerprint: string; publicJwk: EcPublicJwk }> {
  if (!uid || !isWebCryptoSupported()) {
    throw new Error('यो उपकरणमा WebCrypto उपलब्ध छैन।');
  }
  const cleanPass = passphrase.trim();
  if (cleanPass.length < 8) {
    throw new Error('Recovery Passphrase कम्तीमा ८ अक्षरको हुनुपर्छ।');
  }

  const backup = await getE2eeBackupStatus(true);
  if (!backup.hasBackup || !backup.encryptedBackup || !backup.backupSalt) {
    throw new Error('यो खातामा सुरक्षित गरिएको E2EE Backup भेटिएन।');
  }

  let envelope: { v?: number; iv?: string; ct?: string } = {};
  try {
    envelope = JSON.parse(backup.encryptedBackup);
  } catch {
    throw new Error('Backup ढाँचा अमान्य छ।');
  }
  if (envelope.v !== 1 || !envelope.iv || !envelope.ct) {
    throw new Error('Backup ढाँचा अमान्य छ।');
  }

  const salt = b64urlDecode(backup.backupSalt);
  const iv = b64urlDecode(envelope.iv);
  const ct = b64urlDecode(envelope.ct);
  const iters = Math.min(1_000_000, Math.max(100_000, Number(backup.backupKdfIters) || DEFAULT_BACKUP_KDF_ITERS));
  const wrapKey = await deriveBackupWrapKey(cleanPass, salt, iters, 'decrypt');
  const aad = new TextEncoder().encode(`gchautari-e2ee-backup-v1:${uid}`);

  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
      wrapKey,
      ct as BufferSource
    );
  } catch {
    throw new Error('Recovery Passphrase मिलेन। कृपया सही कोड लेख्नुहोस्।');
  }

  const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as {
    v?: number;
    uid?: string;
    privJwk?: JsonWebKey;
  };
  if (parsed?.v !== 1 || !parsed.privJwk || (parsed.uid && parsed.uid !== uid)) {
    throw new Error('Backup डेटा यो खातासँग मेल खाएन।');
  }

  const publicJwk = validatePublicJwk({
    kty: parsed.privJwk.kty,
    crv: parsed.privJwk.crv,
    x: parsed.privJwk.x,
    y: parsed.privJwk.y,
  });
  if (!publicJwk || !parsed.privJwk.d) {
    throw new Error('Backup साँचो अमान्य छ।');
  }

  const restoredPriv = await crypto.subtle.importKey(
    'jwk',
    parsed.privJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const publicKey = await crypto.subtle.importKey(
    'jwk',
    publicJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    []
  );
  const fingerprint = await computeJwkFingerprint(publicJwk);
  const identity: StoredIdentity = {
    uid,
    privateKey: restoredPriv,
    publicKey,
    publicJwk,
    fingerprint,
    updatedAt: Date.now(),
  };
  await writeStoredIdentity(identity);
  identityCache.set(uid, identity);
  pendingRecoveryMap.delete(uid);
  checkedServerBackupMap.set(uid, backup);
  groupEpochKeyCache.clear();
  try {
    await publishPublicKey(publicJwk);
    publishedInSession.add(uid);
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent('gchautari:e2ee-identity-ready', { detail: { uid, fingerprint } }));
  } catch {}
  return { fingerprint, publicJwk };
}

export function invalidatePeerE2eeKey(peerUid: string): void {
  peerKeyCache.delete(peerUid);
}

export async function getPeerE2eeKey(peerUid: string, forceRefresh = false): Promise<PeerKeyRecord | null> {
  if (!peerUid || !isWebCryptoSupported()) return null;
  const cached = peerKeyCache.get(peerUid);
  if (!forceRefresh && cached !== undefined) {
    if (cached === null) return null;
    if (Date.now() - cached.fetchedAt < PEER_TTL_MS) return cached;
  }
  const token = getCloudflareAccessToken();
  const res = await fetch(apiUrl('/api/e2ee/keys/' + encodeURIComponent(peerUid)), {
    credentials: 'include',
    cache: 'no-store',
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  });
  if (!res.ok) return cached || null;
  const data = (await res.json().catch(() => ({}))) as {
    key?: { uid: string; publicJwk: unknown; fingerprint: string; updatedAt: number } | null;
  };
  const jwk = validatePublicJwk(data.key?.publicJwk);
  if (!data.key || !jwk) {
    peerKeyCache.set(peerUid, null);
    return null;
  }
  const record: PeerKeyRecord = {
    uid: peerUid,
    publicJwk: jwk,
    fingerprint: String(data.key.fingerprint || (await computeJwkFingerprint(jwk))),
    updatedAt: Number(data.key.updatedAt || Date.now()),
    fetchedAt: Date.now(),
  };
  peerKeyCache.set(peerUid, record);
  return record;
}

async function deriveSharedAesKey(
  myPrivateKey: CryptoKey,
  peerPublicJwk: EcPublicJwk,
  saltContext: string,
  infoLabel = 'gchautari-e2ee-v1'
): Promise<CryptoKey> {
  const peerPubKey = await crypto.subtle.importKey(
    'jwk',
    peerPublicJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerPubKey },
    myPrivateKey,
    256
  );
  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  const enc = new TextEncoder();
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: enc.encode(saltContext),
      info: enc.encode(infoLabel),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptPrivatePayload(input: {
  myUid: string;
  chatId: string;
  peerUid: string;
  plainBytes: Uint8Array;
  payloadKind: 'text' | 'file' | 'voice';
  origContentType: string;
}): Promise<{ cipherBlob: Blob; encodedMetaHeader: string } | null> {
  if (!isWebCryptoSupported()) return null;
  const [myIdentity, initialPeerKey] = await Promise.all([
    ensureMyE2eeIdentity(input.myUid),
    getPeerE2eeKey(input.peerUid),
  ]);
  const peerKey = initialPeerKey || (await getPeerE2eeKey(input.peerUid, true));
  if (!myIdentity || !peerKey) return null;

  const aesKey = await deriveSharedAesKey(myIdentity.privateKey, peerKey.publicJwk, input.chatId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = new TextEncoder().encode(`${input.chatId}|${input.myUid}|${input.peerUid}`);
  const plainBuf = input.plainBytes.buffer.slice(
    input.plainBytes.byteOffset,
    input.plainBytes.byteOffset + input.plainBytes.byteLength
  ) as ArrayBuffer;
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
    aesKey,
    plainBuf
  );

  const meta: E2eeEnvelopeMeta = {
    v: 1,
    alg: 'ECDH-P256-HKDF-AES256GCM',
    iv: b64urlEncode(iv),
    payloadKind: input.payloadKind,
    origContentType: (input.origContentType || 'application/octet-stream').slice(0, 140),
    senderFp: myIdentity.fingerprint,
    recipientFp: peerKey.fingerprint,
    senderPublicJwk: myIdentity.publicJwk,
  };
  return {
    cipherBlob: new Blob([cipherBuf], { type: 'application/octet-stream' }),
    encodedMetaHeader: encodeURIComponent(JSON.stringify(meta)),
  };
}

export async function decryptPrivatePayload(input: {
  myUid: string;
  chatId: string;
  senderUid: string;
  recipientUid: string;
  cipherBytes: ArrayBuffer;
  meta: E2eeEnvelopeMeta;
}): Promise<Uint8Array> {
  if (!isWebCryptoSupported()) throw new Error('WebCrypto unavailable');
  const myIdentity = await ensureMyE2eeIdentity(input.myUid);
  if (!myIdentity) throw new Error('E2EE identity missing');
  const senderJwk = validatePublicJwk(input.meta?.senderPublicJwk);
  if (!senderJwk || input.meta?.v !== 1 || input.meta?.alg !== 'ECDH-P256-HKDF-AES256GCM') {
    throw new Error('Invalid E2EE metadata');
  }
  if (input.meta.senderFp) {
    const actualSenderFp = await computeJwkFingerprint(senderJwk);
    if (actualSenderFp !== String(input.meta.senderFp).trim().toUpperCase()) {
      throw new Error('E2EE sender fingerprint mismatch');
    }
  }
  if (
    input.recipientUid === input.myUid &&
    input.meta.recipientFp &&
    String(input.meta.recipientFp).trim().toUpperCase() !== myIdentity.fingerprint
  ) {
    throw new Error('यो सन्देश अघिल्लो E2EE साँचोका लागि इन्क्रिप्ट गरिएको हो।');
  }
  const aesKey = await deriveSharedAesKey(myIdentity.privateKey, senderJwk, input.chatId);
  const iv = b64urlDecode(String(input.meta.iv || ''));
  if (iv.byteLength !== 12) throw new Error('Invalid E2EE IV');
  const aad = new TextEncoder().encode(`${input.chatId}|${input.senderUid}|${input.recipientUid}`);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
    aesKey,
    input.cipherBytes
  );
  return new Uint8Array(plainBuf);
}

export async function getPairE2eeStatus(
  myUid: string,
  peerUid: string,
  forceRefresh = false
): Promise<{ enabled: boolean; myFingerprint?: string; peerFingerprint?: string; recoveryNeeded?: boolean }> {
  if (!myUid || !peerUid || !isWebCryptoSupported()) return { enabled: false };
  try {
    const [mine, initialPeer] = await Promise.all([
      ensureMyE2eeIdentity(myUid),
      getPeerE2eeKey(peerUid, forceRefresh),
    ]);
    const peer = initialPeer || (!forceRefresh ? await getPeerE2eeKey(peerUid, true) : null);
    if (!mine) {
      return { enabled: false, recoveryNeeded: Boolean(pendingRecoveryMap.get(myUid)?.hasBackup) };
    }
    if (!peer) {
      return { enabled: false, myFingerprint: mine.fingerprint };
    }
    return {
      enabled: true,
      myFingerprint: mine.fingerprint,
      peerFingerprint: peer.fingerprint,
    };
  } catch {
    return { enabled: false };
  }
}

// ---- Saved Messages Self-Encryption ("e2ee_self_v1:") ----

const SAVED_E2EE_PREFIX = 'e2ee_self_v1:';

export async function encryptSavedNote(uid: string, plaintext: string): Promise<string> {
  if (!uid) throw new Error('Saved Messages सुरक्षित गर्न लगइन आवश्यक छ।');
  if (!isWebCryptoSupported()) throw new Error('यो उपकरणमा सुरक्षित इन्क्रिप्सन उपलब्ध छैन। Saved Messages सुरक्षित गर्न सकिँदैन।');
  if (!plaintext) return '';
  const myIdentity = await ensureMyE2eeIdentity(uid);
  if (!myIdentity) throw new Error('E2EE साँचो उपलब्ध छैन। Recovery पूरा नगरी Saved Message पठाउन मिल्दैन।');
  const aesKey = await deriveSharedAesKey(
    myIdentity.privateKey,
    myIdentity.publicJwk,
    `saved:${uid}`,
    'gchautari-saved-v1'
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = new TextEncoder().encode(`saved:${uid}:${myIdentity.fingerprint}`);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
    aesKey,
    new TextEncoder().encode(plaintext)
  );
  return (
    SAVED_E2EE_PREFIX +
    JSON.stringify({
      v: 1,
      fp: myIdentity.fingerprint,
      iv: b64urlEncode(iv),
      ct: b64urlEncode(new Uint8Array(cipherBuf)),
    })
  );
}

export async function decryptSavedNote(
  uid: string,
  storedContent: string,
  overrideIdentity?: StoredIdentity | null
): Promise<string> {
  if (!storedContent || !storedContent.startsWith(SAVED_E2EE_PREFIX)) return storedContent;
  if (!uid || !isWebCryptoSupported()) {
    return '🔒 यो सेभ सन्देश सुरक्षित छ।';
  }
  const myIdentity = overrideIdentity || (await ensureMyE2eeIdentity(uid));
  if (!myIdentity) {
    return pendingRecoveryMap.get(uid)?.hasBackup
      ? '🔒 पुराना सेभ सन्देश खोल्न Settings > गोपनीयता मा गएर Recovery साँचो Restore गर्नुहोस्।'
      : '🔒 यो सेभ सन्देश अर्को साँचोबाट सुरक्षित छ।';
  }
  try {
    const parsed = JSON.parse(storedContent.slice(SAVED_E2EE_PREFIX.length)) as {
      v?: number;
      fp?: string;
      iv?: string;
      ct?: string;
    };
    if (parsed?.v !== 1 || !parsed.iv || !parsed.ct) return storedContent;
    const fp = String(parsed.fp || myIdentity.fingerprint);
    const aesKey = await deriveSharedAesKey(
      myIdentity.privateKey,
      myIdentity.publicJwk,
      `saved:${uid}`,
      'gchautari-saved-v1'
    );
    const iv = b64urlDecode(parsed.iv);
    if (iv.byteLength !== 12) return '🔒 अमान्य गोप्य सन्देश (IV)।';
    const ct = b64urlDecode(parsed.ct);
    const aad = new TextEncoder().encode(`saved:${uid}:${fp}`);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
      aesKey,
      ct as BufferSource
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return '🔒 यो सेभ सन्देश अर्को यन्त्रको साँचोबाट सुरक्षित भएकाले खोल्न सकिएन।';
  }
}

// ---- Scheduled Messages Pre-Encryption ----

export async function encryptScheduledPayload(input: {
  myUid: string;
  peerUid: string;
  chatId: string;
  text: string;
}): Promise<{ e2eeMeta: string; e2eeCiphertext: string } | null> {
  if (!isWebCryptoSupported()) return null;
  const [myIdentity, peerKey] = await Promise.all([
    ensureMyE2eeIdentity(input.myUid),
    getPeerE2eeKey(input.peerUid, true),
  ]);
  if (!myIdentity || !peerKey) return null;
  const encrypted = await encryptPrivatePayload({
    myUid: input.myUid,
    chatId: input.chatId,
    peerUid: input.peerUid,
    plainBytes: new TextEncoder().encode(input.text),
    payloadKind: 'text',
    origContentType: 'text/plain; charset=utf-8',
  });
  if (!encrypted) return null;
  const cipherBytes = new Uint8Array(await encrypted.cipherBlob.arrayBuffer());
  const e2eeCiphertext = b64urlEncode(cipherBytes);
  const e2eeMeta = decodeURIComponent(encrypted.encodedMetaHeader);
  if (e2eeMeta.length > 2048 || e2eeCiphertext.length > 4096) return null;
  return { e2eeMeta, e2eeCiphertext };
}

export async function decryptScheduledForSender(input: {
  myUid: string;
  recipientUid: string;
  chatId: string;
  e2eeMeta: string;
  e2eeCiphertext: string;
}): Promise<string> {
  if (!isWebCryptoSupported()) return '🔒 गोप्य निर्धारित सन्देश';
  try {
    const meta = JSON.parse(input.e2eeMeta) as E2eeEnvelopeMeta;
    const myIdentity = await ensureMyE2eeIdentity(input.myUid);
    const peerKey = await getPeerE2eeKey(input.recipientUid);
    if (!myIdentity || !peerKey || meta?.v !== 1 || !meta.iv) {
      return '🔒 गोप्य निर्धारित सन्देश';
    }
    const aesKey = await deriveSharedAesKey(myIdentity.privateKey, peerKey.publicJwk, input.chatId);
    const iv = b64urlDecode(meta.iv);
    if (iv.byteLength !== 12) return '🔒 गोप्य निर्धारित सन्देश';
    const cipherBytes = b64urlDecode(input.e2eeCiphertext);
    const aad = new TextEncoder().encode(`${input.chatId}|${input.myUid}|${input.recipientUid}`);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
      aesKey,
      cipherBytes as BufferSource
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return '🔒 गोप्य निर्धारित सन्देश';
  }
}

// ---- Location Sharing E2EE ("e2ee_loc_v1:") ----

export const LOCATION_E2EE_PREFIX = 'e2ee_loc_v1:';

export async function encryptLocationPayload(input: {
  myUid: string;
  peerUid: string;
  chatId: string;
  payloadJson: string;
}): Promise<{ e2eeMeta: string; e2eeCiphertext: string; encodedEnvelope: string } | null> {
  if (!isWebCryptoSupported()) return null;
  const [myIdentity, peerKey] = await Promise.all([
    ensureMyE2eeIdentity(input.myUid),
    getPeerE2eeKey(input.peerUid, true),
  ]);
  if (!myIdentity || !peerKey) return null;
  const encrypted = await encryptPrivatePayload({
    myUid: input.myUid,
    chatId: input.chatId,
    peerUid: input.peerUid,
    plainBytes: new TextEncoder().encode(input.payloadJson),
    payloadKind: 'text',
    origContentType: 'application/json; charset=utf-8',
  });
  if (!encrypted) return null;
  const cipherBytes = new Uint8Array(await encrypted.cipherBlob.arrayBuffer());
  const e2eeCiphertext = b64urlEncode(cipherBytes);
  const e2eeMeta = decodeURIComponent(encrypted.encodedMetaHeader);
  if (e2eeMeta.length > 2048 || e2eeCiphertext.length > 4096) return null;
  return {
    e2eeMeta,
    e2eeCiphertext,
    encodedEnvelope: `${LOCATION_E2EE_PREFIX}${JSON.stringify({ e2eeMeta, e2eeCiphertext })}`,
  };
}

export async function decryptLocationPayload(input: {
  myUid: string;
  chatId: string;
  senderUid: string;
  recipientUid: string;
  rawText: string;
}): Promise<string | null> {
  if (!input.rawText.startsWith(LOCATION_E2EE_PREFIX) || !isWebCryptoSupported()) return null;
  try {
    const wrapped = JSON.parse(input.rawText.slice(LOCATION_E2EE_PREFIX.length)) as {
      e2eeMeta?: string;
      e2eeCiphertext?: string;
    };
    if (!wrapped?.e2eeMeta || !wrapped?.e2eeCiphertext) return null;
    const meta = JSON.parse(wrapped.e2eeMeta) as E2eeEnvelopeMeta;
    if (meta?.v !== 1 || !meta.iv) return null;
    const iv = b64urlDecode(meta.iv);
    if (iv.byteLength !== 12) return null;
    const cipherBytes = b64urlDecode(wrapped.e2eeCiphertext);
    const aad = new TextEncoder().encode(`${input.chatId}|${input.senderUid}|${input.recipientUid}`);
    const myIdentity = await ensureMyE2eeIdentity(input.myUid);
    if (!myIdentity) return null;
    let otherPubJwk: EcPublicJwk | null = null;
    if (input.senderUid === input.myUid) {
      otherPubJwk = (await getPeerE2eeKey(input.recipientUid).catch(() => null))?.publicJwk || null;
    } else {
      otherPubJwk = validatePublicJwk(meta.senderPublicJwk);
    }
    if (!otherPubJwk) return null;
    const aesKey = await deriveSharedAesKey(myIdentity.privateKey, otherPubJwk, input.chatId);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
      aesKey,
      cipherBytes as BufferSource
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return null;
  }
}

// ---- Group Chat E2EE ("e2ee_grp_v1:") & Key Rotation ----

const GROUP_E2EE_PREFIX = 'e2ee_grp_v1:';

async function unwrapGroupEpochKey(
  groupId: string,
  myUid: string,
  myIdentity: StoredIdentity,
  envelope: GroupKeyEnvelope
): Promise<CryptoKey | null> {
  const senderJwk = validatePublicJwk(envelope.senderPublicJwk);
  if (!senderJwk || !envelope.wrappedKey || !envelope.iv) return null;
  try {
    const wrapAes = await deriveSharedAesKey(
      myIdentity.privateKey,
      senderJwk,
      `group:${groupId}:v${envelope.keyVersion}`,
      'gchautari-group-key-v1'
    );
    const iv = b64urlDecode(envelope.iv);
    if (iv.byteLength !== 12) return null;
    const wrapped = b64urlDecode(envelope.wrappedKey);
    const aad = new TextEncoder().encode(`group-key|${groupId}|${envelope.keyVersion}|${myUid}`);
    const rawBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
      wrapAes,
      wrapped as BufferSource
    );
    const key = await crypto.subtle.importKey(
      'raw',
      rawBuf,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    groupEpochKeyCache.set(`${groupId}:${envelope.keyVersion}`, key);
    return key;
  } catch {
    return null;
  }
}

export async function resolveGroupEpochKeyFromEnvelopes(input: {
  groupId: string;
  myUid: string;
  keyVersion: number;
  groupKeys?: GroupKeyEnvelope[];
}): Promise<CryptoKey | null> {
  if (!isWebCryptoSupported()) return null;
  const cacheKey = `${input.groupId}:${input.keyVersion}`;
  const cached = groupEpochKeyCache.get(cacheKey);
  if (cached) return cached;
  const env = (input.groupKeys || []).find((k) => Number(k.keyVersion) === Number(input.keyVersion));
  if (!env) return null;
  const myIdentity = await ensureMyE2eeIdentity(input.myUid);
  if (!myIdentity) return null;
  return unwrapGroupEpochKey(input.groupId, input.myUid, myIdentity, env);
}

export async function ensureGroupEpochAesKey(input: {
  groupId: string;
  myUid: string;
  keyVersion: number;
  members: Array<{ uid: string; e2eePublicJwk?: EcPublicJwk | null }>;
  existingGroupKeys?: GroupKeyEnvelope[];
  onUploadKeys: (payload: {
    keyVersion: number;
    senderPublicJwk: EcPublicJwk;
    envelopes: Array<{ targetUid: string; wrappedKey: string; iv: string }>;
  }) => Promise<{ groupKeys?: GroupKeyEnvelope[] }>;
}): Promise<CryptoKey | null> {
  if (!isWebCryptoSupported()) return null;
  const existing = await resolveGroupEpochKeyFromEnvelopes({
    groupId: input.groupId,
    myUid: input.myUid,
    keyVersion: input.keyVersion,
    groupKeys: input.existingGroupKeys,
  });
  if (existing) return existing;

  const myIdentity = await ensureMyE2eeIdentity(input.myUid);
  if (!myIdentity) return null;

  if (!input.members.length || new Set(input.members.map((member) => member.uid)).size !== input.members.length) return null;
  const rawGroupKey = crypto.getRandomValues(new Uint8Array(32));
  const saltContext = `group:${input.groupId}:v${input.keyVersion}`;
  const envelopes: Array<{ targetUid: string; wrappedKey: string; iv: string }> = [];

  for (const member of input.members) {
    const memberJwk =
      member.uid === input.myUid
        ? myIdentity.publicJwk
        : validatePublicJwk(member.e2eePublicJwk) ||
          (await getPeerE2eeKey(member.uid, true).catch(() => null))?.publicJwk ||
          null;
    if (!memberJwk) return null;
    try {
      const wrapAes = await deriveSharedAesKey(
        myIdentity.privateKey,
        memberJwk,
        saltContext,
        'gchautari-group-key-v1'
      );
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const aad = new TextEncoder().encode(`group-key|${input.groupId}|${input.keyVersion}|${member.uid}`);
      const wrappedBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
        wrapAes,
        rawGroupKey as BufferSource
      );
      envelopes.push({
        targetUid: member.uid,
        wrappedKey: b64urlEncode(new Uint8Array(wrappedBuf)),
        iv: b64urlEncode(iv),
      });
    } catch {
      return null;
    }
  }

  if (envelopes.length !== input.members.length || !envelopes.some((e) => e.targetUid === input.myUid)) return null;

  const result = await input.onUploadKeys({
    keyVersion: input.keyVersion,
    senderPublicJwk: myIdentity.publicJwk,
    envelopes,
  });
  const serverKey = await resolveGroupEpochKeyFromEnvelopes({
    groupId: input.groupId,
    myUid: input.myUid,
    keyVersion: input.keyVersion,
    groupKeys: result?.groupKeys,
  });
  // Never fall back to caching rawGroupKey locally if the server key cannot be verified/unwrapped,
  // otherwise this client could encrypt messages with a key other members do not possess.
  return serverKey;
}

export async function encryptGroupMessage(input: {
  groupId: string;
  myUid: string;
  keyVersion: number;
  aesKey: CryptoKey;
  plaintext: string;
}): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = new TextEncoder().encode(`group:${input.groupId}:v${input.keyVersion}:${input.myUid}`);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
    input.aesKey,
    new TextEncoder().encode(input.plaintext)
  );
  return (
    GROUP_E2EE_PREFIX +
    JSON.stringify({
      v: 1,
      kv: input.keyVersion,
      iv: b64urlEncode(iv),
      ct: b64urlEncode(new Uint8Array(cipherBuf)),
    })
  );
}

export async function decryptGroupMessage(input: {
  groupId: string;
  myUid: string;
  senderUid: string;
  rawText: string;
  groupKeys?: GroupKeyEnvelope[];
}): Promise<string> {
  if (!input.rawText || !input.rawText.startsWith(GROUP_E2EE_PREFIX)) return input.rawText;
  if (!isWebCryptoSupported()) return '🔒 यो समूह सन्देश सुरक्षित छ।';
  try {
    const parsed = JSON.parse(input.rawText.slice(GROUP_E2EE_PREFIX.length)) as {
      v?: number;
      kv?: number;
      iv?: string;
      ct?: string;
    };
    const kv = Number(parsed?.kv || 0);
    if (parsed?.v !== 1 || !Number.isInteger(kv) || kv < 1 || !parsed.iv || !parsed.ct) {
      return '🔒 अमान्य गोप्य सन्देश।';
    }
    const aesKey = await resolveGroupEpochKeyFromEnvelopes({
      groupId: input.groupId,
      myUid: input.myUid,
      keyVersion: kv,
      groupKeys: input.groupKeys,
    });
    if (!aesKey) {
      return '🔒 यो समूह सन्देशको साँचो उपलब्ध छैन (सदस्य परिवर्तन वा पुरानो उपकरण)।';
    }
    const iv = b64urlDecode(parsed.iv);
    if (iv.byteLength !== 12) return '🔒 अमान्य गोप्य सन्देश।';
    const ct = b64urlDecode(parsed.ct);
    const aad = new TextEncoder().encode(`group:${input.groupId}:v${kv}:${input.senderUid}`);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
      aesKey,
      ct as BufferSource
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return '🔒 यो समूह सन्देश यस उपकरणबाट खोल्न सकिएन।';
  }
}

const SAFE_GROUP_MEDIA_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
]);

export function sanitizeGroupMediaMime(raw: string, kind: 'image' | 'voice'): string {
  const base = String(raw || '').split(';')[0].trim().toLowerCase();
  if (SAFE_GROUP_MEDIA_MIMES.has(base)) {
    return base === 'image/jpg' ? 'image/jpeg' : base;
  }
  return kind === 'image' ? 'image/jpeg' : 'audio/webm';
}

export async function encryptGroupMediaBytes(input: {
  groupId: string;
  myUid: string;
  keyVersion: number;
  aesKey: CryptoKey;
  plainBytes: Uint8Array;
}): Promise<{ cipherBlob: Blob; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = new TextEncoder().encode(`group-media|${input.groupId}|v${input.keyVersion}|${input.myUid}`);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
    input.aesKey,
    input.plainBytes as BufferSource
  );
  return {
    cipherBlob: new Blob([cipherBuf], { type: 'application/octet-stream' }),
    iv: b64urlEncode(iv),
  };
}

export async function decryptGroupMediaBytes(input: {
  groupId: string;
  myUid: string;
  senderUid: string;
  keyVersion: number;
  iv: string;
  cipherBytes: Uint8Array;
  mime: string;
  kind: 'image' | 'voice';
  groupKeys?: GroupKeyEnvelope[];
}): Promise<Blob | null> {
  if (!isWebCryptoSupported()) return null;
  try {
    const aesKey = await resolveGroupEpochKeyFromEnvelopes({
      groupId: input.groupId,
      myUid: input.myUid,
      keyVersion: input.keyVersion,
      groupKeys: input.groupKeys,
    });
    if (!aesKey) return null;
    const iv = b64urlDecode(input.iv);
    if (iv.byteLength !== 12) return null;
    const aad = new TextEncoder().encode(`group-media|${input.groupId}|v${input.keyVersion}|${input.senderUid}`);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
      aesKey,
      input.cipherBytes as BufferSource
    );
    return new Blob([plainBuf], { type: sanitizeGroupMediaMime(input.mime, input.kind) });
  } catch {
    return null;
  }
}
