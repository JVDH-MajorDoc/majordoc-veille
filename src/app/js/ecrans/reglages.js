// Réglages propres à cet appareil. Aucun champ libre : rien de ce qui est
// réglé ici ne concerne un patient.

import { esc, dateLongue, pluriel } from '../format.js';
import { chargerIndex, chargerJour } from '../donnees.js';
import { estProtege } from '../coffre.js';

const segments = (cle, valeur, options) => `<div class="segments" role="group">` +
  options.map(([v, mot]) => `<button type="button" data-regler="${cle}" data-valeur="${v}" aria-pressed="${v === valeur}">${mot}</button>`).join('') + '</div>';

export async function rendre(ctx) {
  const { etat } = ctx.store;
  let themes = [], index = null;
  try {
    index = await chargerIndex();
    const dernier = index.jours?.[0]?.date;
    if (dernier) themes = (await chargerJour(dernier)).themes ?? [];
  } catch { /* hors ligne : on règle le reste */ }
  const suivis = ctx.store.suivis();
  const nbGardes = ctx.store.gardes().length;
  const protege = await estProtege();

  return '<div id="reglages"><header class="ecran-tete"><h1 class="ecran-titre">Réglages</h1><p class="meta">Pour cet appareil</p></header>' +
    '<section class="reglage"><h2>Apparence</h2>' +
      segments('theme', etat.theme, [['auto', 'Automatique'], ['light', 'Clair'], ['dark', 'Sombre']]) + '</section>' +
    '<section class="reglage"><h2>Taille du texte</h2>' +
      segments('taille', etat.taille, [['petite', 'A−'], ['normale', 'A'], ['grande', 'A+'], ['tres-grande', 'A++']]) + '</section>' +
    (themes.length ? '<section class="reglage"><h2>Vos thèmes</h2>' +
      '<p>Les publications de ces thèmes passent avant le reste du bulletin. Rien n’est jamais masqué.</p>' +
      '<div class="interrupteurs">' + themes.map((t) => `<label class="interrupteur"><span>${esc(t)}</span>` +
        `<input type="checkbox" role="switch" data-suivi="${esc(t)}"${suivis.has(t) ? ' checked' : ''}></label>`).join('') +
      '</div></section>' : '') +
    '<section class="reglage"><h2>Alertes du matin</h2>' +
      '<p>Les notifications se règlent encore dans la version actuelle de MajorDoc : <a href="../">l’ouvrir</a>, puis « Alertes ».</p></section>' +
    '<section class="reglage"><h2>Mes données</h2>' +
      '<p>Fiches lues, gardées et réglages restent sur cet appareil : rien n’est envoyé, hormis les avis donnés sur les fiches.' +
      (protege === true ? ' Le navigateur s’est engagé à ne pas les effacer de lui-même.' : protege === false
        ? ' Sur iPhone, ajouter MajorDoc à l’écran d’accueil les protège de l’effacement automatique de Safari.' : '') + '</p>' +
      (nbGardes ? `<button type="button" class="bouton" data-action="ris-gardes">Exporter mes ${pluriel(nbGardes, 'fiche gardée', 'fiches gardées')} (RIS)</button>` : '') +
    '</section>' +
    '<section class="reglage"><h2>À propos</h2><div class="texte-apropos">' +
      `<p>Veille bibliographique${index?.specialite ? ' en ' + esc(index.specialite.toLowerCase()) : ''}, résumée en français à partir des résumés publiés et, quand il est libre, du texte intégral.</p>` +
      (index?.misAJour ? `<p>Dernière publication : ${esc(dateLongue(index.misAJour.slice(0, 10)))}.</p>` : '') +
      '<p>Les fiches sont rédigées automatiquement : elles orientent la lecture, elles ne remplacent pas la source.</p>' +
      '<p><a href="../">Revenir à la version actuelle</a></p>' +
    '</div></section></div>';
}

export function brancher(ctx) {
  const vue = document.getElementById('reglages');
  vue.addEventListener('click', (e) => {
    const b = e.target.closest('[data-regler]');
    if (!b) return;
    ctx.store.regler(b.dataset.regler, b.dataset.valeur);
    b.parentNode.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });
  vue.addEventListener('change', (e) => {
    const c = e.target.closest('[data-suivi]');
    if (c) ctx.store.basculerSuivi(c.dataset.suivi);
  });
}
