// Almacenamiento local en el dispositivo (IndexedDB). Nada sale del dispositivo.
const DB_NAME = 'llunix-studio-ink';
const DB_VERSION = 1;
export const STORES = ['inks', 'mixes'];

let dbPromise;
function open() {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    let result;
    const req = fn(tx.objectStore(store));
    if (req) req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const db = {
  all: store => run(store, 'readonly', s => s.getAll()),
  get: (store, id) => run(store, 'readonly', s => s.get(id)),
  put: async (store, value) => { await run(store, 'readwrite', s => s.put(value)); return value; },
  remove: (store, id) => run(store, 'readwrite', s => s.delete(id)),

  async exportAll() {
    const data = { app: 'llunix-studio-ink', version: 1, exportedAt: new Date().toISOString() };
    for (const s of STORES) data[s] = await this.all(s);
    return data;
  },

  /** Importa una copia. mode 'merge' conserva lo existente (sobrescribe por id); 'replace' borra antes. */
  async importAll(data, mode = 'merge') {
    if (!data || data.app !== 'llunix-studio-ink') throw new Error('El archivo no es una copia de Llunix Studio Ink.');
    const d = await open();
    await new Promise((resolve, reject) => {
      const tx = d.transaction(STORES, 'readwrite');
      for (const s of STORES) {
        const st = tx.objectStore(s);
        if (mode === 'replace') st.clear();
        for (const item of data[s] || []) if (item && item.id) st.put(item);
      }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  },
};

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
