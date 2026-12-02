// Les fiches gardées sur cet appareil. Elles sont stockées entières (et
// doublées dans IndexedDB, cf. coffre.js) : on les relit même quand leur
// bulletin est ancien.

import { esc, dateCourte, pluriel } from '../format.js';
import { adresse } from '../routeur.js';
import { ligne } from '../gabarits.js';

let theme = '';   // filtre courant ; '' = toutes

export function liste(ctx) {
  return ctx.store.gardes().map((g) => ({ ...g, _type: g._type ?? (g.organisme && !g.journal ? 'reco' : 'article') }));
}

/** Les fiches affichées, filtre compris : c'est aussi l'ordre de « Suivante ». */
export function visibles(ctx) {
  const l = liste(ctx);
  return theme && l.some((x) => x.theme === theme) ? l.filter((x) => x.theme === theme) : l;
}

export function element(ctx, x, active) {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const sous = [x._gardeLe ? 'Gardée le ' + dateCourte(x._gardeLe, aujourdhui) : x._jour ? 'Bulletin du ' + dateCourte(x._jour, aujourdhui) : '',
    x._type === 'reco' ? x.organisme || 'Recommandation' : x.journalAbrege || x.journal || x.theme].filter(Boolean).join(' · ');
  return ligne(x, { lue: ctx.store.estLu(x.id), garde: true, lien: adresse({ ecran: 'gardes', fiche: x.id }), reference: aujourdhui, sousTitre: sous, active });
}

function corps(ctx, actif) {
  return visibles(ctx).map((x) => element(ctx, x, x.id === actif)).join('');
}

export function rendre(ctx, route) {
  const l = liste(ctx);
  const tete = '<header class="ecran-tete"><div class="tete-ligne"><h1 class="ecran-titre">Gardés</h1>' +
    (l.length ? `<button type="button" class="bouton bouton-petit" data-action="ris-gardes">Exporter</button>` : '') + '</div>' +
    `<p class="meta">${l.length ? `${pluriel(l.length, 'fiche', 'fiches')} sur cet appareil` : 'Sur cet appareil'}</p></header>`;
  if (!l.length) {
    return tete + '<div class="vide"><h2>Rien de gardé pour l’instant</h2>' +
      '<p>Touchez le signet d’une fiche pour la retrouver ici, même quand son bulletin sera ancien.</p></div>';
  }
  const presents = [...new Set(l.map((x) => x.theme).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  if (theme && !presents.includes(theme)) theme = '';
  const puces = presents.length > 1
    ? '<div class="filtres" role="group" aria-label="Filtrer les gardés" id="filtres-gardes">' +
      [['', 'Toutes'], ...presents.map((t) => [t, t])].map(([v, mot]) =>
        `<button type="button" class="puce" data-theme-garde="${esc(v)}" aria-pressed="${v === theme}">${esc(mot)}</button>`).join('') + '</div>'
    : '';
  return tete + puces + `<div class="liste-lignes" id="liste-gardes">${corps(ctx, route.fiche)}</div>` +
    '<p class="compte">Exporter produit un fichier RIS, à ouvrir avec Zotero, EndNote ou Mendeley.</p>';
}

export function brancher(ctx, actif = () => null) {
  document.getElementById('filtres-gardes')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-garde]');
    if (!b) return;
    theme = b.dataset.themeGarde;
    document.querySelectorAll('[data-theme-garde]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    document.getElementById('liste-gardes').innerHTML = corps(ctx, actif());
  });
}
