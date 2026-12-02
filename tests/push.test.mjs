import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createECDH, randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { creerServeur } from '../src/avis.mjs';
import { notifierPush, messagePush, heureParis, jourParis } from '../src/push.mjs';
import { alertesDuJour } from '../src/alertes-du-jour.mjs';
import { generateVAPIDKeys, generateRequestDetails } from 'web-push';

test('une seule alerte, pour une fiche prioritaire vérifiée d’un thème choisi', async (t) => {
  const racine = await mkdtemp(path.join(tmpdir(), 'majordoc-push-'));
  t.after(() => rm(racine, { recursive: true, force: true }));
  await mkdir(path.join(racine, 'data'));
  const vapid = { ...generateVAPIDKeys(), subject: 'https://veille.example.org/' };
  await writeFile(path.join(racine, 'data', 'push-vapid.json'), JSON.stringify(vapid));
  const serveur = creerServeur({ racine });
  serveur.listen(0, '127.0.0.1');
  await once(serveur, 'listening');
  t.after(() => serveur.close());
  const hote = '127.0.0.1:' + serveur.address().port;
  const base = 'http://' + hote + '/api/push/';
  const headers = { Authorization: 'Bearer ' + 'a'.repeat(64), Origin: 'https://' + hote, 'Content-Type': 'application/json' };
  const c = createECDH('prime256v1');
  const abonnement = { endpoint: 'https://web.push.apple.com/test', keys: {
    p256dh: c.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url'),
  } };
  const souscrire = (origine, endpoint) => fetch(base + 'abonnement', {
    method: 'PUT', headers: { ...headers, Origin: origine },
    body: JSON.stringify({ abonnement: { ...abonnement, endpoint }, themes: ['Diabète'] }),
  });
  assert.deepEqual(await (await fetch(base + 'cle')).json(), { publique: vapid.publicKey });
  assert.equal((await souscrire('https://autre.example', abonnement.endpoint)).status, 403);
  assert.equal((await souscrire(headers.Origin, 'https://localhost/test')).status, 400);
  assert.equal((await souscrire(headers.Origin, abonnement.endpoint)).status, 204);

  const fiche = { id: 'pmid:123', pertinence: 4, titre_fr: 'Essai clinique', theme: 'Diabète', verif: { absents: [] } };
  const digest = { date: new Date().toISOString().slice(0, 10), articles: [
    { ...fiche, id: 'hors-theme', theme: 'Os', pertinence: 5 },
    { ...fiche, id: 'chiffres-non-verifies', pertinence: 5, verif: { absents: ['10'] } },
    { ...fiche, id: 'sous-seuil', pertinence: 3, interet: 5 },
    fiche,
  ] };
  const livraisons = [];
  const options = { racine, digest, log() {}, envoyer(sub, payload, options) {
    const details = generateRequestDetails(sub, payload, options);
    assert.equal(details.endpoint, abonnement.endpoint);
    assert.ok(details.headers.Authorization);
    livraisons.push(JSON.parse(payload));
  } };
  await notifierPush(options);
  await notifierPush(options);
  assert.equal(livraisons.length, 1);
  assert.equal(livraisons[0].url, './v2/#/b/' + digest.date + '/f/pmid%3A123');
  assert.equal((await fetch(base + 'abonnement', { method: 'DELETE', headers })).status, 204);
  await notifierPush({ ...options, digest: { ...digest, date: '2099-01-01' } });
  assert.equal(livraisons.length, 1);
});


async function banc(t) {
  const racine = await mkdtemp(path.join(tmpdir(), 'majordoc-push-'));
  t.after(() => rm(racine, { recursive: true, force: true }));
  await mkdir(path.join(racine, 'data'));
  const vapid = { ...generateVAPIDKeys(), subject: 'https://veille.example.org/' };
  await writeFile(path.join(racine, 'data', 'push-vapid.json'), JSON.stringify(vapid));
  const serveur = creerServeur({ racine });
  serveur.listen(0, '127.0.0.1');
  await once(serveur, 'listening');
  t.after(() => serveur.close());
  const hote = '127.0.0.1:' + serveur.address().port;
  const c = createECDH('prime256v1');
  const abonnement = { endpoint: 'https://web.push.apple.com/v2', keys: {
    p256dh: c.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url'),
  } };
  const souscrire = (corps, jeton = 'b'.repeat(64)) => fetch('http://' + hote + '/api/push/abonnement', {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + jeton, Origin: 'https://' + hote, 'Content-Type': 'application/json' },
    body: JSON.stringify({ abonnement, themes: ['Diabète'], ...corps }),
  });
  return { racine, souscrire };
}

const ficheV2 = { id: 'pmid:9', pertinence: 5, titre_fr: 'Tirzépatide et apnée', theme: 'Diabète', verif: { absents: [] } };

test('heure choisie : validée à l’abonnement, respectée à l’envoi (heure de Paris)', async (t) => {
  const { racine, souscrire } = await banc(t);
  assert.equal((await souscrire({ heure: '25:00' })).status, 400);
  assert.equal((await souscrire({ heure: '12:15' })).status, 400);
  assert.equal((await souscrire({ heure: '04:30' })).status, 400);
  assert.equal((await souscrire({ version: 3 })).status, 400);
  assert.equal((await souscrire({ heure: '17:00', version: 2 })).status, 204);

  const livraisons = [];
  const envoyer = (sub, payload) => { livraisons.push(JSON.parse(payload)); };
  const digest = { date: '2026-12-02', articles: [ficheV2], recos: [{ id: 'r', organisme: 'HAS' }] };
  // 16 h 59 à Paris (UTC+1 en décembre) : trop tôt.
  await notifierPush({ racine, digest, envoyer, log() {}, maintenant: new Date('2026-12-02T15:59:00Z') });
  assert.equal(livraisons.length, 0);
  await notifierPush({ racine, digest, envoyer, log() {}, maintenant: new Date('2026-12-02T16:00:00Z') });
  await notifierPush({ racine, digest, envoyer, log() {}, maintenant: new Date('2026-12-02T16:15:00Z') });
  assert.equal(livraisons.length, 1);
  assert.equal(livraisons[0].titre, 'Bulletin du mercredi 2 décembre');
  assert.equal(livraisons[0].texte, '1 à lire en priorité · 1 recommandation HAS\nTirzépatide et apnée');
  assert.equal(livraisons[0].url, './v2/#/b/2026-12-02/f/pmid%3A9');
  assert.equal(livraisons[0].jour, '2026-12-02');
});

test('heure de Paris et jour de Paris, été comme hiver', () => {
  assert.equal(heureParis(new Date('2026-12-02T16:30:00Z')), '17:30');
  assert.equal(heureParis(new Date('2026-07-02T16:30:00Z')), '18:30');
  assert.equal(jourParis(new Date('2026-12-02T23:30:00Z')), '2026-12-03');
});

test('abonnement pris avec l’ancienne version : même message que la v2', () => {
  const m = messagePush({}, { date: '2026-12-02' }, [ficheV2, { ...ficheV2, id: 'x' }]);
  assert.equal(m.titre, 'Bulletin du mercredi 2 décembre');
  assert.equal(m.texte, '2 à lire en priorité\nTirzépatide et apnée');
  assert.equal(m.url, './v2/#/b/2026-12-02/f/pmid%3A9');
});

test('alertes du jour : seulement le bulletin publié aujourd’hui, jamais la démo', async (t) => {
  const { racine, souscrire } = await banc(t);
  assert.equal((await souscrire({ version: 2 })).status, 204);
  await mkdir(path.join(racine, 'site', 'data'), { recursive: true });
  const livraisons = [];
  const envoyer = (sub, payload) => { livraisons.push(JSON.parse(payload)); };
  const maintenant = new Date('2026-12-02T11:00:00Z');
  assert.deepEqual(await alertesDuJour({ racine, maintenant, envoyer, log() {} }), { envoye: false, raison: 'pas de bulletin aujourd’hui' });
  await writeFile(path.join(racine, 'site', 'data', '2026-12-02.json'), JSON.stringify({ date: '2026-12-02', demo: true, articles: [ficheV2] }));
  assert.equal((await alertesDuJour({ racine, maintenant, envoyer, log() {} })).envoye, false);
  await writeFile(path.join(racine, 'site', 'data', '2026-12-02.json'), JSON.stringify({ date: '2026-12-02', articles: [ficheV2] }));
  assert.equal((await alertesDuJour({ racine, maintenant, envoyer, log() {} })).envoye, true);
  await alertesDuJour({ racine, maintenant, envoyer, log() {} });
  assert.equal(livraisons.length, 1);
});
