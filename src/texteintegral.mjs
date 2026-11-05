// MajorDoc — lire l'article entier quand il est en accès libre.
//
// Une fiche ne peut pas être meilleure que ce que le rédacteur a lu. L'abstract
// suffit pour les résultats principaux, mais les limites, les critères
// d'inclusion et les analyses de sous-groupes sont dans l'article. Quand PubMed
// Central en publie le texte, on le donne au rédacteur.
//
// Jamais bloquant : sans texte disponible, ou si le NCBI ne répond pas, la fiche
// se rédige sur l'abstract, comme avant. Le texte sert à la rédaction et au
// contrôle des chiffres ; il n'est pas republié sur le board.

import { pmcXml } from './pubmed.mjs';

/** Au-delà, on coupe : environ 10 000 tokens par article, de quoi couvrir un essai complet. */
export const LONGUEUR_MAX = 36000;

const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decoder(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (tout, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : tout;
    }
    return ENTITES[e.toLowerCase()] ?? tout;
  });
}

/** Le corps d'un article JATS en texte, par sections. Null s'il n'y a pas de texte intégral. */
export function extraireCorps(xml) {
  const m = String(xml).match(/<body[\s>][\s\S]*<\/body>/);
  if (!m) return null;
  const texte = decoder(m[0]
    // Les appels de référence (« [12] ») sont des chiffres sans valeur de résultat.
    .replace(/<xref[\s\S]*?<\/xref>/g, '')
    .replace(/<xref[^>]*\/>/g, '')
    .replace(/<(fig|supplementary-material|graphic|media|fn-group|ack|ref-list|alternatives|inline-formula|disp-formula)(\s[^>]*)?>[\s\S]*?<\/\1>/g, ' ')
    .replace(/<title(\s[^>]*)?>/g, '\n\n## ').replace(/<\/title>/g, '\n')
    .replace(/<\/(td|th)>/g, ' | ').replace(/<\/tr>/g, '\n')
    .replace(/<\/(p|caption|table-wrap)>/g, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return texte.length >= 800 ? texte : null;
}

const SECONDAIRE = /^(introduction|background|contexte|context|rationale|data availability|funding|author|conflict|competing|acknowledg)/i;

/**
 * Ramène le texte sous la longueur permise sans le couper à l'aveugle : les
 * sections qui n'apportent rien à la fiche partent d'abord, et la coupe finale
 * est signalée au rédacteur.
 */
export function borner(texte, max = LONGUEUR_MAX) {
  if (texte.length <= max) return texte;
  const sections = texte.split(/\n(?=## )/);
  const utiles = sections.filter((s) => !SECONDAIRE.test(s.replace(/^##\s*/, '')));
  const reduit = utiles.join('\n');
  if (reduit.length <= max) return reduit;
  return `${reduit.slice(0, max)}\n[…texte coupé ici]`;
}

/** Le texte intégral d'un PMCID, ou null. Ne lève jamais. */
export async function lireTexteIntegral(pmcid, { lire = pmcXml } = {}) {
  if (!pmcid) return null;
  try {
    const corps = extraireCorps(await lire(pmcid));
    return corps ? borner(corps) : null;
  } catch {
    return null;
  }
}

/** Complète les articles retenus sur place ; rend le nombre de textes obtenus. */
export async function enrichirTextes(articles, options) {
  let n = 0;
  for (const a of articles) {
    const t = await lireTexteIntegral(a.pmcid, options);
    if (t) { a.texteIntegral = t; n++; }
  }
  return n;
}
