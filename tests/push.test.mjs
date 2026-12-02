import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createECDH, randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { creerServeur } from '../src/avis.mjs';
import { notifierPush } from '../src/push.mjs';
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
  assert.equal(livraisons[0].url, './?jour=' + digest.date + '&article=pmid%3A123');
  assert.equal((await fetch(base + 'abonnement', { method: 'DELETE', headers })).status, 204);
  await notifierPush({ ...options, digest: { ...digest, date: '2099-01-01' } });
  assert.equal(livraisons.length, 1);
});
