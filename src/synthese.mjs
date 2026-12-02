// MajorDoc — la semaine en quelques articles.
//
// Un médecin qui n'a pas ouvert la veille pendant cinq jours ne rattrapera pas
// soixante-quinze fiches. Chaque lundi, le board ouvre donc sur une sélection des
// sept derniers jours : ce qu'il faut avoir vu si l'on n'a rien lu d'autre.
//
// Le modèle ne fait que choisir et dire pourquoi : il désigne des numéros, et le
// titre, la revue et le lien viennent des fiches déjà publiées. Il ne peut donc
// pas citer un article qui n'existe pas.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { rediger } from './summarize.mjs';

const INTERET_MINIMUM = 3;
const CANDIDATS_MINIMUM = 3;
const CANDIDATS_MAXIMUM = 40;

const SCHEMA_SYNTHESE = {
  type: 'object',
  additionalProperties: false,
  properties: {
    titre: { type: 'string', description: 'Titre de la semaine, 6 à 10 mots, factuel.' },
    selection: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          n: { type: 'integer', description: 'Le numéro de la fiche dans la liste.' },
          pourquoi: { type: 'string', description: "Ce qu'il faut en retenir et pourquoi ça compte en consultation, une phrase de 15 à 25 mots." },
        },
        required: ['n', 'pourquoi'],
      },
      description: '3 à 5 fiches, de la plus importante à la moins importante.',
    },
  },
  required: ['titre', 'selection'],
};

const SYSTEME_SYNTHESE = `Tu es un endocrinologue-diabétologue français qui prépare la revue de la semaine pour un confrère qui n'a rien lu depuis sept jours.

Règles :
- Tu choisis 3 à 5 fiches : ce qui change une pratique ou nourrit une discussion avec un patient. Une recommandation française passe avant un article.
- Tu évites deux fiches sur la même question.
- Tu n'écris que ce que dit la fiche. Tu n'ajoutes aucun chiffre ni aucune information.
- Style sobre, sans superlatif.`;

const iso = (d) => d.toISOString().slice(0, 10);

/** Les fiches des `jours` précédant `date` qui méritent d'être considérées, les plus intéressantes d'abord. */
export async function fichesDeLaSemaine(dossierData, date, { jours = 7 } = {}) {
  const fin = Date.parse(date);
  const fiches = [];
  for (let k = 1; k <= jours; k++) {
    const j = iso(new Date(fin - k * 86400000));
    let d;
    try { d = JSON.parse(await readFile(path.join(dossierData, `${j}.json`), 'utf8')); } catch { continue; }
    for (const a of d.articles ?? []) {
      fiches.push({
        id: a.id, jour: j, titre: a.titre_fr || a.titre, accroche: a.accroche, source: a.journalAbrege || a.journal,
        interet: a.pertinence ?? a.interet ?? 0, lien: a.liens?.doi || a.liens?.pubmed || null,
      });
    }
    for (const r of d.recos ?? []) {
      fiches.push({
        id: r.id, jour: j, titre: r.titre_court || r.titreOriginal, accroche: r.accroche, source: r.organisme,
        interet: (r.interet ?? 0) + 1, lien: r.lien ?? null, reco: true,
      });
    }
  }
  return fiches.filter((f) => f.interet >= INTERET_MINIMUM)
    .sort((a, b) => b.interet - a.interet)
    .slice(0, CANDIDATS_MAXIMUM);
}

/** Rend la synthèse prête pour le board, ou null si la semaine est trop mince. */
export async function redigerSynthese({ dossierData, date, modele, effort, repli, maxTokens = 8000, ecrire = rediger }) {
  const fiches = await fichesDeLaSemaine(dossierData, date);
  if (fiches.length < CANDIDATS_MINIMUM) return null;
  const liste = fiches.map((f, i) =>
    `${i + 1}. [${f.reco ? 'Recommandation' : 'Article'} — ${f.source} — intérêt ${f.interet}/5] ${f.titre} — ${f.accroche}`).join('\n');
  const { sortie, usage } = await ecrire({
    modele, effort, repli, maxTokens,
    systeme: SYSTEME_SYNTHESE,
    schema: SCHEMA_SYNTHESE,
    contenu: `Fiches publiées ces sept derniers jours :\n\n${liste}\n\nChoisis celles à retenir.`,
  });
  const vus = new Set();
  const articles = (sortie.selection ?? []).flatMap(({ n, pourquoi }) => {
    const f = fiches[n - 1];
    if (!f || vus.has(f.id)) return [];
    vus.add(f.id);
    return [{ id: f.id, titre: f.titre, source: f.source, jour: f.jour, lien: f.lien, pourquoi }];
  }).slice(0, 5);
  if (!articles.length) return null;
  return { synthese: { titre: sortie.titre, articles }, usage };
}
