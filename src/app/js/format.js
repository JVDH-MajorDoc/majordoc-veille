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
