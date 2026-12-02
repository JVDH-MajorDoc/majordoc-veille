// Les fiches gardées sur cet appareil. Elles sont stockées entières : on les
// relit même quand leur bulletin n'est plus chargé.

import { dateCourte, pluriel } from '../format.js';
import { adresse } from '../routeur.js';
import { ligne } from '../gabarits.js';

export function liste(ctx) {
  return ctx.store.gardes().map((g) => ({ ...g, _type: g._type ?? (g.organisme && !g.journal ? 'reco' : 'article') }));
}

export function element(ctx, x, active) {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const sous = [x._jour ? 'Bulletin du ' + dateCourte(x._jour, aujourdhui) : '', x._type === 'reco' ? 'Recommandation' : x.theme].filter(Boolean).join(' · ');
  return ligne(x, { lue: ctx.store.estLu(x.id), garde: true, lien: adresse({ ecran: 'gardes', fiche: x.id }), reference: aujourdhui, sousTitre: sous, active });
}

export function rendre(ctx, route) {
  const l = liste(ctx);
  const tete = '<header class="ecran-tete"><h1 class="ecran-titre">Gardés</h1>' +
    `<p class="meta">${l.length ? `${pluriel(l.length, 'fiche', 'fiches')} sur cet appareil` : 'Sur cet appareil'}</p></header>`;
  if (!l.length) {
    return tete + '<div class="vide"><h2>Rien de gardé pour l’instant</h2>' +
      '<p>Touchez le signet d’une fiche pour la retrouver ici, même quand son bulletin sera ancien.</p></div>';
  }
  return tete + `<div class="liste-lignes">${l.map((x) => element(ctx, x, x.id === route.fiche)).join('')}</div>`;
}

