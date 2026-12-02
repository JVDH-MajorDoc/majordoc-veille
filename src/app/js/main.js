// MajorDoc v2 — point d'entrée : routes, panneau de lecture, actions.
// Les écrans produisent du HTML ; ce fichier décide quoi afficher et réagit
// aux gestes. Un seul écouteur par type d'événement, posé une fois.

import { creerStore } from './store.js';
import { analyser, adresse, depuisRequete, lienPartage } from './routeur.js';
import { chargerSources, chargerIndex, chargerJour } from './donnees.js';
import { dateTitre, esc } from './format.js';
import { fiche as gabaritFiche, titreListe, ICONES, guideInstallation } from './gabarits.js';
import { ris, vancouver, nomFichier } from './biblio.js';
import { creerCoffre, proteger } from './coffre.js';
import * as N from './notifications.js';
import * as Bulletin from './ecrans/bulletin.js';
import * as Recherche from './ecrans/recherche.js';
import * as Gardes from './ecrans/gardes.js';
import * as Reglages from './ecrans/reglages.js';

const $ = (id) => document.getElementById(id);
const vue = $('vue'), defile = $('panneau-defile'), suite = $('panneau-suite'), position = $('panneau-position');
const boutonGarder = document.querySelector('[data-action="garder"]');
const boutonPartager = document.querySelector('[data-action="partager"]');
const AVIS_POSSIBLE = /^https?:$/.test(location.protocol) && 'fetch' in window;
const PARTAGE_POSSIBLE = !!(navigator.share || navigator.clipboard?.writeText);

const store = creerStore(globalThis.localStorage, creerCoffre());
const ctx = { store, aller, signaler, carteAccueil };

const lireCle = (cle) => { try { return localStorage.getItem(cle); } catch { return 'indisponible'; } };

/**
 * Une carte au plus sur l'accueil : d'abord, pour qui lisait l'ancienne
 * présentation, ce qui a changé ; ensuite, tant qu'elle n'a pas dit
 * « Plus tard », l'installation de l'application.
 */
function carteAccueil() {
  const habituee = store.etat.lus.size > 0 || store.gardes().length > 0;
  if (habituee && !lireCle('md.bienvenue')) {
    return '<section class="installation bienvenue" aria-labelledby="bienvenue-titre">' +
      '<h2 id="bienvenue-titre">MajorDoc change de présentation</h2>' +
      '<p>Les mêmes bulletins, rangés autrement : les priorités d’abord, une fiche à la fois, « Suivante » pour enchaîner. ' +
      'Vos fiches lues et gardées, vos réglages et l’alerte du matin ont suivi.</p>' +
      '<p>L’ancienne présentation reste ouverte quelque temps, depuis Réglages.</p>' +
      '<button type="button" class="bouton" data-action="bienvenue-vu">Compris</button>' +
      '</section>';
  }
  if (lireCle('md.installation') || !N.installationProposable()) return '';
  return guideInstallation({ ios: N.estIOS(), invite: N.inviteDisponible(), gardes: store.gardes().length, fermable: true });
}

let courant = { cle: null, prep: null, route: null };
let lecture = null;          // { x, liste, rang, mode, date }
let retourParHistorique = false;
let generation = 0;

/* ---------- navigation ---------- */

function aller(route, { remplacer = false } = {}) {
  const h = adresse(route);
  if (h === (location.hash || '#/')) return afficher();
  if (remplacer) location.replace(h); else location.hash = h;
}

function cleDe(route) {
  return route.ecran === 'bulletin' ? 'b:' + (route.date ?? '') : route.ecran;
}

async function afficher() {
  const route = analyser(location.hash);
  const precedente = courant.route;
  const jeton = ++generation;
  document.body.dataset.ecran = route.ecran;
  document.querySelectorAll('[data-onglet]').forEach((o) => {
    if (o.dataset.onglet === route.ecran) o.setAttribute('aria-current', 'page'); else o.removeAttribute('aria-current');
  });

  try {
    // « #/ » et « #/b/<dernier> » sont le même écran : la liste ne se redessine pas.
    if (route.ecran === 'bulletin' && !route.date) route.date = (await chargerIndex()).jours?.[0]?.date ?? null;
    const cle = cleDe(route);
    if (cle !== courant.cle) {
      let html, prep = null;
      if (route.ecran === 'bulletin') { prep = await Bulletin.preparer(ctx, route); html = Bulletin.rendre(ctx, prep, route); }
      else if (route.ecran === 'recherche') html = await Recherche.rendre(ctx, route);
      else if (route.ecran === 'gardes') html = Gardes.rendre(ctx, route);
      else html = await Reglages.rendre(ctx);
      if (jeton !== generation) return;
      vue.innerHTML = html;
      courant = { cle, prep, route };
      window.scrollTo(0, 0);
      if (route.ecran === 'recherche') { Recherche.brancher(ctx); await Recherche.actualiser(ctx, route); }
      if (route.ecran === 'reglages') Reglages.brancher(ctx);
      if (route.ecran === 'gardes') Gardes.brancher(ctx, () => lecture?.x?.id ?? null);
      retourParHistorique = false;
    } else {
      courant.route = route;
      if (route.ecran === 'recherche') await Recherche.actualiser(ctx, route);
      // Ouvrir une fiche depuis la liste : « Retour » peut revenir en arrière.
      if (precedente && !precedente.fiche && !precedente.fin && (route.fiche || route.fin)) retourParHistorique = true;
    }
    if (jeton !== generation) return;
    lirePanneau(route);
  } catch (e) {
    console.error(e);
    if (jeton !== generation) return;
    courant = { cle: null, prep: null, route };
    fermerPanneau();
    vue.innerHTML = '<div class="vide"><h2>Bulletin indisponible</h2>' +
      '<p>Les données n’ont pas pu être chargées. Vérifiez la connexion, puis réessayez.</p>' +
      '<button type="button" class="bouton" data-action="recharger">Réessayer</button></div>';
  }
}

function lirePanneau(route) {
  const p = courant.prep;
  if (route.ecran === 'bulletin' && p && !p.vide) {
    document.title = `${dateTitre(p.date)} — MajorDoc`;
    $('entete-titre').textContent = '';
    if (route.fiche) {
      const rang = p.ordre.tout.findIndex((x) => x.id === route.fiche);
      if (rang < 0) { signaler('Cette fiche n’est plus dans le bulletin'); return aller({ ecran: 'bulletin', date: route.date }, { remplacer: true }); }
      return ouvrirFiche({ liste: p.ordre.tout, rang, mode: 'bulletin', date: p.date, aSources: !!p.jour.aSources });
    }
    if (route.fin) return ouvrirFin(p);
  } else if (route.ecran === 'gardes') {
    document.title = 'Gardés — MajorDoc';
    if (route.fiche) {
      // « Suivante » suit le filtre affiché ; une fiche hors filtre reste lisible.
      let liste = Gardes.visibles(ctx);
      if (!liste.some((x) => x.id === route.fiche)) liste = Gardes.liste(ctx);
      const rang = liste.findIndex((x) => x.id === route.fiche);
      if (rang < 0) return aller({ ecran: 'gardes' }, { remplacer: true });
      return ouvrirFiche({ liste, rang, mode: 'gardes', date: liste[rang]._jour, aSources: !!liste[rang]._jour });
    }
  } else {
    document.title = (route.ecran === 'recherche' ? 'Rechercher' : route.ecran === 'reglages' ? 'Réglages' : 'MajorDoc') + ' — MajorDoc';
  }
  fermerPanneau();
}

/* ---------- panneau de lecture ---------- */

function lienDe(mode, date, id) {
  return mode === 'gardes' ? adresse({ ecran: 'gardes', fiche: id }) : adresse({ ecran: 'bulletin', date, fiche: id });
}

function ouvrirFiche({ liste, rang, mode, date, aSources }) {
  const x = liste[rang];
  const nouvelle = lecture?.x?.id !== x.id;
  lecture = { x, liste, rang, mode, date };
  // Ouvrir la fiche, c'est l'avoir lue : on ne demande pas de le dire.
  const dejaLue = store.estLu(x.id);
  store.marquerLu(x.id, true);

  defile.innerHTML = gabaritFiche(x, {
    avis: store.avis(x.id), avisPossible: AVIS_POSSIBLE, aSources, reference: date ?? x._jour, lue: true,
  });
  position.textContent = `${rang + 1} sur ${liste.length}`;
  const apres = liste[rang + 1];
  suite.innerHTML = apres
    ? `<small>Ensuite : ${esc(titreListe(apres))}</small><a class="bouton bouton-plein" href="${esc(lienDe(mode, apres._jour ?? date, apres.id))}" data-remplacer>Suivante ${ICONES.chevron}</a>`
    : mode === 'bulletin'
      ? `<small>Dernière fiche du bulletin</small><a class="bouton bouton-plein" href="${esc(adresse({ ecran: 'bulletin', date, fin: true }))}" data-remplacer>Terminer</a>`
      : '';
  boutonGarder.hidden = false;
  boutonPartager.hidden = !PARTAGE_POSSIBLE || !(x._jour ?? date);
  majBoutonGarder();
  if (!dejaLue) rafraichirElement(x.id);
  marquerActive(x.id);
  document.body.classList.add('avec-fiche');
  if (nouvelle) {
    defile.scrollTop = 0;
    defile.querySelector('.fiche-titre')?.focus({ preventScroll: true });
  }
}

function ouvrirFin(p) {
  lecture = null;
  defile.innerHTML = Bulletin.fin(ctx, p);
  defile.scrollTop = 0;
  position.textContent = '';
  suite.innerHTML = '';
  boutonGarder.hidden = boutonPartager.hidden = true;
  marquerActive(null);
  document.body.classList.add('avec-fiche');
  defile.querySelector('h2')?.focus({ preventScroll: true });
}

function fermerPanneau() {
  const avant = lecture?.x?.id;
  const etaitOuvert = document.body.classList.contains('avec-fiche');
  lecture = null;
  marquerActive(null);
  document.body.classList.remove('avec-fiche');
  // Le focus revient là où on était dans la liste.
  if (etaitOuvert && avant) vue.querySelector(`[data-id="${CSS.escape(avant)}"] a`)?.focus({ preventScroll: true });
}

function quitterFiche() {
  if (retourParHistorique) { retourParHistorique = false; history.back(); return; }
  const r = courant.route ?? {};
  aller(r.ecran === 'gardes' ? { ecran: 'gardes' } : { ecran: 'bulletin', date: r.date ?? null }, { remplacer: true });
}

const deuxColonnes = matchMedia('(min-width: 900px)');

function marquerActive(id) {
  vue.querySelectorAll('[aria-current="true"]').forEach((a) => a.removeAttribute('aria-current'));
  const a = id ? vue.querySelector(`[data-id="${CSS.escape(id)}"] > a`) : null;
  if (!a) return;
  a.setAttribute('aria-current', 'true');
  // En deux colonnes, la liste suit la lecture : la fiche ouverte reste en vue.
  if (deuxColonnes.matches) a.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function majBoutonGarder() {
  if (!lecture) return;
  const g = store.estGarde(lecture.x.id);
  boutonGarder.setAttribute('aria-pressed', String(g));
  boutonGarder.setAttribute('aria-label', g ? 'Retirer des gardés' : 'Garder');
}

/* ---------- l'état change : on ne redessine que ce qui en dépend ---------- */

function rafraichirElement(id) {
  const el = vue.querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (!el) return;
  const actif = lecture?.x?.id === id;
  const p = courant.prep;
  if (courant.route?.ecran === 'bulletin' && p?.ordre) {
    const x = p.ordre.tout.find((y) => y.id === id);
    if (x) el.outerHTML = Bulletin.element(ctx, p, x, actif);
    const prog = $('progression');
    if (prog) prog.outerHTML = Bulletin.progression(ctx, p);
  } else if (courant.route?.ecran === 'gardes') {
    const x = Gardes.liste(ctx).find((y) => y.id === id);
    if (x) el.outerHTML = Gardes.element(ctx, x, actif);
  }
}

store.ecouter((quoi) => {
  if (quoi === 'theme') {
    const t = store.etat.theme;
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  }
  if (quoi === 'taille') {
    const z = store.etat.taille;
    if (z === 'normale') delete document.documentElement.dataset.taille; else document.documentElement.dataset.taille = z;
  }
  if (quoi === 'suivis') courant.cle = courant.cle?.startsWith('b:') ? null : courant.cle;
});

/* ---------- actions ---------- */

function trouver(id) {
  if (lecture?.x?.id === id) return lecture.x;
  return courant.prep?.ordre?.tout.find((x) => x.id === id) ?? Gardes.liste(ctx).find((x) => x.id === id) ?? null;
}

function basculerGarde(x) {
  const garde = store.basculerGarde(x);
  // Première fiche gardée : on demande au navigateur de ne pas effacer le site.
  if (garde) proteger();
  signaler(garde ? 'Gardée. Retrouvez-la dans « Gardés ».' : 'Retirée des gardés');
  if (courant.route?.ecran === 'gardes' && !garde) {
    // La liste des gardés change de forme : on la redessine.
    courant.cle = null;
    if (lecture?.x?.id === x.id) return quitterFiche();
    return afficher();
  }
  rafraichirElement(x.id);
  majBoutonGarder();
}

async function partager() {
  if (!lecture) return;
  const { x } = lecture;
  const url = lienPartage(location.href, x._jour ?? lecture.date, x.id);
  const titre = x.titre_fr || x.titre_court || x.titre || 'MajorDoc';
  if (navigator.share) {
    try { await navigator.share({ title: titre, url }); } catch { /* partage annulé */ }
    return;
  }
  try { await navigator.clipboard.writeText(url); signaler('Lien copié'); } catch { signaler('Copie impossible sur cet appareil'); }
}

async function voter(bouton) {
  if (!lecture) return;
  const id = lecture.x.id;
  const avant = store.avis(id);
  const avis = avant === bouton.dataset.avis ? null : bouton.dataset.avis;
  const groupe = bouton.closest('.vote');
  const statut = groupe.querySelector('.vote-statut');
  groupe.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  try {
    const r = await fetch('../api/avis', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, avis, avant }),
    });
    if (!r.ok) throw new Error(String(r.status));
    store.noterAvis(id, avis);
    groupe.querySelectorAll('[data-avis]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.avis === avis)));
    statut.textContent = avis ? 'Merci : le tri des prochains jours en tiendra compte.' : 'Avis retiré.';
  } catch {
    statut.textContent = 'Avis non enregistré. Réessayez plus tard.';
  } finally {
    groupe.querySelectorAll('button').forEach((b) => { b.disabled = false; });
  }
}

document.addEventListener('click', (e) => {
  const remplacer = e.target.closest('a[data-remplacer]');
  if (remplacer && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    location.replace(remplacer.getAttribute('href'));
    return;
  }
  const garder = e.target.closest('[data-garder]');
  if (garder) { const x = trouver(garder.dataset.garder); if (x) basculerGarde(x); return; }
  const action = e.target.closest('[data-action]')?.dataset.action;
  if (action === 'fermer') return quitterFiche();
  if (action === 'garder' && lecture) return basculerGarde(lecture.x);
  if (action === 'partager') return partager();
  if (action === 'recharger') { courant.cle = null; return afficher(); }
  if (action === 'installer') return N.installer().then((ok) => { if (ok) document.querySelector('.installation')?.remove(); });
  if (action === 'installation-plus-tard') {
    try { localStorage.setItem('md.installation', 'plus-tard'); } catch { /* rien */ }
    document.querySelector('.vue .installation')?.remove();
    return signaler('Le guide reste dans Réglages');
  }
  if (action === 'bienvenue-vu') {
    try { localStorage.setItem('md.bienvenue', 'vu'); } catch { /* rien */ }
    document.querySelector('.vue .bienvenue')?.remove();
    return;
  }
  if (action === 'ris-fiche' && lecture) return exporter([lecture.x], titreListe(lecture.x));
  if (action === 'ris-gardes') return exporter(Gardes.liste(ctx), 'majordoc-gardes');
  if (action === 'citer' && lecture) return citer(lecture.x);
  if (action === 'imprimer') return window.print();
  const avis = e.target.closest('[data-avis]');
  if (avis) return voter(avis);
  const lu = e.target.closest('[data-lu]');
  if (lu && lecture) {
    const marquer = lu.dataset.lu === 'oui';
    store.marquerLu(lecture.x.id, marquer);
    lu.dataset.lu = marquer ? 'non' : 'oui';
    lu.textContent = marquer ? 'Remettre en « non lue »' : 'Marquer comme lue';
    rafraichirElement(lecture.x.id);
    signaler(marquer ? 'Marquée comme lue' : 'Remise en « non lue »');
  }
});

// Le résumé d'origine ne se télécharge qu'à la demande (cf. build.mjs).
defile.addEventListener('toggle', async (e) => {
  const d = e.target;
  if (!d.open || !d.dataset?.sources) return;
  const p = d.querySelector('.source-vo');
  if (p.dataset.etat !== 'vide') return;
  p.dataset.etat = 'charge';
  const sources = await chargerSources(d.dataset.sources);
  p.textContent = sources[d.dataset.id] || 'Le résumé d’origine n’est pas disponible pour cette fiche.';
}, true);

/** Fiche précédente (-1) ou suivante (+1), comme le glissé au téléphone. */
function voisine(sens) {
  if (!lecture) return false;
  const { liste, rang, mode, date } = lecture;
  if (sens > 0) {
    const lien = suite.querySelector('a[data-remplacer]');
    if (lien) location.replace(lien.getAttribute('href'));
    return !!lien;
  }
  if (rang <= 0) return false;
  const avant = liste[rang - 1];
  location.replace(lienDe(mode, avant._jour ?? date, avant.id));
  return true;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('avec-fiche')) quitterFiche();
  // Au clavier : j / → pour la suivante, k / ← pour la précédente.
  const saisie = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (lecture && !saisie && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
    const sens = { j: 1, ArrowRight: 1, k: -1, ArrowLeft: -1 }[e.key];
    if (sens && voisine(sens)) { e.preventDefault(); return; }
  }
  // « / » pour chercher, comme ailleurs sur le web (hors champ de saisie).
  if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) {
    e.preventDefault();
    if (courant.route?.ecran === 'recherche') $('champ-q')?.focus();
    else { aller({ ecran: 'recherche' }); setTimeout(() => $('champ-q')?.focus(), 150); }
  }
});

/* ---------- impression ---------- */

// Sur papier, tout se lit : les sections repliées s'ouvrent le temps d'imprimer.
let ouvertesPourImprimer = [];
window.addEventListener('beforeprint', () => {
  ouvertesPourImprimer = [...defile.querySelectorAll('details.replie:not([open]):not([data-sources])')];
  ouvertesPourImprimer.forEach((d) => { d.open = true; });
});
window.addEventListener('afterprint', () => {
  ouvertesPourImprimer.forEach((d) => { d.open = false; });
  ouvertesPourImprimer = [];
});

/* ---------- références bibliographiques ---------- */

async function exporter(fiches, base) {
  if (!fiches.length) return signaler('Aucune fiche à exporter');
  const nom = nomFichier(base);
  const fichier = new File([ris(fiches)], nom, { type: 'application/x-research-info-systems' });
  // Sur téléphone, la feuille de partage mène à Fichiers, Zotero ou la messagerie.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [fichier] })) {
    try { await navigator.share({ files: [fichier], title: nom }); } catch { /* partage annulé */ }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(fichier);
  a.download = nom;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  signaler(fiches.length > 1 ? `${fiches.length} références exportées` : 'Référence exportée');
}

async function citer(x) {
  const texte = vancouver(x);
  try { await navigator.clipboard.writeText(texte); signaler('Référence copiée'); return; } catch { /* repli ci-dessous */ }
  // Presse-papiers refusé : la référence s'affiche, prête à sélectionner.
  const zone = defile.querySelector('.references');
  let p = zone?.querySelector('.citation');
  if (zone && !p) { p = document.createElement('p'); p.className = 'citation'; zone.append(p); }
  if (!p) return;
  p.textContent = texte;
  getSelection()?.selectAllChildren(p);
  signaler('Référence affichée : sélectionnez-la pour la copier');
}

/* Glisser vers la gauche : fiche suivante ; vers la droite : précédente. */
let depart = null;
defile.addEventListener('touchstart', (e) => {
  const t = e.touches[0];
  // Les bords de l'écran appartiennent au système (retour arrière d'iOS).
  depart = e.touches.length === 1 && t.clientX > 24 && t.clientX < innerWidth - 24 ? { x: t.clientX, y: t.clientY, t: Date.now() } : null;
}, { passive: true });
defile.addEventListener('touchend', (e) => {
  if (!depart || !lecture) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - depart.x, dy = t.clientY - depart.y;
  const rapide = Date.now() - depart.t < 600;
  depart = null;
  if (!rapide || Math.abs(dx) < 70 || Math.abs(dx) < 2 * Math.abs(dy)) return;
  if (getSelection()?.toString()) return;
  voisine(dx < 0 ? 1 : -1);
}, { passive: true });

/* ---------- message éphémère ---------- */

let minuterieToast = null;
function signaler(texte) {
  const t = $('toast');
  t.textContent = texte;
  t.classList.add('visible');
  clearTimeout(minuterieToast);
  minuterieToast = setTimeout(() => t.classList.remove('visible'), 2600);
}

/* ---------- démarrage ---------- */

// Un lien partagé de l'ancienne version (?jour=…&article=…) ouvre la bonne fiche.
const ancienne = depuisRequete(location.search);
if (ancienne) history.replaceState(null, '', location.pathname + adresse(ancienne));

window.addEventListener('hashchange', afficher);
afficher().then(() => {
  horsLigne();
  // Les derniers bulletins, au calme : ils se liront sans réseau (cf. /sw.js).
  N.enregistrerTravailleur().then((reg) => {
    if (!reg) return;
    const plusTard = window.requestIdleCallback ?? ((f) => setTimeout(f, 3000));
    plusTard(() => chargerIndex().then((i) => (i.jours ?? []).slice(0, 7).forEach((j) => chargerJour(j.date).catch(() => {}))).catch(() => {}));
  });
});

/* ---------- hors ligne ---------- */

function horsLigne() {
  const b = $('hors-ligne');
  if (navigator.onLine !== false) { b.hidden = true; return; }
  const date = courant.prep?.date;
  b.textContent = 'Hors ligne' + (date ? ` · bulletin du ${dateTitre(date).toLowerCase()}` : '') + ' · les bulletins déjà ouverts restent lisibles';
  b.hidden = false;
}
window.addEventListener('online', horsLigne);
window.addEventListener('offline', horsLigne);
window.addEventListener('hashchange', () => setTimeout(horsLigne, 300));

// localStorage vidé (Safari, nouveau téléphone restauré…) : les gardés reviennent d'IndexedDB.
store.restaurerGardes().then((restaures) => {
  if (!restaures) return;
  signaler('Vos fiches gardées ont été restaurées');
  if (courant.route?.ecran === 'gardes') { courant.cle = null; afficher(); }
});
