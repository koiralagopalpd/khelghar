import type { ChatMessage, ChatReplyPreview } from '../types/game';

export interface PrivateChatLocalItem extends ChatMessage {
  chatId: string;
  localUserUid: string;
  payloadKind: 'text' | 'file' | 'voice';
  fileName?: string;
  contentType?: string;
  blob?: Blob;
  replyTo?: ChatReplyPreview;
  deliveryStatus?: 'sending' | 'failed' | 'stored' | 'delivered' | 'seen';
  deliveryError?: string;
}

const DB_NAME = 'khelghar-private-chat';
const STORE = 'messages';
let dbPromise: Promise<IDBDatabase> | null = null;

export async function closePrivateChatDb(): Promise<void> {
  const pending = dbPromise;
  dbPromise = null;
  if (!pending) return;
  try {
    const db = await pending;
    db.close();
  } catch {
    // Ignore close errors during cleanup
  }
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('chatId', 'chatId', { unique: false });
        store.createIndex('localUserUid', 'localUserUid', { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {}
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Browser storage खोल्न सकिएन।'));
    };
  });
  return dbPromise;
}

export async function savePrivateChatItem(item: PrivateChatLocalItem): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Browser मा सन्देश सुरक्षित भएन।'));
    tx.onabort = () => reject(tx.error || new Error('Browser storage quota वा लेखन त्रुटि।'));
  });
}

export async function getPrivateChatItems(chatId: string, uid: string): Promise<PrivateChatLocalItem[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).index('chatId').getAll(chatId);
    request.onsuccess = () => resolve((request.result as PrivateChatLocalItem[]).filter(x => x.localUserUid === uid).sort((a,b) => Number(a.createdAt)-Number(b.createdAt)));
    request.onerror = () => reject(request.error);
  });
}

export async function getPrivateChatItemById(id: string): Promise<PrivateChatLocalItem | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(id);
    request.onsuccess = () => resolve((request.result as PrivateChatLocalItem) || null);
    request.onerror = () => reject(request.error);
  });
}

export async function updatePrivateChatItemStatus(
  id: string,
  patch: { deliveryStatus?: 'sending' | 'failed' | 'stored' | 'delivered' | 'seen'; deliveryError?: string }
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const req = store.get(id);
    req.onsuccess = () => {
      const existing = req.result as PrivateChatLocalItem | undefined;
      if (!existing) { resolve(); return; }
      store.put({
        ...existing,
        deliveryStatus: patch.deliveryStatus ?? existing.deliveryStatus,
        deliveryError: patch.deliveryError !== undefined ? patch.deliveryError : existing.deliveryError,
      });
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('सन्देश स्थिति अद्यावधिक भएन।'));
  });
}

export async function deletePrivateChatItemById(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('सन्देश हटाउन सकिएन।'));
  });
}

export async function markOutgoingItemsSeen(chatId: string, uid: string, readAt: number): Promise<void> {
  const db = await openDb();
  const items = await getPrivateChatItems(chatId, uid);
  const targets = items.filter(
    (item) =>
      item.senderUid === uid &&
      Number(item.createdAt) <= readAt &&
      (item.deliveryStatus === 'stored' || item.deliveryStatus === 'delivered')
  );
  if (!targets.length) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const item of targets) {
      store.put({ ...item, deliveryStatus: 'seen', deliveryError: '' });
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Seen स्थिति अद्यावधिक भएन।'));
  });
}

export async function clearPrivateChatStorage(uid: string): Promise<void> {
  const db = await openDb();
  const items = await new Promise<PrivateChatLocalItem[]>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).index('localUserUid').getAll(uid);
    request.onsuccess = () => resolve(request.result as PrivateChatLocalItem[]);
    request.onerror = () => reject(request.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const item of items) store.delete(item.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}


export async function deletePrivateChatItems(chatId: string, uid: string, before: number): Promise<void> {
  const db = await openDb();
  const items = await new Promise<PrivateChatLocalItem[]>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).index('chatId').getAll(chatId);
    request.onsuccess = () => resolve((request.result as PrivateChatLocalItem[]).filter(
      item => item.localUserUid === uid && Number(item.createdAt) <= before
    ));
    request.onerror = () => reject(request.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const item of items) store.delete(item.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('पुरानो च्याट इतिहास हटाउन सकिएन।'));
    tx.onabort = () => reject(tx.error || new Error('पुरानो च्याट इतिहास हटाउन सकिएन।'));
  });
}
