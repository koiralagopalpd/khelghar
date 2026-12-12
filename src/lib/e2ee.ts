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

interface StoredIdentity {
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

const DB_NAME = 'gchautari-e2ee';
const STORE_NAME = 'keypairs';
const PEER_TTL_MS = 5 * 60_000;

let keyDbPromise: Promise<IDBDatabase> | null = null;
const identityCache = new Map<string, StoredIdentity>();
const publishedInSession = new Set<string>();
const peerKeyCache = new Map<string, PeerKeyRecord | null>();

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

function validatePublicJwk(raw: unknown): EcPublicJwk | null {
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
    req.onsuccess = () => resolve(req.result);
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

async function publishPublicKey(publicJwk: EcPublicJwk): Promise<void> {
  const token = getCloudflareAccessToken();
  const res = await fetch(apiUrl('/api/e2ee/keys'), {
    method: 'PUT',
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify({ publicJwk }),
  });
  if (!res.ok) throw new Error('Failed to publish E2EE public key');
}

export async function ensureMyE2eeIdentity(uid: string): Promise<StoredIdentity | null> {
  if (!uid || !isWebCryptoSupported()) return null;
  let identity = identityCache.get(uid) || (await readStoredIdentity(uid).catch(() => null));
  if (!identity || !identity.privateKey || !validatePublicJwk(identity.publicJwk)) {
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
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
    await writeStoredIdentity(identity).catch(() => {});
    publishedInSession.delete(uid);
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
  chatId: string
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
      salt: enc.encode(chatId),
      info: enc.encode('gchautari-e2ee-v1'),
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
  const [myIdentity, peerKey] = await Promise.all([
    ensureMyE2eeIdentity(input.myUid),
    getPeerE2eeKey(input.peerUid),
  ]);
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
  peerUid: string
): Promise<{ enabled: boolean; myFingerprint?: string; peerFingerprint?: string }> {
  if (!myUid || !peerUid || !isWebCryptoSupported()) return { enabled: false };
  try {
    const [mine, peer] = await Promise.all([
      ensureMyE2eeIdentity(myUid),
      getPeerE2eeKey(peerUid),
    ]);
    if (!mine || !peer) {
      return { enabled: false, myFingerprint: mine?.fingerprint };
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
