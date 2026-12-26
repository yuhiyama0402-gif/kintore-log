// IndexedDB。起動時に全部読み込み、以後は変更のたびに書き込む。
const STORES = { exercises: 'id', logs: 'key', body: 'date', meta: 'key' };
let db;

export function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('kintore-log', 1);
    req.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(STORES)) req.result.createObjectStore(name, { keyPath });
    };
    req.onsuccess = () => { db = req.result; db.onversionchange = () => db.close(); resolve(); };
    req.onerror = () => reject(req.error);
  });
}

export async function loadAll() {
  const names = Object.keys(STORES);
  const tx = db.transaction(names);
  const all = await Promise.all(names.map((n) => new Promise((res, rej) => {
    const r = tx.objectStore(n).getAll();
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  })));
  return Object.fromEntries(names.map((n, i) => [n, all[i]]));
}

/** ops: { put: {store: [値…]}, del: {store: [キー…]} } を1つのトランザクションで書く */
export function write({ put = {}, del = {} }) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([...new Set([...Object.keys(put), ...Object.keys(del)])], 'readwrite');
    for (const [s, vals] of Object.entries(put)) for (const v of vals) tx.objectStore(s).put(v);
    for (const [s, keys] of Object.entries(del)) for (const k of keys) tx.objectStore(s).delete(k);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
