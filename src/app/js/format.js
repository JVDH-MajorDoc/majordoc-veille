// Petits outils sans état, partagés par les gabarits et les écrans.

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** Les liens des fiches viennent de flux externes : on ne rend que http(s). */
export function lienSur(u) {
  return /^https?:\/\//i.test(String(u ?? '')) ? String(u) : null;
}

function parties(iso) {
  const p = String(iso ?? '').split('-').map(Number);
  if (p.length < 3 || p.some(Number.isNaN)) return null;
  return { a: p[0], m: p[1], j: p[2], jour: new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay() };
}

const majuscule = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** « Mercredi 2 décembre » */
export function dateTitre(iso) {
  const d = parties(iso);
  return d ? majuscule(`${JOURS[d.jour]} ${d.j === 1 ? '1er' : d.j} ${MOIS[d.m - 1]}`) : String(iso ?? '');
}

/** « 2 décembre 2026 » */
export function dateLongue(iso) {
  const d = parties(iso);
  return d ? `${d.j === 1 ? '1er' : d.j} ${MOIS[d.m - 1]} ${d.a}` : String(iso ?? '');
}

/** « 28 nov. » — l'année seulement si elle diffère de `reference`. */
export function dateCourte(iso, reference) {
  const d = parties(iso);
  if (!d) return String(iso ?? '');
  const ref = parties(reference);
  return `${d.j === 1 ? '1er' : d.j} ${MOIS_COURTS[d.m - 1]}` + (ref && ref.a !== d.a ? ` ${d.a}` : '');
}

/** « Mar. 1er déc. » pour les listes de bulletins. */
export function dateListe(iso) {
  const d = parties(iso);
  return d ? `${majuscule(JOURS[d.jour].slice(0, 3))}. ${d.j === 1 ? '1er' : d.j} ${MOIS_COURTS[d.m - 1]}` : String(iso ?? '');
}

export function moisAnnee(iso) {
  const d = parties(iso);
  return d ? `${majuscule(MOIS[d.m - 1])} ${d.a}` : '';
}

export function pluriel(n, un, plusieurs) {
  return `${n} ${n > 1 ? plusieurs : un}`;
}

export function sansAccents(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// « preuve » est féminin : on accorde à l'affichage.
const PREUVE = { 'Élevé': ['élevée', 4], 'Modéré': ['modérée', 3], 'Faible': ['faible', 2], 'Très faible': ['très faible', 1] };

/** Niveau de preuve : le mot et un rang sur 4 (jamais la couleur seule). */
export function preuve(niveau) {
  const p = PREUVE[niveau];
  return p ? { mot: `Preuve ${p[0]}`, rang: p[1] } : null;
}

/** Les mots d'une saisie, tels que la recherche les compare (cf. donnees.chercher). */
export function motsDe(saisie) {
  return sansAccents(saisie).split(/\s+/).filter((m) => m.length > 1);
}

// Chaque caractère du texte, sans accent, avec sa position d'origine : on
// cherche sur la forme simplifiée, on surligne sur le texte tel qu'il est écrit.
function carte(texte) {
  let norm = '';
  const pos = [];
  for (let i = 0; i < texte.length; i++) {
    for (const c of sansAccents(texte[i])) { norm += c; pos.push(i); }
  }
  return { norm, pos };
}

/** Le texte échappé, chaque mot cherché entouré de <mark>, accents ignorés. */
export function surligner(texte, saisie) {
  const t = String(texte ?? '');
  const mots = motsDe(saisie);
  if (!mots.length) return esc(t);
  const { norm, pos } = carte(t);
  const marque = new Array(t.length).fill(false);
  for (const m of mots) {
    for (let k = norm.indexOf(m); k >= 0; k = norm.indexOf(m, k + m.length)) {
      for (let j = k; j < k + m.length; j++) marque[pos[j]] = true;
    }
  }
  let h = '', ouvert = false;
  for (let i = 0; i < t.length; i++) {
    if (marque[i] !== ouvert) { h += marque[i] ? '<mark>' : '</mark>'; ouvert = marque[i]; }
    h += esc(t[i]);
  }
  return h + (ouvert ? '</mark>' : '');
}

/** Un passage d'environ `n` caractères autour du premier mot trouvé. */
export function extrait(texte, saisie, n = 160) {
  const t = String(texte ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  const { norm, pos } = carte(t);
  const premier = motsDe(saisie).map((m) => norm.indexOf(m)).filter((k) => k >= 0).sort((a, b) => a - b)[0];
  let debut = premier == null ? 0 : Math.max(0, pos[premier] - Math.round(n / 3));
  if (debut > 0) { const espace = t.indexOf(' ', debut); debut = espace > 0 && espace < debut + 20 ? espace + 1 : debut; }
  let fin = Math.min(t.length, debut + n);
  if (fin < t.length) { const espace = t.lastIndexOf(' ', fin); fin = espace > debut + n / 2 ? espace : fin; }
  return (debut > 0 ? '…' : '') + t.slice(debut, fin) + (fin < t.length ? '…' : '');
}
