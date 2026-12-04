/* Travel Runway - storage. IndexedDB, one object store per collection.
   Everything stays on this device. If IndexedDB is unavailable the app still runs but data is lost on close.

   iOS Safari closes IndexedDB connections when the app is in the background ("database connection is closing").
   Every call therefore goes through run(): if the connection is dead it is reopened and the call retried once. */
const DB = (() => {
  const STORES = ['trips', 'stays', 'accounts', 'expenses', 'transfers', 'adjustments', 'bookings', 'reviews'];
  let db = null;
  const out = { volatile: false, onError: null };

  const wrap = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const store = (name, mode) => db.transaction(name, mode).objectStore(name);

  function openDb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('travel-runway', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        STORES.forEach((s) => d.createObjectStore(s, { keyPath: 'id' }));
        d.createObjectStore('kv');
      };
      r.onsuccess = () => {
        db = r.result;
        db.onclose = () => { db = null; };                       // browser dropped the connection
        db.onversionchange = () => { db.close(); db = null; };   // another tab upgraded the database
        res();
      };
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('Database blocked by another tab'));
    });
  }

  // Run a database action; reopen the connection and retry once if it was closed underneath us.
  async function run(fn) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (!db) await openDb();
        return await fn();
      } catch (e) {
        db = null;
        if (attempt === 1) throw e;
      }
    }
  }
  // Writes never throw: the app keeps working from memory and is told once that saving failed.
  async function safeWrite(fn) {
    if (out.volatile) return;
    try { await run(fn); } catch (e) { if (out.onError) out.onError(e); }
  }

  out.open = async () => {
    if (!window.indexedDB) { out.volatile = true; return; }
    try { await openDb(); } catch (e) { out.volatile = true; }
  };

  out.loadAll = async (defaults) => {
    const S = defaults;
    if (out.volatile) return S;
    try {
      await run(async () => {
        for (const s of STORES) S[s] = await wrap(store(s, 'readonly').getAll());
        const saved = await wrap(store('kv', 'readonly').get('settings'));
        if (saved) S.settings = Object.assign(S.settings, saved, { dataV: saved.dataV || 1, rates: Object.assign({}, S.settings.rates, saved.rates || {}), destPrices: Object.assign({}, S.settings.destPrices, saved.destPrices || {}) });
      });
    } catch (e) { out.volatile = true; }
    return S;
  };
  out.put = (name, obj) => safeWrite(() => wrap(store(name, 'readwrite').put(obj)));
  out.del = (name, id) => safeWrite(() => wrap(store(name, 'readwrite').delete(id)));
  out.saveSettings = (s) => safeWrite(() => wrap(store('kv', 'readwrite').put(s, 'settings')));
  out.replaceAll = (S) => safeWrite(async () => {
    for (const s of STORES) {
      await wrap(store(s, 'readwrite').clear());
      for (const o of S[s]) await wrap(store(s, 'readwrite').put(o));
    }
    await wrap(store('kv', 'readwrite').put(S.settings, 'settings'));
  });
  out._simulateClose = () => { if (db) db.close(); }; // test hook: behaves like Safari dropping the connection
  return out;
})();
