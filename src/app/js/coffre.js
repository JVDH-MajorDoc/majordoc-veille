// Le coffre des fiches gardées : IndexedDB, plus robuste que localStorage
// (plus de place, et éligible au stockage persistant). Une seule entrée,
// l'objet { id: fiche } entier : quelques centaines de fiches au plus.

const BASE = 'majordoc', MAGASIN = 'coffre', CLE = 'gardes';

function ouvrir() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(MAGASIN);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
    r.onblocked = () => ko(new Error('IndexedDB bloquée'));
  });
}

async function operation(mode, f) {
  const db = await ouvrir();
  try {
    return await new Promise((ok, ko) => {
      const t = db.transaction(MAGASIN, mode);
      const req = f(t.objectStore(MAGASIN));
      t.oncomplete = () => ok(req?.result);
      t.onerror = () => ko(t.error);
      t.onabort = () => ko(t.error);
    });
  } finally { db.close(); }
}

/** null si IndexedDB est absente (vieux navigateur, certains modes privés). */
export function creerCoffre() {
  if (!globalThis.indexedDB) return null;
  return {
    lire: () => operation('readonly', (s) => s.get(CLE)).then((v) => v ?? null),
    ecrire: (gardes) => operation('readwrite', (s) => s.put(gardes, CLE)),
  };
}

/** Demande au navigateur de ne pas effacer ce site de lui-même. */
export async function proteger() {
  try {
    if (await navigator.storage?.persisted?.()) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch { return false; }
}

export async function estProtege() {
  try { return (await navigator.storage?.persisted?.()) ?? null; } catch { return null; }
}
