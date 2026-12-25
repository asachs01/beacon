/**
 * IndexedDB helpers for on-device blobs (photos, backgrounds) and optional
 * structured JSON that would exceed localStorage quotas.
 */

const DB_NAME = 'beacon-on-device';
const DB_VERSION = 1;
const KV_STORE = 'kv';
const BLOB_STORE = 'blobs';

export type OnDeviceBlobKind = 'kid-photo' | 'background' | 'screensaver' | 'generic';

export interface OnDeviceBlob {
  id: string;
  kind: OnDeviceBlobKind;
  contentType: string;
  data: ArrayBuffer;
  updatedAt: string;
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(KV_STORE)) {
        db.createObjectStore(KV_STORE);
      }
      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function idbGetJson<T>(key: string): Promise<T | null> {
  const db = await openDb();
  try {
    const tx = db.transaction(KV_STORE, 'readonly');
    const result = await requestToPromise(tx.objectStore(KV_STORE).get(key));
    await transactionDone(tx);
    return (result as T | undefined) ?? null;
  } finally {
    db.close();
  }
}

export async function idbSetJson(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(KV_STORE, 'readwrite');
    await requestToPromise(tx.objectStore(KV_STORE).put(value, key));
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function idbDeleteJson(key: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(KV_STORE, 'readwrite');
    await requestToPromise(tx.objectStore(KV_STORE).delete(key));
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function idbGetBlob(id: string): Promise<OnDeviceBlob | null> {
  const db = await openDb();
  try {
    const tx = db.transaction(BLOB_STORE, 'readonly');
    const result = await requestToPromise(tx.objectStore(BLOB_STORE).get(id));
    await transactionDone(tx);
    return (result as OnDeviceBlob | undefined) ?? null;
  } finally {
    db.close();
  }
}

export async function idbPutBlob(blob: OnDeviceBlob): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(BLOB_STORE, 'readwrite');
    await requestToPromise(tx.objectStore(BLOB_STORE).put(blob));
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function idbDeleteBlob(id: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(BLOB_STORE, 'readwrite');
    await requestToPromise(tx.objectStore(BLOB_STORE).delete(id));
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function idbListBlobs(kind?: OnDeviceBlobKind): Promise<OnDeviceBlob[]> {
  const db = await openDb();
  try {
    const tx = db.transaction(BLOB_STORE, 'readonly');
    const all = await requestToPromise(tx.objectStore(BLOB_STORE).getAll());
    await transactionDone(tx);
    const rows = (all as OnDeviceBlob[]) ?? [];
    return kind ? rows.filter((row) => row.kind === kind) : rows;
  } finally {
    db.close();
  }
}

export async function idbClearAll(): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction([KV_STORE, BLOB_STORE], 'readwrite');
    await requestToPromise(tx.objectStore(KV_STORE).clear());
    await requestToPromise(tx.objectStore(BLOB_STORE).clear());
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

/** 16 hex chars, matching Beacon server image ids. */
export function newBlobId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function dataUrlToArrayBuffer(dataUrl: string): { contentType: string; data: ArrayBuffer } | null {
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { contentType: match[1], data: bytes.buffer };
}

export function arrayBufferToDataUrl(contentType: string, data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `data:${contentType};base64,${btoa(binary)}`;
}
