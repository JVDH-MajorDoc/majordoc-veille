// MajorDoc — service worker, commun à l'ancienne version (/) et à la v2 (/v2/).
//
// Hors ligne (ascenseur, sous-sol, avion) :
//   · les fichiers à empreinte (?v=…) et les polices : cache d'abord, ils ne
//     changent jamais sous la même adresse ;
//   · les pages et les données : réseau d'abord, cache en secours. Le réseau
//     a quatre secondes ; au-delà, la copie gardée s'affiche si elle existe.
//   · /api/ n'est jamais mis en cache.
// Notifications : affichage, puis préchargement du bulletin annoncé, pour
// qu'il s'ouvre même si le réseau a disparu entre-temps.

const COQUILLE = 'majordoc-coquille-1';
const PAGES = 'majordoc-pages-1';
const DONNEES = 'majordoc-donnees-1';
const GARDER = new Set([COQUILLE, PAGES, DONNEES]);
const MAX_DONNEES = 40;   // une trentaine de bulletins, l'index et la recherche

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const nom of await caches.keys()) if (nom.startsWith('majordoc-') && !GARDER.has(nom)) await caches.delete(nom);
    await self.clients.claim();
  })());
});

async function ranger(nomCache, requete, reponse) {
  if (!reponse || reponse.status !== 200 || reponse.type !== 'basic') return;
  const cache = await caches.open(nomCache);
  await cache.put(requete, reponse);
  if (nomCache !== DONNEES) return;
  // Les plus anciens bulletins sortent les premiers ; l'index et la recherche restent.
  const cles = (await cache.keys()).filter((r) => /\/data\/\d{4}-\d{2}-\d{2}(-sources)?\.json$/.test(new URL(r.url).pathname))
    .sort((a, b) => new URL(a.url).pathname.localeCompare(new URL(b.url).pathname));
  for (const r of cles.slice(0, Math.max(0, cles.length - MAX_DONNEES))) await cache.delete(r);
}

async function cacheDAbord(event) {
  const cache = await caches.open(COQUILLE);
  const garde = await cache.match(event.request);
  if (garde) return garde;
  const reponse = await fetch(event.request);
  event.waitUntil(ranger(COQUILLE, event.request, reponse.clone()));
  return reponse;
}

async function reseauDAbord(event, nomCache, { ignorerRequete = false } = {}) {
  const cache = await caches.open(nomCache);
  const garde = () => cache.match(event.request, { ignoreSearch: ignorerRequete });
  const reseau = fetch(event.request).then((reponse) => {
    event.waitUntil(ranger(nomCache, event.request, reponse.clone()));
    return reponse;
  });
  reseau.catch(() => {});   // l'échec est traité plus bas ; pas de rejet orphelin
  // Réseau lent : la copie gardée s'affiche après 4 s, le réseau met quand même le cache à jour.
  const delai = new Promise((ok) => setTimeout(ok, 4000)).then(garde);
  try {
    const premier = await Promise.race([reseau, delai]);
    if (premier) return premier;
    return await reseau;
  } catch {
    const copie = await garde();
    if (copie) return copie;
    throw new Error('hors ligne, sans copie');
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  if (p.startsWith('/api/') || p === '/sw.js') return;

  if (p.startsWith('/data/') && p.endsWith('.json')) {
    event.respondWith(reseauDAbord(event, DONNEES));
  } else if (url.searchParams.has('v') || p.startsWith('/assets/fonts/') || p === '/assets/favicon.svg' || /\.(png|woff2)$/.test(p)) {
    event.respondWith(cacheDAbord(event));
  } else if (req.mode === 'navigate' || p.endsWith('.html') || p.endsWith('/') || p.endsWith('.webmanifest')) {
    // La v2 s'ouvre avec ?jour=… (anciens liens) ou des fragments : une seule copie par page.
    event.respondWith(reseauDAbord(event, PAGES, { ignorerRequete: true }));
  }
});

async function precharger(jour) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jour ?? '')) return;
  for (const chemin of ['data/index.json', `data/${jour}.json`]) {
    const url = new URL(chemin, self.registration.scope).href;
    try { await ranger(DONNEES, url, await fetch(url, { cache: 'no-cache' })); } catch { /* le réseau reviendra */ }
  }
}

self.addEventListener('push', (event) => {
  let message;
  try { message = event.data?.json(); } catch { return; }
  if (!message?.titre || !message.url) return;
  event.waitUntil(Promise.all([
    self.registration.showNotification(message.titre, {
      body: message.texte, tag: message.tag, data: { url: message.url },
      icon: new URL('assets/apple-touch-icon.png', self.registration.scope).href,
    }),
    precharger(message.jour),
  ]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope);
  if (!url.href.startsWith(self.registration.scope)) return;
  event.waitUntil((async () => {
    const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const fenetre = fenetres.find((client) => client.url.startsWith(self.registration.scope));
    if (fenetre) {
      const destination = await fenetre.navigate(url.href).catch(() => null);
      if (destination) return destination.focus();
    }
    return self.clients.openWindow(url.href);
  })());
});
