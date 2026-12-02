// Chargement des données publiées (../data/) et règles de lecture d'un bulletin.
// Rien ici ne touche au DOM : ces fonctions sont testées sous Node.

export function pertinence(a) {
  return a?.pertinence ?? a?.interet ?? 0;
}

/**
 * Un thème rendu avec un échappement littéral (« Diabète ») crée une
 * rubrique fantôme : les journées publiées avant la correction le portent encore.
 */
export function reparerThemes(j) {
  if (!j) return j;
  const officiels = j.themes ?? [];
  const cle = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  for (const x of [...(j.articles ?? []), ...(j.recos ?? [])]) {
    if (!x?.theme) continue;
    const t = String(x.theme).replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    x.theme = officiels.find((o) => cle(o) === cle(t)) ?? t;
  }
  return j;
}

/**
 * L'ordre de lecture d'un bulletin : recommandations, puis trois priorités au
 * plus, puis les thèmes suivis, puis le reste. « Suivante » suit le même ordre.
 * Les thèmes réordonnent, ils ne retirent jamais une publication.
 */
export function ordreDuJour(jour, suivis = new Set()) {
  const avecType = (x, type) => ({ ...x, _type: type, _jour: jour.date });
  const arts = (jour.articles ?? []).map((a) => avecType(a, 'article'))
    .sort((a, b) => pertinence(b) - pertinence(a) || (suivis.has(b.theme) ? 1 : 0) - (suivis.has(a.theme) ? 1 : 0));
  const priorites = arts.filter((a) => pertinence(a) >= 4).slice(0, 3);
  const reste = arts.filter((a) => !priorites.includes(a));
  const vosThemes = suivis.size ? reste.filter((a) => suivis.has(a.theme)) : [];
  const autres = reste.filter((a) => !vosThemes.includes(a));
  const recos = (jour.recos ?? []).map((r) => avecType(r, 'reco'));
  return { recos, priorites, vosThemes, autres, tout: [...recos, ...priorites, ...vosThemes, ...autres] };
}

/** La fiche `id` d'un bulletin, typée. */
export function ficheDuJour(jour, id) {
  return ordreDuJour(jour).tout.find((x) => x.id === id) ?? null;
}

/** Une veille qui n'a pas été republiée depuis `seuil` heures. */
export function peremption(jour, plusRecente, maintenant = Date.now()) {
  if (!jour?.genereLe || jour.date !== plusRecente) return null;
  const heures = (maintenant - new Date(jour.genereLe).getTime()) / 3600000;
  if (!(heures > (jour.alerteHeures || 48))) return null;
  return { heures, jours: Math.floor(heures / 24) };
}

/** Recherche dans l'index produit au build : tous les mots, sans accents. */
export function chercher(index, saisie, { type = null, theme = null, max = 60 } = {}) {
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const mots = norm(saisie).split(/\s+/).filter((m) => m.length > 1);
  const res = [];
  for (const f of index?.fiches ?? []) {
    if (type && f.t !== type) continue;
    if (theme && f.th !== theme) continue;
    if (mots.length) {
      const h = norm([f.ti, f.th, f.so, f.tx, f.k].join(' '));
      if (!mots.every((m) => h.includes(m))) continue;
    } else if (!type && !theme) continue;
    res.push(f);
    if (res.length >= max) break;
  }
  return res;
}

/* ---------- accès réseau ---------- */

const caches = { jours: new Map(), sources: new Map(), index: null, recherche: null };

async function json(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  return r.json();
}

export function chargerIndex({ frais = false } = {}) {
  if (!caches.index || frais) caches.index = json('../data/index.json').catch((e) => { caches.index = null; throw e; });
  return caches.index;
}

export function chargerJour(date) {
  if (!caches.jours.has(date)) {
    caches.jours.set(date, json(`../data/${date}.json`).then(reparerThemes)
      .catch((e) => { caches.jours.delete(date); throw e; }));
  }
  return caches.jours.get(date);
}

export function chargerSources(date) {
  if (!caches.sources.has(date)) caches.sources.set(date, json(`../data/${date}-sources.json`).catch(() => ({})));
  return caches.sources.get(date);
}

export function chargerRecherche() {
  if (!caches.recherche) caches.recherche = json('../data/recherche.json').catch((e) => { caches.recherche = null; throw e; });
  return caches.recherche;
}
