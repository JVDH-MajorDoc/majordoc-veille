import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { sendNotification } from 'web-push';

const MAX_ABONNEMENTS = 50;
const jetonValide = /^[a-f0-9]{64}$/;
const jourValide = /^\d{4}-\d{2}-\d{2}$/;
const empreinte = (valeur) => createHash('sha256').update(valeur).digest('hex');
const dossier = (racine) => path.join(racine, 'data', 'push');
const fichier = (racine, jeton) => path.join(dossier(racine), empreinte(jeton) + '.json');
const cle = (v, taille) => typeof v === 'string' && /^[A-Za-z0-9_-]+$/.test(v) &&
  v.length === Math.ceil(taille * 4 / 3) && Buffer.from(v, 'base64url').length === taille;

async function lireCles(racine) {
  try {
    return JSON.parse(await readFile(path.join(racine, 'data', 'push-vapid.json'), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

function abonnementValide(a) {
  if (typeof a?.endpoint !== 'string' || a.endpoint.length > 2048 ||
    !cle(a.keys?.auth, 16) || !cle(a.keys?.p256dh, 65)) return false;
  try {
    const url = new URL(a.endpoint);
    const h = url.hostname;
    const fournisseur = h.endsWith('.push.apple.com') ||
      h === 'fcm.googleapis.com' || h === 'updates.push.services.mozilla.com';
    return fournisseur && url.protocol === 'https:' && !url.port && !url.username &&
      !url.password && !url.hash && url.pathname !== '/';
  } catch { return false; }
}

const supprimer = (f) => unlink(f).catch((e) => { if (e.code !== 'ENOENT') throw e; });

export async function traiterPush(req, res, racine) {
  const fin = (code, contenu) => {
    res.writeHead(code, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' });
    res.end(contenu ? JSON.stringify(contenu) : undefined);
  };
  try {
    if (req.url === '/api/push/cle' && req.method === 'GET') {
      const cles = await lireCles(racine);
      return cles ? fin(200, { publique: cles.publicKey }) : fin(503);
    }
    if (req.url !== '/api/push/abonnement' || !['PUT', 'DELETE'].includes(req.method)) return fin(404);
    if (req.headers.origin !== 'https://' + req.headers.host) return fin(403);
    const jeton = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization ?? '')?.[1];
    if (!jetonValide.test(jeton ?? '')) return fin(401);
    const f = fichier(racine, jeton);
    if (req.method === 'DELETE') { await supprimer(f); return fin(204); }
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return fin(415);
    let taille = 0;
    const morceaux = [];
    for await (const morceau of req) {
      taille += morceau.length;
      if (taille > 4096) return fin(413);
      morceaux.push(morceau);
    }
    let contenu;
    try { contenu = JSON.parse(Buffer.concat(morceaux)); } catch { return fin(400); }
    if (!abonnementValide(contenu?.abonnement) || !Array.isArray(contenu.themes) ||
      contenu.themes.length < 1 || contenu.themes.length > 30 ||
      !contenu.themes.every((t) => typeof t === 'string' && t.length > 0 && t.length <= 80)) return fin(400);
    if (!await lireCles(racine)) return fin(503);
    const { endpoint, keys } = contenu.abonnement;
    await mkdir(dossier(racine), { recursive: true, mode: 0o700 });
    const noms = await readdir(dossier(racine));
    if (noms.filter((nom) => nom.endsWith('.json')).length >= MAX_ABONNEMENTS &&
      !noms.includes(path.basename(f))) return fin(429);
    const tmp = f + '.' + randomUUID() + '.tmp';
    await writeFile(tmp, JSON.stringify({ abonnement: { endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh } },
      themes: [...new Set(contenu.themes)] }), { mode: 0o600, flag: 'wx' });
    await rename(tmp, f);
    return fin(204);
  } catch { return fin(500); }
}

export function articlesAPousser(articles, themes) {
  return articles.filter((a) => a.pertinence >= 4 && themes.includes(a.theme) &&
    a.verif && Array.isArray(a.verif.absents) && !a.verif.absents.length)
    .sort((a, b) => b.pertinence - a.pertinence || (b.score ?? 0) - (a.score ?? 0));
}

export async function notifierPush({ racine, digest, log = console.log, envoyer = sendNotification }) {
  if (!jourValide.test(digest.date)) return;
  try {
    const cles = await lireCles(racine);
    if (!cles) return;
    const noms = await readdir(dossier(racine)).catch((e) => { if (e.code === 'ENOENT') return []; throw e; });
    // Les marques journalières protègent aussi contre une relance manuelle.
    const limite = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    await Promise.all(noms.filter((n) => /^\d{4}-\d{2}-\d{2}\.[a-f0-9]{64}\.sent$/.test(n) && n.slice(0, 10) < limite)
      .map((n) => supprimer(path.join(dossier(racine), n))));
    for (const nom of noms.filter((n) => /^[a-f0-9]{64}\.json$/.test(n))) {
      const f = path.join(dossier(racine), nom);
      let entree;
      try { entree = JSON.parse(await readFile(f, 'utf8')); } catch { continue; }
      if (!abonnementValide(entree.abonnement) || !Array.isArray(entree.themes)) continue;
      const articles = articlesAPousser(digest.articles, entree.themes);
      if (!articles.length) continue;
      const a = articles[0];
      const marque = path.join(dossier(racine), digest.date + '.' + empreinte(entree.abonnement.endpoint) + '.sent');
      try { await (await open(marque, 'wx', 0o600)).close(); }
      catch (e) { if (e.code === 'EEXIST') continue; throw e; }
      const url = './?' + new URLSearchParams({ jour: digest.date, article: a.id });
      try {
        await envoyer(entree.abonnement, JSON.stringify({
          titre: 'MajorDoc · ' + a.theme,
          texte: String(a.titre_fr || a.titre).slice(0, 190) +
            (articles.length > 1 ? ' (+' + (articles.length - 1) + ')' : ''),
          url, tag: 'majordoc-' + digest.date,
        }), { vapidDetails: cles, TTL: 43200, timeout: 5000, topic: 'majordoc-' + digest.date });
        log('  Alerte MajorDoc envoyée.');
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await supprimer(f);
        else if (e.statusCode) await supprimer(marque);
        log('  Alerte MajorDoc non remise' + (e.statusCode ? ' (HTTP ' + e.statusCode + ')' : '') + '.');
      }
    }
  } catch { log('  Alertes MajorDoc indisponibles.'); }
}
