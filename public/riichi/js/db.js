const DB_NAME = "riichi-ledger";
const DB_VERSION = 1;
const STORE = "games";

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("playedAt", "playedAt");
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error("open failed"));
    };
  });
  return dbPromise;
}

function runWrite(work) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        try {
          work(store);
        } catch (error) {
          reject(error);
          return;
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("transaction failed"));
        tx.onabort = () => reject(tx.error || new Error("transaction aborted"));
      }),
  );
}

export function getAllGames() {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const request = tx.objectStore(STORE).getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error || new Error("read failed"));
      }),
  );
}

export function putGames(games) {
  if (!games.length) return Promise.resolve();
  return runWrite((store) => {
    for (const game of games) store.put(game);
  });
}

export function putGame(game) {
  return putGames([game]);
}

export function deleteGame(id) {
  return runWrite((store) => {
    store.delete(id);
  });
}

export function replaceAllGames(games) {
  return runWrite((store) => {
    store.clear();
    for (const game of games) store.put(game);
  });
}

export async function askPersist() {
  try {
    if (!navigator.storage?.persist) return false;
    if (navigator.storage.persisted && (await navigator.storage.persisted())) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
