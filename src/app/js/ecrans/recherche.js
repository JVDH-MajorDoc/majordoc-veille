// Rechercher dans tous les bulletins, ou les parcourir par date.
// Le champ n'est dessiné qu'une fois : chaque frappe ne remplace que les résultats,
// et l'adresse (#/recherche?q=…&f=…) garde la saisie et le filtre pour le retour.

import { esc, dateListe, dateCourte, moisAnnee, pluriel, surligner, extrait, motsDe, sansAccents } from '../format.js';
import { adresse } from '../routeur.js';
import { chargerIndex, chargerJour, chargerRecherche, chercher } from '../donnees.js';
import { ICONES } from '../gabarits.js';

const AFFICHES = 100;

/** f : '' (tout), 'r' (recommandations), 't:<thème>'. */
function lireFiltre(f) {
  if (f === 'r') return { type: 'r', theme: null };
  if (f?.startsWith('t:')) return { type: null, theme: f.slice(2) };
  return { type: null, theme: null };
}

async function themes() {
  try {
    const index = await chargerIndex();
    const dernier = index.jours?.[0]?.date;
    return dernier ? (await chargerJour(dernier)).themes ?? [] : [];
  } catch { return []; }
}

export async function rendre(ctx, route) {
  const puces = [['', 'Tout'], ['r', 'Recommandations'], ...(await themes()).map((t) => ['t:' + t, t])];
  return '<header class="ecran-tete"><h1 class="ecran-titre">Rechercher</h1></header>' +
    '<form class="champ-recherche" role="search" id="form-recherche" action="#">' + ICONES.loupe +
    '<label class="sr" for="champ-q">Rechercher dans tous les bulletins</label>' +
    `<input id="champ-q" type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="Un sujet, un médicament, une revue" value="${esc(route.q)}">` +
    `<button type="button" class="effacer" id="effacer-q" aria-label="Effacer la recherche"${route.q ? '' : ' hidden'}>×</button>` +
    '</form>' +
    '<div class="filtres" role="group" aria-label="Filtrer les fiches">' +
      puces.map(([v, mot]) => `<button type="button" class="puce" data-filtre="${esc(v)}" aria-pressed="${v === (route.f ?? '')}">${esc(mot)}</button>`).join('') +
    '</div>' +
    '<div id="resultats" aria-live="polite"></div>';
}

function ligneResultat(ctx, f, saisie) {
  const lue = ctx.store.estLu(f.id);
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const meta = [dateCourte(f.d, aujourdhui), f.t === 'r' ? 'Recommandation' : '', f.so, f.th].filter(Boolean).join(' · ');
  const mots = motsDe(saisie);
  const passage = mots.length && mots.some((m) => sansAccents(f.tx).includes(m)) ? extrait(f.tx, saisie) : '';
  return `<article class="ligne${lue ? ' est-lue' : ''}" data-id="${esc(f.id)}"><a class="ligne-lien" href="${esc(adresse({ ecran: 'bulletin', date: f.d, fiche: f.id }))}">` +
    `<span class="meta">${lue ? `<span class="lu">${ICONES.coche}<span class="sr">Lue · </span></span>` : ''}${esc(meta)}</span>` +
    `<span class="ligne-titre">${surligner(f.ti, saisie)}</span>` +
    (passage ? `<span class="extrait">${surligner(passage, saisie)}</span>` : '') +
    '</a></article>';
}

export async function actualiser(ctx, route) {
  const zone = document.getElementById('resultats');
  if (!zone) return;
  const q = route.q.trim();
  const filtre = lireFiltre(route.f);
  document.querySelectorAll('[data-filtre]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filtre === (route.f ?? ''))));
  const effacer = document.getElementById('effacer-q');
  if (effacer) effacer.hidden = !q;

  if (!q && !filtre.type && !filtre.theme) {
    zone.innerHTML = bulletins(await chargerIndex());
    return;
  }
  let index;
  try { index = await chargerRecherche(); } catch {
    zone.innerHTML = '<div class="vide"><h2>Recherche indisponible</h2><p>L’index n’a pas pu être chargé. Vérifiez la connexion, puis réessayez.</p></div>';
    return;
  }
  // Une frappe plus récente a pu passer pendant le chargement.
  if (document.getElementById('champ-q')?.value.trim() !== q && document.activeElement?.id === 'champ-q') return;

  const res = chercher(index, q, { ...filtre, max: Infinity });
  if (!res.length) {
    zone.innerHTML = `<div class="vide"><h2>Aucune fiche trouvée</h2><p>${q ? `Rien ne contient « ${esc(q)} »` : 'Rien dans ce filtre'}` +
      `${filtre.type || filtre.theme ? ' avec ce filtre. Essayez « Tout »' : '. Essayez un mot plus court'}.</p></div>`;
    return;
  }
  zone.innerHTML = `<p class="compte">${pluriel(res.length, 'fiche', 'fiches')}${res.length > AFFICHES ? ` · les ${AFFICHES} plus récentes` : ''}</p>` +
    '<div class="liste-lignes">' + res.slice(0, AFFICHES).map((f) => ligneResultat(ctx, f, q)).join('') + '</div>';
}

function bulletins(index) {
  const jours = index.jours ?? [];
  if (!jours.length) return '';
  let h = '', mois = '';
  for (const j of jours) {
    const m = moisAnnee(j.date);
    if (m !== mois) {
      h += (mois ? '</div>' : '') + `<h2 class="section-titre mois">${esc(m)}</h2><div class="liste-lignes">`;
      mois = m;
    }
    const n = (j.nb ?? 0) + (j.recos ?? 0);
    h += `<article class="ligne"><a class="ligne-lien" href="${esc(adresse({ ecran: 'bulletin', date: j.date }))}">` +
      `<span class="meta">${esc(dateListe(j.date))} · ${n ? pluriel(n, 'fiche', 'fiches') : 'aucune fiche'}</span>` +
      `<span class="ligne-titre">${esc(j.titre ?? 'Bulletin')}</span></a></article>`;
  }
  return '<p class="compte">Sans recherche : tous les bulletins, du plus récent au plus ancien.</p>' + h + '</div>';
}

let minuterie = null;
export function brancher(ctx) {
  const champ = document.getElementById('champ-q');
  const form = document.getElementById('form-recherche');
  const filtreCourant = () => document.querySelector('[data-filtre][aria-pressed="true"]')?.dataset.filtre ?? '';
  const appliquer = () => ctx.aller({ ecran: 'recherche', q: champ.value, f: filtreCourant() }, { remplacer: true });
  champ.addEventListener('input', () => {
    document.getElementById('effacer-q').hidden = !champ.value;
    clearTimeout(minuterie);
    minuterie = setTimeout(appliquer, 220);
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(minuterie); appliquer(); champ.blur(); });
  document.getElementById('effacer-q').addEventListener('click', () => { champ.value = ''; appliquer(); champ.focus(); });
  document.querySelector('.filtres').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filtre]');
    if (!b) return;
    clearTimeout(minuterie);
    ctx.aller({ ecran: 'recherche', q: champ.value, f: b.dataset.filtre }, { remplacer: true });
  });
}
