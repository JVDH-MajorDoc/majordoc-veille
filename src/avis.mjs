#!/usr/bin/env node
// MajorDoc — l'avis des médecins sur les fiches : utile, ou hors sujet.
//
// C'est la seule information que personne d'autre ne peut donner à l'outil : ce
// qui a vraiment servi. Elle alimente le tri du lendemain (triage.mjs) sous forme
// d'exemples, sans réglage à maintenir à la main.
//
// Un petit service local reçoit ces avis (nginx lui transmet /api/avis). Le site
// est public et sans compte, d'où une conception qui n'a rien à protéger :
//   · on ne stocke qu'un identifiant d'article déjà publié et un avis — aucun
//     texte libre, aucune adresse, aucun identifiant de lecteur ;
//   · un avis pèse peu : quelques exemples parmi d'autres, sur le jugement d'un
//     modèle, et sans effet sur ce qui est déjà publié ;
//   · le journal est borné en taille, le service n'écrit que dans data/.

import http from 'node:http';
import { appendFile, readFile, readdir, stat, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { traiterPush } from './push.mjs';

const VALEURS = new Set(['utile', 'hors_sujet']);
const TAILLE_MAX_CORPS = 1024;
const TAILLE_MAX_JOURNAL = 4 * 1024 * 1024;
const JOURS_CONNUS = 120;
const FRAICHEUR_IDS_MS = 10 * 60000;
const JOUR = /^\d{4}-\d{2}-\d{2}\.json$/;

const journalAvis = (racine) => path.join(racine, 'data', 'avis.jsonl');

/** Le bilan des avis : Map id → { utile, hors_sujet, dernier }. */
export async function lireAvis(racine) {
  const bilan = new Map();
  let contenu;
  try { contenu = await readFile(journalAvis(racine), 'utf8'); } catch { return bilan; }
  for (const ligne of contenu.split('\n')) {
    if (!ligne) continue;
    let e;
    try { e = JSON.parse(ligne); } catch { continue; }
    if (!VALEURS.has(e.avis)) continue;
    const b = bilan.get(e.id) ?? { utile: 0, hors_sujet: 0, dernier: '' };
    b[e.avis] = Math.max(0, b[e.avis] + (e.d === -1 ? -1 : 1));
    if (e.t > b.dernier) b.dernier = e.t;
    bilan.set(e.id, b);
  }
  return bilan;
}

/** Les journées publiées, de la plus récente à la plus ancienne. */
async function journees(dossierData, jours) {
  let noms;
  try { noms = await readdir(dossierData); } catch { return []; }
  const out = [];
  for (const n of noms.filter((x) => JOUR.test(x)).sort().reverse().slice(0, jours)) {
    try { out.push(JSON.parse(await readFile(path.join(dossierData, n), 'utf8'))); } catch { /* journée illisible : ignorée */ }
  }
  return out;
}

/** Les titres les plus récents jugés utiles et hors sujet, pour calibrer le tri. */
export async function exemplesAvis(racine, dossierData, { max = 10 } = {}) {
  const bilan = await lireAvis(racine);
  const titres = new Map();
  for (const j of await journees(dossierData, JOURS_CONNUS)) {
    for (const a of j.articles ?? []) if (!titres.has(a.id)) titres.set(a.id, a.titre);
  }
  const avecTitre = [...bilan.entries()].filter(([id]) => titres.has(id))
    .sort((a, b) => b[1].dernier.localeCompare(a[1].dernier));
  const choisir = (test) => avecTitre.filter(([, b]) => test(b)).slice(0, max).map(([id]) => titres.get(id));
  return {
    utiles: choisir((b) => b.utile > b.hors_sujet),
    horsSujet: choisir((b) => b.hors_sujet > b.utile),
  };
}

/** Un corps de requête valide, ou null. `avis` et `avant` : l'avis posé et celui qu'il remplace. */
export function lireCorps(texte) {
  let c;
  try { c = JSON.parse(texte); } catch { return null; }
  if (typeof c?.id !== 'string' || !c.id || c.id.length > 200) return null;
  const avis = c.avis ?? null, avant = c.avant ?? null;
  if (avis !== null && !VALEURS.has(avis)) return null;
  if (avant !== null && !VALEURS.has(avant)) return null;
  if (avis === avant) return null;
  return { id: c.id, avis, avant };
}

export function creerServeur({ racine, dossierData = path.join(racine, 'site', 'data') }) {
  let connus = new Set(), chargeLe = 0;

  async function connu(id) {
    if (Date.now() - chargeLe > FRAICHEUR_IDS_MS || !connus.has(id)) {
      if (Date.now() - chargeLe > 30000) {
        const ids = new Set();
        for (const j of await journees(dossierData, JOURS_CONNUS)) {
          for (const x of [...(j.articles ?? []), ...(j.recos ?? [])]) ids.add(x.id);
        }
        connus = ids;
        chargeLe = Date.now();
      }
    }
    return connus.has(id);
  }

  async function enregistrer({ id, avis, avant }) {
    const f = journalAvis(racine);
    if (existsSync(f) && (await stat(f)).size > TAILLE_MAX_JOURNAL) return 507;
    await mkdir(path.dirname(f), { recursive: true });
    const t = new Date().toISOString();
    const lignes = [];
    if (avant) lignes.push(JSON.stringify({ t, id, avis: avant, d: -1 }));
    if (avis) lignes.push(JSON.stringify({ t, id, avis, d: 1 }));
    await appendFile(f, `${lignes.join('\n')}\n`);
    return 204;
  }

  return http.createServer((req, res) => {
    const fin = (code) => { res.writeHead(code).end(); };
    if (req.url.startsWith('/api/push/')) return void traiterPush(req, res, racine);
    if (req.method !== 'POST' || req.url !== '/api/avis') return fin(404);
    if (!/^application\/json/.test(req.headers['content-type'] ?? '')) return fin(415);
    // Un autre site ne doit pas pouvoir faire voter le navigateur d'un lecteur.
    const origine = req.headers.origin;
    if (origine) {
      let hote = '';
      try { hote = new URL(origine).host; } catch { /* origine illisible : refusée ci-dessous */ }
      if (hote !== req.headers.host) return fin(403);
    }
    let corps = '', trop = false;
    req.setEncoding('utf8');
    req.on('data', (d) => {
      corps += d;
      if (corps.length > TAILLE_MAX_CORPS) { trop = true; req.destroy(); }
    });
    req.on('end', async () => {
      if (trop) return;
      try {
        const c = lireCorps(corps);
        if (!c) return fin(400);
        if (!(await connu(c.id))) return fin(404);
        fin(await enregistrer(c));
      } catch {
        fin(500);
      }
    });
    req.on('error', () => {});
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const port = Number(process.env.AVIS_PORT) || 8787;
  creerServeur({ racine }).listen(port, '127.0.0.1', () => console.log(`  Avis des lecteurs : 127.0.0.1:${port}`));
}
