// L'écran du bulletin : ce qui compte d'abord, dans l'ordre où on le lit.

import { esc, dateTitre, dateListe, pluriel } from '../format.js';
import { adresse } from '../routeur.js';
import { chargerIndex, chargerJour, ordreDuJour, peremption } from '../donnees.js';
import { carte, ligne, synthese, ICONES } from '../gabarits.js';

/** Ce que l'écran a rendu : de quoi rafraîchir une fiche sans tout redessiner. */
export async function preparer(ctx, route) {
  const index = await chargerIndex();
  const jours = index.jours ?? [];
  const date = route.date ?? jours[0]?.date;
  if (!date) return { vide: true, index };
  const jour = await chargerJour(date);
  const ordre = ordreDuJour(jour, ctx.store.suivis());
  const rang = jours.findIndex((j) => j.date === date);
  return {
    index, jour, date, ordre,
    plusRecente: jours[0]?.date,
    precedent: rang >= 0 ? jours[rang + 1] ?? null : null,
    suivant: rang > 0 ? jours[rang - 1] : null,
  };
}

const lienFiche = (date, id) => adresse({ ecran: 'bulletin', date, fiche: id });

export function element(ctx, p, x, active) {
  const opts = { lue: ctx.store.estLu(x.id), garde: ctx.store.estGarde(x.id), lien: lienFiche(p.date, x.id), reference: p.date, active };
  return p.riches.has(x.id) ? carte(x, opts) : ligne(x, opts);
}

export function progression(ctx, p) {
  const total = p.ordre.tout.length;
  const lues = p.ordre.tout.filter((x) => ctx.store.estLu(x.id)).length;
  const texte = lues === 0 ? `${pluriel(total, 'fiche', 'fiches')} à lire`
    : lues === total ? 'Tout est lu. À demain.'
    : `${lues} sur ${total} lue${lues > 1 ? 's' : ''}`;
  return `<div class="progression" id="progression"><div class="progression-jauge" aria-hidden="true"><i style="width:${total ? Math.round((lues / total) * 100) : 0}%"></i></div>` +
    `<p>${esc(texte)}</p></div>`;
}

function alertes(p) {
  let h = '';
  const vieux = peremption(p.jour, p.plusRecente);
  if (vieux) {
    h += `<p class="alerte alerte-critique">${ICONES.alerte}<span><b>Cette veille date de ${vieux.jours >= 1 ? pluriel(vieux.jours, 'jour', 'jours') : Math.round(vieux.heures) + ' heures'}.</b> ` +
      'La génération automatique n’a pas tourné depuis : les articles parus entre-temps ne sont pas ici.</span></p>';
  }
  const a = p.jour.anomalie;
  if (a?.habituel) {
    const fr = (n) => Number(n).toLocaleString('fr-FR');
    h += `<p class="alerte alerte-signal">${ICONES.alerte}<span><b>Sources anormalement pauvres ce jour-là.</b> ` +
      `PubMed et Europe PMC n’ont livré que ${fr(a.volume)} article${a.volume > 1 ? 's' : ''} contre ${fr(a.habituel)} d’habitude. ` +
      'Les veilles suivantes rattrapent d’elles-mêmes ce qui manque.</span></p>';
  }
  return h;
}

function edito(e) {
  if (!e?.titre && !(e?.points ?? []).length) return '';
  const points = e.points ?? [];
  const li = (t) => `<li>${esc(t)}</li>`;
  return '<section class="edito" aria-labelledby="edito-titre">' +
    `<h2 id="edito-titre">${esc(e.titre ?? 'L’essentiel du jour')}</h2>` +
    `<ul>${points.slice(0, 3).map(li).join('')}</ul>` +
    (points.length > 3 ? `<details><summary>Voir ${pluriel(points.length - 3, 'autre point', 'autres points')}</summary><ul>${points.slice(3).map(li).join('')}</ul></details>` : '') +
    (e.a_lire_en_priorite ? `<p class="priorite"><b>Si vous ne lisez qu’une fiche :</b> ${esc(e.a_lire_en_priorite)}</p>` : '') +
    '</section>';
}

function groupe(ctx, p, titre, liste, { riche = false, note = '' } = {}) {
  if (!liste.length) return '';
  if (riche) liste.forEach((x) => p.riches.add(x.id));
  const corps = liste.map((x) => element(ctx, p, x, x.id === p.active)).join('');
  return `<h2 class="section-titre">${esc(titre)}<small>${liste.length}</small></h2>` +
    (note ? `<p class="meta" style="margin:-4px 0 12px">${note}</p>` : '') +
    (riche ? `<div class="pile">${corps}</div>` : `<div class="liste-lignes">${corps}</div>`);
}

export function rendre(ctx, p, route) {
  if (p.vide) {
    return '<div class="vide"><h2>Aucun bulletin pour l’instant</h2><p>Le premier sera publié après la prochaine veille automatique.</p></div>';
  }
  const { jour, ordre, date } = p;
  p.riches = new Set();
  p.active = route.fiche ?? null;
  const recente = date === p.plusRecente;
  const compte = [ordre.recos.length ? pluriel(ordre.recos.length, 'recommandation', 'recommandations') : '',
    pluriel(ordre.tout.length - ordre.recos.length, 'publication', 'publications')].filter(Boolean).join(' · ');

  let h = '<header class="ecran-tete">' +
    `<p class="etiquette">${recente ? 'Bulletin du jour' : 'Ancien bulletin'}</p>` +
    `<h1 class="ecran-titre">${esc(dateTitre(date))}</h1>` +
    `<p class="meta">${esc(compte)}${!recente && p.plusRecente ? ` · <a href="#/">Revenir au dernier</a>` : ''}</p>` +
    (ordre.tout.length ? progression(ctx, p) : '') +
    '</header>';

  h += alertes(p);
  if (recente) h += ctx.carteInstallation?.() ?? '';

  if (!ordre.tout.length) {
    const t = jour.tri;
    h += '<div class="vide"><h2>Rien de neuf ce jour-là</h2>' +
      `<p>${t ? `Le tri a relu ${pluriel(t.candidats, 'article', 'articles')} sans en retenir pour la pratique.` : 'Aucune publication retenue.'}</p></div>`;
  } else {
    const pile = [synthese(jour.synthese), edito(jour.edito)].filter(Boolean);
    if (pile.length) h += `<div class="pile">${pile.join('')}</div>`;
    const suivis = ctx.store.suivis();
    h += groupe(ctx, p, 'Recommandations', ordre.recos, { riche: true });
    h += groupe(ctx, p, 'À lire en priorité', ordre.priorites, { riche: true });
    h += groupe(ctx, p, 'Vos thèmes', ordre.vosThemes);
    h += groupe(ctx, p, ordre.priorites.length || ordre.recos.length || ordre.vosThemes.length ? 'Le reste du bulletin' : 'Publications', ordre.autres, {
      note: !suivis.size && ordre.autres.length > 4 ? 'Vos thèmes peuvent passer en premier : <a href="#/reglages">les choisir</a>.' : '',
    });
  }

  if (p.precedent || p.suivant) {
    h += '<nav class="fin-actions" style="margin-top:32px" aria-label="Autres bulletins">' +
      (p.precedent ? `<a class="bouton" href="${adresse({ ecran: 'bulletin', date: p.precedent.date })}">${ICONES.retour}${esc(dateListe(p.precedent.date))}</a>` : '') +
      (p.suivant ? `<a class="bouton" href="${adresse({ ecran: 'bulletin', date: p.suivant.date })}">${esc(dateListe(p.suivant.date))}${ICONES.chevron}</a>` : '') +
      '</nav>';
  }
  return h;
}

/** Après la dernière fiche : ce qui reste, et où aller ensuite. */
export function fin(ctx, p) {
  const total = p.ordre.tout.length;
  const restantes = p.ordre.tout.filter((x) => !ctx.store.estLu(x.id));
  const garde = p.ordre.tout.filter((x) => ctx.store.estGarde(x.id)).length;
  return '<section class="fin" aria-labelledby="fin-titre">' +
    `<span class="coche-ronde">${ICONES.coche}</span>` +
    `<h2 id="fin-titre" tabindex="-1">${restantes.length ? 'Fin du bulletin' : 'Bulletin terminé'}</h2>` +
    `<p>${restantes.length ? `${pluriel(restantes.length, 'fiche reste', 'fiches restent')} non lue${restantes.length > 1 ? 's' : ''} sur ${total}.`
      : `Vous avez parcouru les ${pluriel(total, 'fiche', 'fiches')} du ${esc(dateTitre(p.date).toLowerCase())}.`}` +
    `${garde ? ` ${pluriel(garde, 'fiche gardée', 'fiches gardées')} pour plus tard.` : ''}</p>` +
    '<div class="fin-actions">' +
      (restantes.length ? `<a class="bouton bouton-plein" href="${lienFiche(p.date, restantes[0].id)}" data-remplacer>Lire la première non lue</a>` : '') +
      `<a class="bouton" href="${adresse({ ecran: 'bulletin', date: p.date === p.plusRecente ? null : p.date })}">Revenir au bulletin</a>` +
      (p.precedent ? `<a class="bouton" href="${adresse({ ecran: 'bulletin', date: p.precedent.date })}">Bulletin précédent</a>` : '') +
    '</div></section>';
}
