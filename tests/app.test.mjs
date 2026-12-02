// La v2 (src/app) : modules purs, testés sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyser, adresse, depuisRequete, lienPartage } from '../src/app/js/routeur.js';
import { ordreDuJour, ficheDuJour, peremption, chercher, reparerThemes } from '../src/app/js/donnees.js';
import { creerStore } from '../src/app/js/store.js';
import { esc, lienSur, dateTitre, dateCourte, dateListe, preuve } from '../src/app/js/format.js';
import { carte, fiche, titreListe } from '../src/app/js/gabarits.js';
import { entreesRecherche } from '../src/build.mjs';

test('routeur : chaque adresse se relit à l’identique', () => {
  const routes = [
    { ecran: 'bulletin', date: null },
    { ecran: 'bulletin', date: '2026-12-02' },
    { ecran: 'bulletin', date: '2026-12-02', fiche: 'pmid:123' },
    { ecran: 'bulletin', date: '2026-12-02', fin: true },
    { ecran: 'recherche', q: 'goitre multinodulaire' },
    { ecran: 'gardes' },
    { ecran: 'gardes', fiche: 'doi:10.1/x y' },
    { ecran: 'reglages' },
  ];
  for (const r of routes) assert.deepEqual(analyser(adresse(r)), r.ecran === 'recherche' ? r : { ...r, ...(r.ecran === 'bulletin' && !r.date ? { date: null } : {}) });
  assert.deepEqual(analyser(''), { ecran: 'bulletin', date: null });
  assert.deepEqual(analyser('#/b/pas-une-date'), { ecran: 'bulletin', date: null });
  assert.deepEqual(analyser('#/recherche'), { ecran: 'recherche', q: '' });
});

test('routeur : les liens de l’ancienne version restent valides', () => {
  assert.deepEqual(depuisRequete('?jour=2026-12-01&article=pmid%3A9'), { ecran: 'bulletin', date: '2026-12-01', fiche: 'pmid:9' });
  assert.deepEqual(depuisRequete('?jour=2026-12-01'), { ecran: 'bulletin', date: '2026-12-01' });
  assert.equal(depuisRequete('?jour=hier'), null);
  assert.equal(depuisRequete(''), null);
  assert.equal(lienPartage('https://veille.exemple.fr/v2/#/b/2026-12-01', '2026-12-01', 'pmid:9'),
    'https://veille.exemple.fr/?jour=2026-12-01&article=pmid%3A9');
});

const jour = {
  date: '2026-12-02',
  themes: ['Diabète', 'Thyroïde'],
  recos: [{ id: 'r1', titre_court: 'Reco', theme: 'Diabète' }],
  articles: [
    { id: 'a1', pertinence: 5, theme: 'Diabète' },
    { id: 'a2', pertinence: 4, theme: 'Thyroïde' },
    { id: 'a3', pertinence: 4, theme: 'Diabète' },
    { id: 'a4', pertinence: 4, theme: 'Thyroïde' },
    { id: 'a5', pertinence: 3, theme: 'Thyroïde' },
    { id: 'a6', interet: 3, theme: 'Surrénale' },
  ],
};

test('ordre du jour : recos, trois priorités, vos thèmes, le reste — rien ne disparaît', () => {
  const o = ordreDuJour(jour, new Set(['Thyroïde']));
  assert.deepEqual(o.recos.map((x) => x.id), ['r1']);
  assert.equal(o.priorites.length, 3);
  assert.equal(o.priorites[0].id, 'a1');
  // À pertinence égale, le thème suivi passe devant.
  assert.deepEqual(o.priorites.slice(1).map((x) => x.id), ['a2', 'a4']);
  assert.deepEqual(o.vosThemes.map((x) => x.id), ['a5']);
  assert.deepEqual(o.autres.map((x) => x.id).sort(), ['a3', 'a6']);
  assert.equal(o.tout.length, 7);
  assert.equal(o.tout[0]._type, 'reco');
  assert.equal(o.tout[1]._jour, '2026-12-02');
  assert.deepEqual(ordreDuJour(jour).vosThemes, []);
  assert.equal(ficheDuJour(jour, 'a6').id, 'a6');
  assert.equal(ficheDuJour(jour, 'absent'), null);
});

test('thème échappé littéralement : rattaché à la rubrique officielle', () => {
  const j = reparerThemes({ themes: ['Diabète'], articles: [{ theme: 'Diab\\u00e8te' }, { theme: 'DIABETE' }] });
  assert.deepEqual(j.articles.map((a) => a.theme), ['Diabète', 'Diabète']);
});

test('péremption : seulement sur la dernière veille, au-delà du seuil', () => {
  const genereLe = '2026-12-02T06:00:00Z';
  const t = Date.parse('2026-12-05T06:00:00Z');
  assert.deepEqual(peremption({ date: '2026-12-02', genereLe }, '2026-12-02', t), { heures: 72, jours: 3 });
  assert.equal(peremption({ date: '2026-12-02', genereLe }, '2026-12-03', t), null);
  assert.equal(peremption({ date: '2026-12-02', genereLe }, '2026-12-02', Date.parse('2026-12-03T06:00:00Z')), null);
});

test('recherche : tous les mots, sans accents, filtres', () => {
  const index = { fiches: [
    { id: '1', t: 'a', ti: 'Nodules thyroïdiens', th: 'Thyroïde', so: 'JCEM', tx: '', k: 'bethesda' },
    { id: '2', t: 'r', ti: 'Diabète de type 2', th: 'Diabète', so: 'HAS', tx: 'stratégie', k: '' },
    { id: '3', t: 'a', ti: 'Ostéoporose', th: 'Os', so: 'BMJ', tx: 'dénosumab', k: '' },
  ] };
  assert.deepEqual(chercher(index, 'thyroidien bethesda').map((f) => f.id), ['1']);
  assert.deepEqual(chercher(index, 'DIABETE').map((f) => f.id), ['2']);
  assert.deepEqual(chercher(index, '', { type: 'r' }).map((f) => f.id), ['2']);
  assert.deepEqual(chercher(index, ''), []);
  assert.deepEqual(chercher(index, 'a'), []);   // un seul caractère : pas une recherche
  assert.equal(chercher(index, 'o', { max: 1 }).length, 0);
});

function stockageMemoire(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
}

test('état : partagé avec l’ancienne version, robuste aux vieux formats', () => {
  const s = stockageMemoire({ 'md.lus': '["x"]', 'md.gardes': '["ancien-format"]', 'md.affinites': '{"Os":-1,"Thyroïde":1}' });
  const store = creerStore(s);
  assert.equal(store.estLu('x'), true);
  assert.deepEqual(store.gardes(), []);
  assert.deepEqual([...store.suivis()], ['Thyroïde']);

  const vus = [];
  store.ecouter((q) => vus.push(q));
  store.marquerLu('y');
  store.marquerLu('y');   // déjà lue : aucun événement
  assert.deepEqual(JSON.parse(s.m.get('md.lus')), ['x', 'y']);
  assert.equal(store.basculerGarde({ id: 'g', _jour: '2026-12-01' }), true);
  assert.equal(store.gardes()[0].id, 'g');
  assert.match(store.gardes()[0]._gardeLe, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(store.basculerGarde({ id: 'g' }), false);
  store.basculerSuivi('Os');
  assert.deepEqual([...store.suivis()].sort(), ['Os', 'Thyroïde']);
  store.noterAvis('y', 'utile');
  assert.equal(store.avis('y'), 'utile');
  store.noterAvis('y', null);
  assert.equal(store.avis('y'), null);
  store.regler('theme', 'dark');
  assert.equal(s.m.get('md.theme'), '"dark"');
  assert.deepEqual(vus, ['lus', 'gardes', 'gardes', 'suivis', 'avis', 'avis', 'theme']);
});

test('état : stockage indisponible (navigation privée), rien ne casse', () => {
  const hostile = { getItem() { throw new Error('refusé'); }, setItem() { throw new Error('refusé'); } };
  const store = creerStore(hostile);
  store.marquerLu('a');
  assert.equal(store.estLu('a'), true);
});

test('format : dates françaises et échappement', () => {
  assert.equal(dateTitre('2026-12-02'), 'Mercredi 2 décembre');
  assert.equal(dateTitre('2026-12-01'), 'Mardi 1er décembre');
  assert.equal(dateCourte('2026-11-28', '2026-12-02'), '28 nov.');
  assert.equal(dateCourte('2025-11-28', '2026-12-02'), '28 nov. 2025');
  assert.equal(dateListe('2026-12-01'), 'Mar. 1er déc.');
  assert.equal(esc('<a href="x">'), '&lt;a href=&quot;x&quot;&gt;');
  assert.equal(lienSur('javascript:alert(1)'), null);
  assert.equal(lienSur('https://doi.org/x'), 'https://doi.org/x');
  assert.deepEqual(preuve('Modéré'), { mot: 'Preuve modérée', rang: 3 });
  assert.equal(preuve('?'), null);
});

test('gabarits : données échappées, liens dangereux écartés', () => {
  const x = { id: 'a"1', _type: 'article', titre_fr: '<img src=x onerror=alert(1)>', theme: 'Os', lien: 'javascript:alert(1)', liens: {} };
  const html = carte(x, { lue: false, garde: false, lien: '#/b/2026-12-02/f/a1', reference: '2026-12-02' });
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('data-id="a&quot;1"'));
  const f = fiche(x, { avis: null, avisPossible: true, aSources: false, reference: '2026-12-02', lue: true });
  assert.ok(!f.includes('javascript:'));
  assert.ok(f.includes('data-avis="utile"'));
  assert.ok(!fiche(x, { avisPossible: false, lue: true }).includes('data-avis'));
});

test('gabarits : le titre de liste coupe la queue méthodologique', () => {
  assert.equal(titreListe({ titre_fr: 'Reprise pondérale à l’arrêt des GLP-1 : revue systématique et méta-analyse' }), 'Reprise pondérale à l’arrêt des GLP-1');
  assert.equal(titreListe({ titre_court: 'Court', titre_fr: 'Long' }), 'Court');
  assert.equal(titreListe({ _type: 'reco', titreOriginal: 'Guideline' }), 'Guideline');
});

test('build : index de recherche, une ligne courte par fiche', () => {
  const e = entreesRecherche({
    date: '2026-12-02',
    recos: [{ id: 'r', titre_court: 'Reco', organisme: 'HAS', ce_qui_change: 'Change', theme: 'Diabète' }],
    articles: [{ id: 'a', titre_fr: 'Article', journalAbrege: 'BMJ', accroche: 'Accroche', mots_cles: ['x', 'y'], theme: 'Os' }, { titre: 'sans id' }],
  });
  assert.deepEqual(e, [
    { id: 'r', d: '2026-12-02', t: 'r', ti: 'Reco', th: 'Diabète', so: 'HAS', tx: 'Change', k: '' },
    { id: 'a', d: '2026-12-02', t: 'a', ti: 'Article', th: 'Os', so: 'BMJ', tx: 'Accroche', k: 'x y' },
  ]);
});
