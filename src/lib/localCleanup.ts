import { clearE2eeSessionCaches } from './e2ee';
import { clearPrivateChatStorage } from './privateChatStorage';

const E2EE_DB_NAME = 'gchautari-e2ee-keys';
const CHAT_DB_NAME = 'khelghar-private-chat';

const GLOBAL_USER_STORAGE_KEYS = [
  'gchautari.cached.user.v1',
  'chautari_active_session_v1',
  'khelghar.social.friend',
  'khelghar.social.tab',
  'khelghar.outgoingChallenge',
  'gchautari.lastFcmToken',
];

const USER_STORAGE_PREFIXES = [
  'chautari_ai_state_v1_',
  'gchautari.gMode.',
  'gchautari.e2ee.',
  'gchautari.cache.',
];

function deleteIndexedDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve();
        return;
      }
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Clears all user-specific local caches, chat history, E2EE in-memory/key caches,
 * and temporary session entries on logout or account deletion so another account
 * on the same device never inherits private data.
 */
export async function wipeAllLocalUserData(uid?: string | null, options?: { deleteE2eeKeys?: boolean }): Promise<void> {
  clearE2eeSessionCaches();

  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem('gchautari.childSession');
    } catch {}
  }

  if (typeof localStorage !== 'undefined') {
    try {
      for (const key of GLOBAL_USER_STORAGE_KEYS) {
        localStorage.removeItem(key);
      }
      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        if (USER_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
          toRemove.push(key);
        }
      }
      for (const key of toRemove) {
        localStorage.removeItem(key);
      }
    } catch {}
  }

  if (uid) {
    await clearPrivateChatStorage(uid).catch(() => {});
  } else {
    await deleteIndexedDb(CHAT_DB_NAME);
  }

  if (options?.deleteE2eeKeys) {
    await deleteIndexedDb(E2EE_DB_NAME);
  }
}
