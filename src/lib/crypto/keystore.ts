export const KEY_DB_NAME = 'gm-chat';
export const KEY_STORE = 'keys';

export function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEY_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(KEY_STORE)) {
        req.result.createObjectStore(KEY_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function kdbGet<T = unknown>(key: string): Promise<T | undefined> {
  const db = await openKeyDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const r = db.transaction(KEY_STORE, 'readonly').objectStore(KEY_STORE).get(key);
      r.onsuccess = () => resolve(r.result as T | undefined);
      r.onerror = () => reject(r.error);
    });
  } finally {
    db.close();
  }
}

export async function kdbSet(key: string, value: unknown): Promise<boolean> {
  const db = await openKeyDb();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(KEY_STORE, 'readwrite');
      tx.objectStore(KEY_STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function kdbClear(): Promise<boolean> {
  const db = await openKeyDb();
  try {
    await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(KEY_STORE, 'readwrite');
      tx.objectStore(KEY_STORE).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gm:keys-cleared'));
  }
  return true;
}

export function bufToB64(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < b.byteLength; i += chunk) {
    s += String.fromCharCode(...b.subarray(i, i + chunk));
  }
  return btoa(s);
}

export function b64ToBuf(b64: string): ArrayBuffer {
  const s = atob(b64);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b.buffer;
}

export function strToBuf(s: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(s);
}

export function bufToStr(buf: ArrayBuffer | Uint8Array): string {
  return new TextDecoder().decode(buf);
}

export function bufToHex(buf: ArrayBuffer | Uint8Array): string {
  return Array.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function toArrayBuffer(data: string | ArrayBuffer | Uint8Array): ArrayBuffer {
  if (typeof data === 'string') return strToBuf(data).buffer as ArrayBuffer;
  if (data instanceof Uint8Array) {
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  }
  return data;
}
