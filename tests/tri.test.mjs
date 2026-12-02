// Le tri clinique, le texte intégral, les avis et la synthèse de la semaine.
// Aucun appel réseau vers l'extérieur : le modèle et le NCBI sont remplacés par des faux.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { trier, eligibles, chargerTriage, enregistrerTriage } from '../src/triage.mjs';
import { extraireCorps, borner, lireTexteIntegral } from '../src/texteintegral.mjs';
import { creerServeur, lireCorps, lireAvis, exemplesAvis } from '../src/avis.mjs';
import { fichesDeLaSemaine, redigerSynthese } from '../src/synthese.mjs';
import { verifierChiffres, texteLu } from '../src/verif.mjs';

const art = (id, score) => ({ id, score, titre: `Titre ${id}`, resume: 'Résumé', types: [], journal: 'J' });

async function dossierTemporaire(t) {
  const d = await mkdtemp(path.join(tmpdir(), 'majordoc-'));
  t.after(() => rm(d, { recursive: true, force: true }));
  return d;
}

// ——— Tri ————————————————————————————————————————————————————————————————

test('ne passent que les articles au seuil, les plus pertinents d’abord', async () => {
  const inedits = [art('a', 12), art('b', 11), art('c', 10), art('d', 9)];
  const verdicts = {};
  const notes = { 'Titre a': 1, 'Titre b': 3, 'Titre c': 5, 'Titre d': 3 };
  const juger = async (lot) => ({
    verdicts: lot.map((a, i) => ({ n: i + 1, pertinence: notes[a.titre], motif: 'm' })),
    usage: { input_tokens: 1000000, output_tokens: 1000000 },
  });
  const r = await trier({ inedits, verdicts, juger, reglages: { lot: 2 } });
  assert.deepEqual(r.eligibles.map((a) => a.id), ['c', 'b', 'd']);
  assert.equal(r.relus, 4);
  assert.equal(r.degrade, false);
  assert.ok(Math.abs(r.usd - 1.2) < 1e-9, 'deux lots au tarif de Haiku');
});

test('un article déjà jugé n’est pas relu, et libère sa place pour les suivants', async () => {
  const inedits = [art('a', 12), art('b', 11), art('c', 10)];
  const verdicts = { a: { pertinence: 1, jour: '2026-11-04' }, b: { pertinence: 4, jour: '2026-11-04' } };
  const lus = [];
  const juger = async (lot) => {
    lus.push(...lot.map((a) => a.id));
    return { verdicts: lot.map((_, i) => ({ n: i + 1, pertinence: 3, motif: '' })), usage: {} };
  };
  const r = await trier({ inedits, verdicts, juger, reglages: { candidats: 1 } });
  assert.deepEqual(lus, ['c']);
  assert.deepEqual(r.eligibles.map((a) => a.id), ['b', 'c']);
});

test('tri totalement en échec : mode dégradé, jamais de veille vide', async () => {
  const juger = async () => { throw new Error('HTTP 529'); };
  const r = await trier({ inedits: [art('a', 1)], verdicts: {}, juger });
  assert.equal(r.degrade, true);
  assert.equal(r.raison, 'HTTP 529');
});

test('un lot perdu n’écarte pas ses articles : ils seront relus demain', async () => {
  let n = 0;
  const juger = async (lot) => {
    if (n++ === 0) throw new Error('HTTP 500');
    return { verdicts: lot.map((_, i) => ({ n: i + 1, pertinence: 4, motif: '' })), usage: {} };
  };
  const verdicts = {};
  const r = await trier({ inedits: [art('a', 2), art('b', 1)], verdicts, juger, reglages: { lot: 1, concurrence: 1 } });
  assert.equal(r.degrade, false);
  assert.deepEqual(Object.keys(verdicts), ['b']);
});

test('aucun candidat à relire n’est pas une panne, et les notes sont bornées', async () => {
  assert.equal((await trier({ inedits: [], verdicts: {} })).degrade, false);
  const verdicts = {};
  const juger = async (lot) => ({
    verdicts: [{ n: 1, pertinence: 9, motif: '' }, { n: 7, pertinence: 5, motif: '' }, { n: 2, pertinence: 'x', motif: '' }],
    usage: {},
  });
  await trier({ inedits: [art('a', 2), art('b', 1)], verdicts, juger });
  assert.equal(verdicts.a.pertinence, 5);
  assert.equal(verdicts.b, undefined);
});

test('la mémoire du tri survit au passage et oublie les vieux verdicts', async (t) => {
  const racine = await dossierTemporaire(t);
  assert.deepEqual(await chargerTriage(racine), {});
  const vieux = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  const recent = new Date().toISOString().slice(0, 10);
  await enregistrerTriage(racine, { a: { pertinence: 2, jour: vieux }, b: { pertinence: 4, jour: recent } });
  assert.deepEqual(Object.keys(await chargerTriage(racine)), ['b']);
});

test('le seuil s’applique tel quel', () => {
  const r = eligibles([art('a', 1), art('b', 2)], { a: { pertinence: 2 }, b: { pertinence: 3 } }, 3);
  assert.deepEqual(r.map((x) => x.id), ['b']);
});

test('le profil adulte réévalue les anciens verdicts et garde le suivi adulte', async () => {
  const inedits = [art('acidocetose-pediatrique', 12), art('suivi-turner-adulte', 11), art('incertain', 10)];
  const verdicts = { 'acidocetose-pediatrique': { pertinence: 5 } };
  const reglages = { profil: 'endocrinologie_adulte' };
  const juger = async () => ({
    verdicts: [
      { n: 1, pertinence: 5, applicabilite: 'pediatrie_seule' },
      { n: 2, pertinence: 4, applicabilite: 'transition_ou_suivi_adulte' },
      { n: 3, pertinence: 4, applicabilite: 'incertaine' },
    ],
  });
  const r = await trier({ inedits, verdicts, reglages, juger });
  assert.equal(r.relus, 3);
  assert.deepEqual(r.eligibles.map((a) => a.id), ['suivi-turner-adulte']);
  assert.equal(verdicts['acidocetose-pediatrique'].pertinence, 2);
  const suivant = await trier({ inedits, verdicts, reglages, juger });
  assert.equal(suivant.relus, 0);
  assert.deepEqual(suivant.eligibles.map((a) => a.id), ['suivi-turner-adulte']);
});

// ——— Texte intégral ——————————————————————————————————————————————————————

const long = 'Lorem ipsum dolor sit amet. '.repeat(40);
const JATS = `<pmc-articleset><article><front><abstract><p>Résumé</p></abstract></front>
<body><sec><title>Introduction</title><p>${long}</p></sec>
<sec><title>Methods</title><p>We enrolled 412 adults<xref ref-type="bibr" rid="b1">[12]</xref> &amp; followed them.</p>
<fig id="f1"><caption><p>Figure 99 hidden</p></caption></fig></sec>
<sec><title>Results</title><table-wrap><table><tr><th>Arm</th><th>HbA1c</th></tr><tr><td>A</td><td>7.2</td></tr></table></table-wrap></sec></body>
<back><ref-list><ref>Reference 2018</ref></ref-list></back></article></pmc-articleset>`;

test('le corps JATS se lit sans figures, sans références et sans appels de citation', () => {
  const t = extraireCorps(JATS);
  assert.match(t, /## Methods/);
  assert.match(t, /We enrolled 412 adults & followed them\./);
  assert.match(t, /A \| 7\.2/);
  assert.doesNotMatch(t, /\[12\]|Figure 99|Reference 2018|Résumé/);
});

test('un article sans corps n’a pas de texte intégral', () => {
  assert.equal(extraireCorps('<article><front><abstract>x</abstract></front></article>'), null);
});

test('la coupe retire d’abord ce qui ne sert pas à la fiche', () => {
  const texte = `## Introduction\n${'i'.repeat(500)}\n## Results\n${'r'.repeat(300)}`;
  const r = borner(texte, 400);
  assert.match(r, /## Results/);
  assert.doesNotMatch(r, /## Introduction/);
  assert.match(borner(`## Results\n${'r'.repeat(600)}`, 400), /texte coupé/);
});

test('sans PMCID, ou si le NCBI échoue, la fiche se rédige sur l’abstract', async () => {
  assert.equal(await lireTexteIntegral(null), null);
  assert.equal(await lireTexteIntegral('PMC1', { lire: async () => { throw new Error('HTTP 500'); } }), null);
  assert.match(await lireTexteIntegral('PMC1', { lire: async () => JATS }), /Methods/);
});

test('un chiffre tiré du texte intégral n’est pas signalé', () => {
  const r = { article: { resume: 'HbA1c fell.', texteIntegral: 'We enrolled 412 adults.' } };
  assert.deepEqual(verifierChiffres({ accroche: '412 adultes' }, texteLu(r)).absents, []);
  assert.deepEqual(verifierChiffres({ accroche: '412 adultes' }, r.article.resume).absents, ['412']);
});

// ——— Avis ——————————————————————————————————————————————————————————————————

test('seuls les corps de requête bien formés passent', () => {
  assert.deepEqual(lireCorps('{"id":"pmid:1","avis":"utile"}'), { id: 'pmid:1', avis: 'utile', avant: null });
  assert.deepEqual(lireCorps('{"id":"pmid:1","avant":"utile"}'), { id: 'pmid:1', avis: null, avant: 'utile' });
  for (const c of ['x', '{}', '{"id":"a","avis":"génial"}', '{"id":"a"}', `{"id":"${'a'.repeat(201)}","avis":"utile"}`]) {
    assert.equal(lireCorps(c), null, c);
  }
});

async function serveurAvis(t) {
  const racine = await dossierTemporaire(t);
  const data = path.join(racine, 'site', 'data');
  await mkdir(data, { recursive: true });
  await writeFile(path.join(data, '2026-11-04.json'), JSON.stringify({ articles: [{ id: 'pmid:1', titre: 'Essai' }, { id: 'pmid:2', titre: 'Hors champ' }] }));
  const serveur = creerServeur({ racine });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  t.after(() => serveur.close());
  const { port } = serveur.address();
  const envoyer = (corps, entetes = {}) => fetch(`http://127.0.0.1:${port}/api/avis`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...entetes }, body: typeof corps === 'string' ? corps : JSON.stringify(corps),
  }).then((r) => r.status);
  return { racine, data, port, envoyer };
}

test('un avis est compté, puis modifié et retiré', async (t) => {
  const { racine, envoyer } = await serveurAvis(t);
  assert.equal(await envoyer({ id: 'pmid:1', avis: 'utile' }), 204);
  assert.equal(await envoyer({ id: 'pmid:1', avis: 'hors_sujet', avant: 'utile' }), 204);
  let b = (await lireAvis(racine)).get('pmid:1');
  assert.equal(b.utile, 0);
  assert.equal(b.hors_sujet, 1);
  assert.equal(await envoyer({ id: 'pmid:1', avant: 'hors_sujet' }), 204);
  b = (await lireAvis(racine)).get('pmid:1');
  assert.equal(b.hors_sujet, 0);
});

test('le service refuse ce qui n’est pas un avis sur une fiche publiée', async (t) => {
  const { racine, envoyer, port } = await serveurAvis(t);
  assert.equal(await envoyer({ id: 'pmid:999', avis: 'utile' }), 404, 'article jamais publié');
  assert.equal(await envoyer('pas du json'), 400);
  assert.equal(await envoyer({ id: 'pmid:1', avis: 'utile' }, { origin: 'https://ailleurs.example' }), 403, 'autre site');
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/avis`)).status, 404, 'GET');
  const texte = await fetch(`http://127.0.0.1:${port}/api/avis`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(texte.status, 415);
  assert.equal((await lireAvis(racine)).size, 0);
});

test('les avis deviennent des exemples pour le tri, sous forme de titres publiés', async (t) => {
  const { racine, data, envoyer } = await serveurAvis(t);
  await envoyer({ id: 'pmid:1', avis: 'utile' });
  await envoyer({ id: 'pmid:2', avis: 'hors_sujet' });
  assert.deepEqual(await exemplesAvis(racine, data), { utiles: ['Essai'], horsSujet: ['Hors champ'] });
});

// ——— Synthèse ——————————————————————————————————————————————————————————————

async function semaine(t) {
  const d = await dossierTemporaire(t);
  await writeFile(path.join(d, '2026-11-08.json'), JSON.stringify({
    articles: [
      { id: 'pmid:1', titre_fr: 'Essai A', accroche: 'a', journal: 'NEJM', interet: 5, liens: { doi: 'https://doi.org/x' } },
      { id: 'pmid:2', titre_fr: 'Marginal', accroche: 'b', journal: 'J', interet: 2, liens: {} },
    ],
    recos: [{ id: 'r1', titre_court: 'Reco HAS', accroche: 'c', organisme: 'HAS', interet: 3, lien: 'https://has/1' }],
  }));
  await writeFile(path.join(d, '2026-11-07.json'), JSON.stringify({ articles: [{ id: 'pmid:3', titre_fr: 'Essai B', accroche: 'd', journal: 'BMJ', interet: 3, liens: {} }] }));
  await writeFile(path.join(d, '2026-11-01.json'), JSON.stringify({ articles: [{ id: 'pmid:4', titre_fr: 'Trop vieux', interet: 5, liens: {} }] }));
  await writeFile(path.join(d, '2026-11-09.json'), JSON.stringify({ articles: [{ id: 'pmid:5', titre_fr: 'Du jour', interet: 5, liens: {} }] }));
  return d;
}

test('la semaine : les sept jours précédents, sans les fiches marginales', async (t) => {
  const f = await fichesDeLaSemaine(await semaine(t), '2026-11-09');
  assert.deepEqual(f.map((x) => x.id).sort(), ['pmid:1', 'pmid:3', 'r1']);
});

test('la synthèse ne peut citer que des fiches publiées', async (t) => {
  const dossierData = await semaine(t);
  const ecrire = async () => ({
    sortie: { titre: 'La semaine', selection: [{ n: 1, pourquoi: 'p1' }, { n: 1, pourquoi: 'doublon' }, { n: 42, pourquoi: 'inventé' }, { n: 2, pourquoi: 'p2' }] },
    usage: { input_tokens: 10, output_tokens: 5 },
  });
  const { synthese } = await redigerSynthese({ dossierData, date: '2026-11-09', ecrire });
  assert.deepEqual(synthese.articles.map((a) => a.pourquoi), ['p1', 'p2']);
  assert.equal(synthese.articles[0].lien, 'https://doi.org/x');
  assert.equal(synthese.articles[0].jour, '2026-11-08');
});

test('une semaine trop mince ne donne pas de synthèse', async (t) => {
  const d = await dossierTemporaire(t);
  await writeFile(path.join(d, '2026-11-08.json'), JSON.stringify({ articles: [{ id: 'a', titre_fr: 'x', interet: 4, liens: {} }] }));
  assert.equal(await redigerSynthese({ dossierData: d, date: '2026-11-09', ecrire: async () => { throw new Error('pas d’appel'); } }), null);
});
