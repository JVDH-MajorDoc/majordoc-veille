// Références bibliographiques produites dans le navigateur, à partir des
// champs déjà présents dans les fiches. Aucun service tiers.
//   RIS : importable dans Zotero, EndNote, Mendeley.
//   Vancouver : à coller dans un courrier ou une présentation.

/** « Kong SH, Jee Y, et al. » → ['Kong SH', 'Jee Y'] ; « et al. » n'est pas un auteur. */
export function auteurs(x) {
  const brut = Array.isArray(x?.auteurs) ? x.auteurs.join(', ') : String(x?.auteurs ?? '');
  return brut.split(/\s*[,;]\s*/).map((a) => a.trim()).filter((a) => a && !/^et\s+al\.?$/i.test(a));
}
const etAl = (x) => /et\s+al\.?\s*$/i.test(String(x?.auteurs ?? ''));

/** « Kong SH » → « Kong, SH » : la forme que les logiciels de références découpent. */
function auteurRis(a) {
  const m = a.match(/^(.*\S)\s+([A-Z]{1,4})$/);
  return m ? `${m[1]}, ${m[2]}` : a;
}

const doiNu = (x) => {
  const d = x?.doi || String(x?.liens?.doi ?? '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  return d || null;
};
const pmid = (x) => x?.pmid || (String(x?.id ?? '').match(/^pmid:(\d+)$/)?.[1] ?? null);
const annee = (x) => String(x?.date ?? '').slice(0, 4) || null;
const nettoyer = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();

function lignesRis(x) {
  const L = [];
  const champ = (cle, v) => { if (v) L.push(`${cle}  - ${nettoyer(v)}`); };
  const reco = x._type === 'reco' || (!x.journal && x.organisme);
  if (reco) {
    champ('TY', 'GEN');
    champ('TI', x.titreOriginal || x.titre_court);
    champ('AU', x.organisme);
    champ('PB', x.organisme);
    champ('M3', x.type || 'Recommandation');
  } else {
    champ('TY', 'JOUR');
    champ('TI', x.titre || x.titre_fr);
    for (const a of auteurs(x)) champ('AU', auteurRis(a));
    champ('T2', x.journal);
    champ('J2', x.journalAbrege);
    champ('M3', x.typeEtude);
  }
  champ('PY', annee(x));
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(x.date ?? ''))) champ('DA', x.date.replaceAll('-', '/'));
  champ('DO', doiNu(x));
  if (pmid(x)) { champ('AN', pmid(x)); champ('DB', 'PubMed'); }
  champ('UR', x.lien || x.liens?.doi || x.liens?.pubmed);
  for (const k of x.mots_cles ?? []) champ('KW', k);
  champ('N1', 'Fiche MajorDoc rédigée automatiquement' + (x._jour ? ` (bulletin du ${x._jour})` : ''));
  L.push('ER  - ');
  return L;
}

/** Un fichier RIS pour une ou plusieurs fiches (fins de ligne CRLF, comme le veut le format). */
export function ris(fiches) {
  return (Array.isArray(fiches) ? fiches : [fiches]).map((x) => lignesRis(x).join('\r\n')).join('\r\n\r\n') + '\r\n';
}

/** Style Vancouver, aussi complet que les champs le permettent (pas de volume ni de pages). */
export function vancouver(x) {
  const reco = x._type === 'reco' || (!x.journal && x.organisme);
  const fin = (s) => (s ? (/[.?!]$/.test(s) ? s : s + '.') : '');
  if (reco) {
    return [fin(x.organisme), fin(nettoyer(x.titreOriginal || x.titre_court)), fin(annee(x)), x.lien ? `Disponible sur : ${x.lien}` : '']
      .filter(Boolean).join(' ');
  }
  const a = auteurs(x);
  const noms = a.length > 6 || etAl(x) ? [...a.slice(0, 6), 'et al'] : a;
  return [fin(noms.join(', ')), fin(nettoyer(x.titre || x.titre_fr)), fin(x.journalAbrege || x.journal), fin(annee(x)),
    doiNu(x) ? `doi:${doiNu(x)}.` : '', pmid(x) ? `PMID: ${pmid(x)}.` : ''].filter(Boolean).join(' ');
}

/** Nom de fichier lisible et sans caractère piégeux. */
export function nomFichier(base, date = new Date().toISOString().slice(0, 10)) {
  return `${String(base).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()}-${date}.ris`;
}
