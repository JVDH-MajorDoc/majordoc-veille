// Rechercher dans tous les bulletins, ou les parcourir par date.
// Le champ n'est dessiné qu'une fois : chaque frappe ne remplace que les résultats.

import { esc, dateListe, dateCourte, moisAnnee, pluriel } from '../format.js';
import { adresse } from '../routeur.js';
import { chargerIndex, chargerRecherche, chercher } from '../donnees.js';
import { ICONES } from '../gabarits.js';

let filtre = null;   // 'r' = recommandations seulement

export function rendre(ctx, route) {
  return '<header class="ecran-tete"><h1 class="ecran-titre">Rechercher</h1></header>' +
    '<form class="champ-recherche" role="search" id="form-recherche">' + ICONES.loupe +
    `<label class="sr" for="champ-q">Rechercher dans les bulletins</label>` +
    `<input id="champ-q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Un sujet, un médicament, une revue" value="${esc(route.q)}">` +
    '</form>' +
    '<div class="filtres" role="group" aria-label="Filtrer">' +
      `<button type="button" class="puce" data-filtre="" aria-pressed="${!filtre}">Tout</button>` +
      `<button type="button" class="puce" data-filtre="r" aria-pressed="${filtre === 'r'}">Recommandations</button>` +
    '</div>' +
    '<div id="resultats" aria-live="polite"></div>';
}

export async function actualiser(ctx, route) {
  const zone = document.getElementById('resultats');
  if (!zone) return;
  const q = route.q.trim();
  if (!q && !filtre) {
    zone.innerHTML = bulletins(await chargerIndex());
    return;
  }
  let index;
  try { index = await chargerRecherche(); } catch {
    zone.innerHTML = '<div class="vide"><h2>Recherche indisponible</h2><p>L’index n’a pas pu être chargé. Réessayez dans un instant.</p></div>';
    return;
  }
  const res = chercher(index, q, { type: filtre, max: 80 });
  if (!res.length) {
    zone.innerHTML = `<div class="vide"><h2>Aucun résultat</h2><p>Rien ne contient ${q ? `« ${esc(q)} »` : 'ce filtre'}. Essayez un mot plus court ou sans accent.</p></div>`;
    return;
  }
  zone.innerHTML = `<h2 class="section-titre">Résultats<small>${res.length >= 80 ? '80 premiers' : res.length}</small></h2>` +
    '<div class="liste-lignes">' + res.map((f) => {
      const lue = ctx.store.estLu(f.id);
      const meta = [dateCourte(f.d, new Date().toISOString().slice(0, 10)), f.t === 'r' ? 'Recommandation' : '', f.th, f.so].filter(Boolean).join(' · ');
      return `<article class="ligne${lue ? ' est-lue' : ''}"><a class="ligne-lien" href="${esc(adresse({ ecran: 'bulletin', date: f.d, fiche: f.id }))}">` +
        `<span class="meta">${lue ? `<span class="lu">${ICONES.coche}<span class="sr">Lue · </span></span>` : ''}${esc(meta)}</span>` +
        `<span class="ligne-titre">${esc(f.ti)}</span></a></article>`;
    }).join('') + '</div>';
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
  return '<p class="meta" style="margin-top:16px">Ou parcourez les bulletins par date.</p>' + h + '</div>';
}

let minuterie = null;
export function brancher(ctx) {
  const champ = document.getElementById('champ-q');
  const form = document.getElementById('form-recherche');
  const appliquer = () => ctx.aller({ ecran: 'recherche', q: champ.value }, { remplacer: true });
  champ.addEventListener('input', () => { clearTimeout(minuterie); minuterie = setTimeout(appliquer, 220); });
  form.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(minuterie); appliquer(); champ.blur(); });
  document.querySelector('.filtres').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filtre]');
    if (!b) return;
    filtre = b.dataset.filtre || null;
    document.querySelectorAll('[data-filtre]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    actualiser(ctx, { q: champ.value });
  });
}
