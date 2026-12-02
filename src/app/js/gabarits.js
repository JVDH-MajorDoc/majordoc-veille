// Un seul gabarit par objet, pour toutes les largeurs : la mise en page change
// par CSS, jamais par un second DOM. Toute donnée passe par esc().

import { esc, lienSur, dateCourte, preuve } from './format.js';
import { adresse } from './routeur.js';
import { vancouver } from './biblio.js';

export const ICONES = {
  bulletin: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>',
  loupe: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/></svg>',
  signet: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h10v17l-5-4-5 4z"/></svg>',
  reglages: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
  partager: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.5M8 7l4-4 4 4M7 10H5.5v10.5h13V10H17"/></svg>',
  coche: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
  retour: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
  alerte: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17v.2"/></svg>',
  externe: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5.5H4.5V6H10"/></svg>',
};

/** Le titre court pour les listes : sans la queue « : un essai randomisé… ». */
export function titreListe(x) {
  if (x._type === 'reco') return x.titre_court || x.titreOriginal || 'Recommandation';
  return x.titre_court || String(x.titre_fr || x.titre || 'Publication')
    .replace(/\s*:\s*(une?\s+)?(?:revue|méta-analyse|essai|étude|analyse)\b.*$/i, '');
}

function barresPreuve(niveau) {
  const p = preuve(niveau);
  if (!p) return '';
  const barres = [1, 2, 3, 4].map((i) => `<i${i <= p.rang ? ' class="pleine"' : ''}></i>`).join('');
  return `<span class="preuve"><span class="preuve-barres" aria-hidden="true">${barres}</span>${esc(p.mot)}</span>`;
}

function metaCarte(x, reference) {
  return x._type === 'reco'
    ? [x.organisme, x.type || 'Recommandation', x.date ? dateCourte(x.date, reference) : ''].filter(Boolean).join(' · ')
    : [x.theme, x.typeEtude].filter(Boolean).join(' · ');
}

function signet(x, garde) {
  return `<button type="button" class="signet" data-garder="${esc(x.id)}" aria-pressed="${garde}"` +
    ` aria-label="${garde ? 'Retirer des gardés' : 'Garder'} : ${esc(titreListe(x))}">${ICONES.signet}</button>`;
}

/** Carte riche : recommandations et priorités. */
export function carte(x, { lue, garde, lien, reference, active = false }) {
  const reco = x._type === 'reco';
  const apercu = reco ? (x.ce_qui_change ? 'Ce qui change : ' + x.ce_qui_change : x.accroche) : (x.apercu || x.accroche);
  return `<article class="carte${reco ? ' carte-reco' : ''}${lue ? ' est-lue' : ''}" data-id="${esc(x.id)}">` +
    `<a class="carte-lien" href="${esc(lien)}"${active ? ' aria-current="true"' : ''}>` +
      `<span class="meta">${lue ? `<span class="lu">${ICONES.coche}<span class="sr">Lue · </span></span>` : ''}${esc(metaCarte(x, reference))}</span>` +
      `<span class="carte-titre">${esc(titreListe(x))}</span>` +
      (apercu && !lue ? `<span class="apercu">${esc(apercu)}</span>` : '') +
      (!reco && !lue && (x.niveau_preuve || x.journalAbrege) ? `<span class="pied-carte">${barresPreuve(x.niveau_preuve)}` +
        `${x.journalAbrege ? `<span class="revue">${esc(x.journalAbrege)}</span>` : ''}</span>` : '') +
    `</a>${signet(x, garde)}</article>`;
}

/** Ligne compacte : le reste du bulletin. */
export function ligne(x, { lue, garde, lien, reference, sousTitre = null, active = false }) {
  return `<article class="ligne${lue ? ' est-lue' : ''}" data-id="${esc(x.id)}">` +
    `<a class="ligne-lien" href="${esc(lien)}"${active ? ' aria-current="true"' : ''}>` +
      `<span class="meta">${lue ? `<span class="lu">${ICONES.coche}<span class="sr">Lue · </span></span>` : ''}${esc(sousTitre ?? metaCarte(x, reference))}</span>` +
      `<span class="ligne-titre">${esc(titreListe(x))}</span>` +
    `</a>${signet(x, garde)}</article>`;
}

function section(titre, texte, classe = '') {
  return texte ? `<section class="bloc ${classe}"><h3>${titre}</h3><p>${esc(texte)}</p></section>` : '';
}
function replie(titre, contenu, attrs = '') {
  return contenu ? `<details class="replie"${attrs}><summary>${titre}</summary><div class="replie-corps">${contenu}</div></details>` : '';
}
const para = (t) => (t ? `<p>${esc(t)}</p>` : '');

export function alerteChiffres(x) {
  const absents = x?.verif?.absents ?? [];
  if (!absents.length) return '';
  return `<p class="alerte alerte-signal">${ICONES.alerte}<span>` +
    `${absents.length > 1 ? `${absents.length} chiffres sont absents` : 'Un chiffre est absent'} ` +
    `${x.texteLu ? 'du texte de l’article' : 'du résumé d’origine'} : <b>${esc(absents.join(', '))}</b>. ` +
    'À vérifier dans l’article avant de les citer.</span></p>';
}

function resumeOrigine(x, aSources) {
  return aSources
    ? replie('Résumé d’origine (anglais)', '<p class="source-vo" data-etat="vide">Chargement…</p>',
      ` data-sources="${esc(x._jour)}" data-id="${esc(x.id)}"`)
    : '';
}

function vote(x, avis, possible) {
  if (!possible) return '';
  return '<section class="vote" aria-labelledby="vote-titre"><p id="vote-titre">Cette fiche vous a-t-elle servi ?</p>' +
    '<div class="vote-choix" role="group" aria-labelledby="vote-titre">' +
    `<button type="button" data-avis="utile" aria-pressed="${avis === 'utile'}">Oui, utile</button>` +
    `<button type="button" data-avis="hors_sujet" aria-pressed="${avis === 'hors_sujet'}">Pas pour moi</button>` +
    '</div><p class="vote-statut" role="status"></p></section>';
}

function corpsArticle(x, aSources, reference) {
  const doi = lienSur(x.liens?.doi), pubmed = lienSur(x.liens?.pubmed), epmc = lienSur(x.liens?.europepmc);
  const article = doi || lienSur(x.lien) || epmc || pubmed;
  const meta = [x.journal || x.journalAbrege, x.date ? dateCourte(x.date, reference) : ''].filter(Boolean).join(' · ');
  const marques = [x.accesLibre ? 'Accès libre' : '', x.texteLu ? 'Article lu en entier' : ''].filter(Boolean);
  return `<p class="etiquette">${esc([x.theme, x.typeEtude].filter(Boolean).join(' · '))}</p>` +
    `<h2 class="fiche-titre" tabindex="-1">${esc(x.titre_fr || x.titre)}</h2>` +
    `<p class="fiche-meta">${esc(meta)}</p>` +
    `<p class="fiche-marques">${barresPreuve(x.niveau_preuve)}${marques.map((m) => `<span class="marque-etat">${esc(m)}</span>`).join('')}</p>` +
    alerteChiffres(x) +
    `<section class="bloc essentiel"><h3>À retenir</h3>${para(x.resume_etude || x.accroche)}` +
      `${!x.resume_etude && x.resultats ? para(x.resultats) : ''}</section>` +
    section('Pour la pratique', x.pour_la_pratique) +
    section('La limite à retenir', x.limites) +
    replie('Méthode', para(x.methode)) +
    replie('Résultats détaillés', x.resume_etude ? para(x.resultats) : '') +
    replie('Contexte et conclusion', para(x.contexte) + para(x.conclusion)) +
    resumeOrigine(x, aSources) +
    `<p class="liens">${article ? `<a href="${esc(article)}" target="_blank" rel="noopener">Lire l’article ${ICONES.externe}</a>` : ''}` +
      `${pubmed && pubmed !== article ? `<a href="${esc(pubmed)}" target="_blank" rel="noopener">PubMed ${ICONES.externe}</a>` : ''}</p>`;
}

/** Une recommandation n'est pas un essai : ce qui compte, c'est ce qu'elle change. */
function corpsReco(x, aSources, reference) {
  const reserve = x.certitude && x.certitude !== 'Texte complet lu'
    ? `<p class="alerte alerte-signal">${ICONES.alerte}<span>Fiche établie à partir du ` +
      `${x.certitude === 'Titre seul' ? 'seul intitulé' : 'résumé publié'} : se reporter au texte de référence avant toute application.</span></p>`
    : '';
  const points = (x.points_cles ?? []).length
    ? `<section class="bloc"><h3>Points clés</h3><ul class="points">${x.points_cles.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></section>` : '';
  const lien = lienSur(x.lien);
  return `<p class="etiquette">${esc([x.organisme, x.type || 'Recommandation', x.theme].filter(Boolean).join(' · '))}</p>` +
    `<h2 class="fiche-titre" tabindex="-1">${esc(x.titre_court || x.titreOriginal)}</h2>` +
    `<p class="fiche-meta">${esc(x.date ? 'Publiée le ' + dateCourte(x.date, reference) : '')}</p>` +
    reserve + alerteChiffres(x) +
    `<section class="bloc essentiel"><h3>Ce qui change</h3>${para(x.ce_qui_change || x.accroche)}</section>` +
    points +
    section('Pour la pratique', x.pour_la_pratique) +
    section('À qui ça s’applique', x.population) +
    replie('En bref', x.ce_qui_change ? para(x.accroche) : '') +
    replie('Intitulé officiel', x.titreOriginal && x.titreOriginal !== x.titre_court ? para(x.titreOriginal) : '') +
    resumeOrigine(x, aSources) +
    `<p class="liens">${lien ? `<a href="${esc(lien)}" target="_blank" rel="noopener">Texte de référence ${ICONES.externe}</a>` : ''}</p>`;
}

export function fiche(x, { avis, avisPossible, aSources, reference, lue }) {
  const corps = x._type === 'reco' ? corpsReco(x, aSources, reference) : corpsArticle(x, aSources, reference);
  return `<article class="fiche" data-id="${esc(x.id)}">${corps}` +
    '<div class="references" role="group" aria-label="Référence bibliographique">' +
      '<button type="button" class="lien-discret" data-action="citer">Copier la référence</button>' +
      '<button type="button" class="lien-discret" data-action="ris-fiche">Exporter pour Zotero (RIS)</button>' +
      '<button type="button" class="lien-discret" data-action="imprimer">Imprimer</button>' +
    '</div>' +
    // Sur papier, la référence complète remplace les boutons.
    `<p class="reference-papier">${esc(vancouver(x))}</p>` +
    vote(x, avis, avisPossible) +
    `<p class="fiche-pied">Fiche rédigée automatiquement à partir ${x.texteLu ? 'du texte de l’article' : 'du résumé publié'}. ` +
    'Elle ne remplace pas la lecture de la source.</p>' +
    `<button type="button" class="lien-discret" data-lu="${lue ? 'non' : 'oui'}">${lue ? 'Remettre en « non lue »' : 'Marquer comme lue'}</button>` +
    '</article>';
}

/** La synthèse du lundi : ce qu'il faut avoir vu de la semaine. */
export function synthese(s) {
  if (!s?.articles?.length) return '';
  return `<section class="synthese" aria-labelledby="synthese-titre"><p class="etiquette">La semaine en ${s.articles.length} lecture${s.articles.length > 1 ? 's' : ''}</p>` +
    `<h2 id="synthese-titre">${esc(s.titre)}</h2><ol>` +
    s.articles.map((a) => {
      const interne = a.id && a.jour;
      const externe = !interne && lienSur(a.lien);
      const titre = interne ? `<a href="${esc(adresse({ ecran: 'bulletin', date: a.jour, fiche: a.id }))}">${esc(a.titre)}</a>`
        : externe ? `<a href="${esc(externe)}" target="_blank" rel="noopener">${esc(a.titre)}</a>` : esc(a.titre);
      return `<li><b>${titre}</b><span>${esc(a.pourquoi)}</span><small>${esc([a.source, dateCourte(a.jour)].filter(Boolean).join(' · '))}</small></li>`;
    }).join('') + '</ol></section>';
}

/** Le parcours d'installation : trois étapes sur iPhone, un bouton ailleurs. */
export function guideInstallation({ ios, invite, gardes = 0, fermable = false }) {
  if (!ios && !invite) return '';
  const corps = ios
    ? '<ol class="etapes">' +
        `<li><span class="etape-num">1</span><span>Dans Safari, touchez <b>Partager</b> ${ICONES.partager} (parfois sous « ··· »).</span></li>` +
        '<li><span class="etape-num">2</span><span>Choisissez <b>Sur l’écran d’accueil</b>, puis <b>Ajouter</b>.</span></li>' +
        '<li><span class="etape-num">3</span><span>Ouvrez MajorDoc depuis sa nouvelle icône.</span></li>' +
      '</ol>' +
      (gardes ? `<p class="note">L’icône a sa propre mémoire : vos ${gardes > 1 ? `${gardes} fiches gardées` : 'fiches gardées'} ici ne la suivront pas. ` +
        'Exportez-les d’abord depuis « Gardés » si vous y tenez.</p>' : '')
    : '<button type="button" class="bouton bouton-plein" data-action="installer">Installer MajorDoc</button>';
  return `<section class="installation" aria-labelledby="installation-titre">` +
    `<h2 id="installation-titre">Installer MajorDoc sur ${ios ? 'l’iPhone' : 'cet appareil'}</h2>` +
    '<p>Une icône sur l’écran d’accueil, l’ouverture en plein écran, la lecture sans réseau et l’alerte quand le bulletin est prêt.</p>' +
    corps +
    (fermable ? '<button type="button" class="lien-discret" data-action="installation-plus-tard">Plus tard</button>' : '') +
    '</section>';
}
