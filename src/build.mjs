// MajorDoc — assemblage du site.
//
// Produit un dossier `site/` prêt à déposer sur un serveur web :
//
//   site/index.html                    renvoie vers la v2 (site/v2/, cf. construireV2)
//   site/ancienne.html                 l'ancienne version, toujours servie
//   site/assets/{app.css, app.js, favicon.svg, fonts/*.woff2}
//   site/data/index.json               liste des journées disponibles
//   site/data/AAAA-MM-JJ.json          une journée
//   site/data/AAAA-MM-JJ-sources.json  les résumés d'origine de cette journée
//
// Les résumés d'origine voyagent à part, et ce n'est pas un détail d'implémentation :
// la recherche dans les archives télécharge TOUTES les journées. Embarquer les
// abstracts dans le fichier du jour aurait plus que doublé ce volume pour une
// donnée que l'on ouvre une fois sur vingt. Ce fichier-ci n'est chargé que lorsque
// la lectrice déplie « Résumé d'origine ».
//
// Publier une nouvelle journée = envoyer deux petits fichiers JSON.
// L'option --inline produit en plus un board.html totalement autonome
// (polices comprises) : un seul fichier à transmettre par mail.

import { readFile, writeFile, readdir, mkdir, copyFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { purgerAudio } from './voix.mjs';

const JOURS_INDEX = 0;   // 0 = toutes les journées conservées sur disque

export async function construire({ racine, digest, sortie, inline = false, joursIndex = JOURS_INDEX, conservation = 0, retentionAudio = 0 }) {
  const theme = path.join(racine, 'src', 'theme');
  const site = sortie ?? path.join(racine, 'site');
  const assets = path.join(site, 'assets');
  const data = path.join(site, 'data');

  await mkdir(path.join(assets, 'fonts'), { recursive: true });
  await mkdir(data, { recursive: true });

  // 1. Gabarit et ressources statiques.
  //    Le CSS et le JS sont mis en cache un mois par le serveur : sans empreinte
  //    dans l'URL, une mise à jour resterait invisible pour les lecteurs jusqu'à
  //    ce qu'ils vident leur cache à la main. On suffixe donc chaque adresse d'un
  //    condensé du contenu — il change quand le fichier change, et pas autrement.
  const css = await readFile(path.join(theme, 'app.css'), 'utf8');
  const js = await readFile(path.join(theme, 'app.js'), 'utf8');
  const empreinte = (t) => createHash('sha1').update(t).digest('hex').slice(0, 8);

  await writeFile(path.join(assets, 'app.css'), css);
  await writeFile(path.join(assets, 'app.js'), js);
  // L'ancienne version reste servie, sous ancienne.html : mêmes ressources,
  // mêmes données, mêmes réglages (localStorage est partagé).
  const ancienne = (await readFile(path.join(theme, 'index.html'), 'utf8'))
    .replace('href="assets/app.css"', `href="assets/app.css?v=${empreinte(css)}"`)
    .replace('src="assets/app.js"', `src="assets/app.js?v=${empreinte(js)}"`);
  await writeFile(path.join(site, 'ancienne.html'), ancienne);
  await writeFile(path.join(assets, 'favicon.svg'), FAVICON);
  // Icône d'écran d'accueil iOS/iPadOS : la porte d'entrée sans friction sur
  // l'appareil où la veille se lit le plus souvent.
  const icone = path.join(theme, 'apple-touch-icon.png');
  if (existsSync(icone)) await copyFile(icone, path.join(assets, 'apple-touch-icon.png'));
  // 192 et 512 px : sans elles, Android ne propose pas l'installation.
  for (const t of [192, 512]) {
    const f = path.join(theme, `icone-${t}.png`);
    if (existsSync(f)) await copyFile(f, path.join(assets, `icone-${t}.png`));
  }
  for (const f of ['manifest.webmanifest', 'sw.js']) {
    const source = path.join(theme, f);
    if (existsSync(source)) await copyFile(source, path.join(site, f));
  }
  await writeFile(path.join(site, '.htaccess'), HTACCESS);
  await writeFile(path.join(site, 'robots.txt'), 'User-agent: *\nDisallow: /\n');

  const polices = await readdir(path.join(theme, 'fonts'));
  for (const f of polices) await copyFile(path.join(theme, 'fonts', f), path.join(assets, 'fonts', f));

  // 2. Journée du jour — les résumés d'origine partent dans un fichier voisin.
  if (digest) {
    const { textesSource, ...jour } = digest;
    const aSources = textesSource && Object.keys(textesSource).length > 0;
    if (aSources) {
      jour.aSources = true;
      await writeFile(path.join(data, `${digest.date}-sources.json`), JSON.stringify(textesSource));
    }
    await writeFile(path.join(data, `${digest.date}.json`), JSON.stringify(jour));
  }

  // 3. Index des journées disponibles
  // Les journées passées ne sont jamais supprimées : 25 Ko par jour, soit 9 Mo par an.
  // Elles restent toutes accessibles depuis le sélecteur de date et la recherche
  // dans les archives. `jours_conservation` permet malgré tout de purger si besoin.
  // L'audio a sa propre rétention, bien plus courte : quelques Mo par journée
  // contre 25 Ko de texte, et personne n'écoute la fiche du mois dernier.
  await purgerAudio(path.join(data, 'audio'), retentionAudio);

  const fichiers = (await readdir(data)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse();

  if (conservation > 0) {
    const limite = new Date(Date.now() - conservation * 86400000).toISOString().slice(0, 10);
    for (const f of fichiers.filter((f) => f.slice(0, 10) < limite)) {
      await rm(path.join(data, f), { force: true });
      await rm(path.join(data, `${f.slice(0, 10)}-sources.json`), { force: true });
    }
  }

  const jours = [];
  const recherche = [], vus = new Set();
  for (const f of (conservation > 0 ? fichiers.filter((f) => f.slice(0, 10) >= new Date(Date.now() - conservation * 86400000).toISOString().slice(0, 10)) : fichiers)) {
    if (joursIndex > 0 && jours.length >= joursIndex) break;
    const d = JSON.parse(await readFile(path.join(data, f), 'utf8'));
    const nb = (d.articles ?? []).length, nbRecos = (d.recos ?? []).length;
    // Sans édito (journée vide), le panneau des archives affichait « Veille du
    // jour » sur toute une série de jours calmes : indistincts, donc illisibles.
    jours.push({ date: d.date, titre: d.edito?.titre ?? (nb + nbRecos === 0 ? 'Rien de neuf ce jour-là' : null), nb, recos: nbRecos });
    // Une même fiche peut reparaître un autre jour : seule la plus récente compte.
    for (const e of entreesRecherche(d)) if (!vus.has(e.id)) { vus.add(e.id); recherche.push(e); }
  }
  await writeFile(
    path.join(data, 'index.json'),
    JSON.stringify({ specialite: digest?.specialite ?? jours[0]?.specialite ?? '', misAJour: new Date().toISOString(), jours }, null, 2)
  );

  // Index de recherche de la v2 : une ligne courte par fiche, plutôt que de
  // télécharger toutes les journées pour chercher un mot.
  await writeFile(path.join(data, 'recherche.json'), JSON.stringify({ fiches: recherche }));
  // L'adresse du site ouvre la v2 ; sans elle (src/app absent), l'ancienne.
  const v2 = await construireV2(racine, site);
  await writeFile(path.join(site, 'index.html'), v2 ? REDIRECTION : ancienne);

  // 4. Fichier autonome facultatif
  let fichierInline = null;
  if (inline && digest) {
    fichierInline = path.join(racine, 'board.html');
    await writeFile(fichierInline, await autonome({ theme, digest }));
  }

  return { site, jours: jours.length, inline: fichierInline };
}

/** Ce que la recherche de la v2 sait d'une fiche (cf. src/app/js/donnees.js). */
export function entreesRecherche(d) {
  const ligne = (x, t) => ({
    id: x.id, d: d.date, t,
    ti: t === 'r' ? (x.titre_court || x.titreOriginal || '') : (x.titre_court || x.titre_fr || x.titre || ''),
    th: x.theme ?? '',
    so: t === 'r' ? (x.organisme ?? '') : (x.journalAbrege || x.journal || ''),
    tx: x.ce_qui_change || x.accroche || '',
    k: (x.mots_cles ?? []).join(' '),
  });
  return [...(d.recos ?? []).map((r) => ligne(r, 'r')), ...(d.articles ?? []).map((a) => ligne(a, 'a'))].filter((x) => x.id);
}

/**
 * La v2 (src/app) est servie sous /v2/ ; la racine du site y renvoie. Modules
 * natifs sans outil de build : une table d'import donne à chaque fichier une
 * adresse suffixée de son empreinte, pour que le cache d'un mois ne fige rien.
 */
export async function construireV2(racine, site) {
  const app = path.join(racine, 'src', 'app');
  if (!existsSync(path.join(app, 'index.html'))) return null;
  const sortie = path.join(site, 'v2');
  await rm(sortie, { recursive: true, force: true });
  await mkdir(path.join(sortie, 'js'), { recursive: true });
  const empreinte = (t) => createHash('sha1').update(t).digest('hex').slice(0, 8);

  let css = '';
  for (const f of ['jetons.css', 'base.css', 'composants.css', 'mise-en-page.css']) {
    css += await readFile(path.join(app, 'css', f), 'utf8') + '\n';
  }
  await writeFile(path.join(sortie, 'app.css'), css);

  const imports = {};
  const parcourir = async (rel) => {
    for (const e of await readdir(path.join(app, 'js', rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { await mkdir(path.join(sortie, 'js', r), { recursive: true }); await parcourir(r); continue; }
      if (!e.name.endsWith('.js')) continue;
      const code = await readFile(path.join(app, 'js', r), 'utf8');
      await writeFile(path.join(sortie, 'js', r), code);
      imports[`./js/${r}`] = `./js/${r}?v=${empreinte(code)}`;
    }
  };
  await parcourir('');

  const html = (await readFile(path.join(app, 'index.html'), 'utf8'))
    .replace('href="app.css"', `href="app.css?v=${empreinte(css)}"`)
    .replace('src="js/main.js"', () => `src="${imports['./js/main.js']}"`)
    .replace('<!--IMPORTMAP-->', () => `<script type="importmap">${JSON.stringify({ imports })}</script>`);
  await writeFile(path.join(sortie, 'index.html'), html);
  if (existsSync(path.join(app, 'manifest.webmanifest'))) await copyFile(path.join(app, 'manifest.webmanifest'), path.join(sortie, 'manifest.webmanifest'));
  return sortie;
}

/** Assemble un HTML unique : CSS + JS + polices en base64, données inlinées. */
async function autonome({ theme, digest }) {
  let css = await readFile(path.join(theme, 'app.css'), 'utf8');
  const police = async (nom) => (await readFile(path.join(theme, 'fonts', nom))).toString('base64');
  for (const nom of await readdir(path.join(theme, 'fonts'))) {
    css = css.replaceAll(`./fonts/${nom}`, `data:font/woff2;base64,${await police(nom)}`);
  }
  const js = await readFile(path.join(theme, 'app.js'), 'utf8');
  const html = await readFile(path.join(theme, 'index.html'), 'utf8');

  // Toutes les substitutions passent par une fonction : sinon les motifs
  // « $& » présents dans le code source seraient interprétés par String.replace.
  return html
    .replace(/<link rel="preload"[^>]*>\s*/g, '')
    .replace(/<link rel="apple-touch-icon"[^>]*>\s*/g, '')
    .replace('<link rel="icon" href="assets/favicon.svg" type="image/svg+xml" />',
      () => `<link rel="icon" href="data:image/svg+xml;base64,${Buffer.from(FAVICON).toString('base64')}" />`)
    .replace('<link rel="stylesheet" href="assets/app.css" />', () => `<style>${css}</style>`)
    .replace('<script src="assets/app.js"></script>', () => `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`)
    .replace(
      /\/\*__DATA__\*\/[\s\S]*?\/\*__FIN__\*\//,
      () => '/*__DATA__*/' + JSON.stringify(digest).replace(/<\/script/gi, '<\\/script') + '/*__FIN__*/'
    );
}

/**
 * La page d'accueil du site renvoie vers la v2 (servie sous /v2/, d'où elle
 * atteint ../data, ../api et ../sw.js). La requête et le fragment suivent :
 * les liens partagés et les alertes déjà envoyées (./?jour=…&article=…)
 * ouvrent la bonne fiche, l'icône d'écran d'accueil aussi.
 */
const REDIRECTION = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>MajorDoc</title>
<meta name="robots" content="noindex" />
<meta name="color-scheme" content="light dark" />
<link rel="icon" href="assets/favicon.svg" type="image/svg+xml" />
<link rel="apple-touch-icon" href="assets/apple-touch-icon.png" />
<link rel="manifest" href="manifest.webmanifest" />
<script>location.replace('v2/' + location.search + location.hash);</script>
</head>
<body>
<p><a href="v2/">Ouvrir MajorDoc</a></p>
</body>
</html>
`;

const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="5" fill="#16324a"/>
  <path d="M6.6 23.4V8.6h3.1l5.4 9.2 5.4-9.2h3.1v14.8h-2.9v-9.3l-4.4 7.4h-2.4l-4.4-7.4v9.3z" fill="#f6f4ef"/>
</svg>`;

const HTACCESS = `# MajorDoc — en-têtes de cache
<IfModule mod_headers.c>
  <FilesMatch "\\.(woff2|css|js|svg)$">
    Header set Cache-Control "public, max-age=2592000, immutable"
  </FilesMatch>
  <FilesMatch "\\.json$">
    Header set Cache-Control "no-cache, must-revalidate"
  </FilesMatch>
  Header set X-Content-Type-Options "nosniff"
  Header set Referrer-Policy "no-referrer"
</IfModule>
<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html text/css application/javascript application/json image/svg+xml
</IfModule>
AddType font/woff2 .woff2
DirectoryIndex index.html
`;

/** « 12 480 tokens entrée · 8 231 sortie ≈ 0,19 € » — les euros si le tarif est connu. */
function coutTexte(usage, tarif) {
  let t = `${usage.entree.toLocaleString('fr-FR')} tokens entrée · ${usage.sortie.toLocaleString('fr-FR')} sortie`;
  const annexes = usage.annexesUsd ?? 0;   // le tri, facturé à un autre tarif
  if (tarif && (tarif.entree_usd_mtok || tarif.sortie_usd_mtok)) {
    const eur = ((usage.entree / 1e6) * (tarif.entree_usd_mtok ?? 0) + (usage.sortie / 1e6) * (tarif.sortie_usd_mtok ?? 0) + annexes) * (tarif.eur_usd ?? 1);
    t += eur < 0.005 && eur > 0 ? ' · moins de 0,01 €'
       : ` · ≈ ${eur.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  }
  return t;
}

export function fabriquerDigest({ config, articles, recos = [], edito, sources, sourcesFr = [], scannes, modele, usage, manquants = 0, demo = false, date, alerteHeures = 48, textesSource = null, anomalie = null, tri = null, synthese = null }) {
  return {
    date: date ?? new Date().toISOString().slice(0, 10),
    genereLe: new Date().toISOString(),
    alerteHeures,
    specialite: config?.specialite ?? '',
    // La liste officielle voyage avec la journée : le panneau « Mes thèmes »
    // propose ainsi toutes les rubriques de la spécialité, pas seulement celles
    // qui se trouvent avoir un article ce matin — une liste qui change tous les
    // jours est une liste qu'on n'apprend jamais.
    themes: Object.keys(config?.themes ?? {}),
    demo,
    modele: modele ?? null,
    scannes: scannes ?? null,
    manquants: manquants || 0,
    cout: usage ? coutTexte(usage, config?.anthropic?.tarif) : null,
    edito: edito ?? null,
    sources: sources ?? [],
    sourcesFr,
    // Sources anormalement pauvres ce jour-là (cf. anomalies.mjs) : le board
    // le dit, pour qu'une veille vide ne passe pas pour une journée creuse.
    ...(anomalie ? { anomalie } : {}),
    // Ce que le tri a relu et gardé ce matin, pour que le nombre de fiches se comprenne.
    ...(tri ? { tri } : {}),
    // Le lundi : la sélection des sept derniers jours (cf. synthese.mjs).
    ...(synthese ? { synthese } : {}),
    recos,
    articles,
    // Séparé du reste par `construire` : cf. l'en-tête de ce fichier.
    textesSource,
  };
}

export function aplatirRecos(resultats) {
  return resultats
    .map(({ element, fiche }) => ({
      id: element.id,
      organisme: element.organisme,
      sourceLabel: element.sourceLabel,
      lien: element.lien,
      date: element.date,
      titreOriginal: element.titre,
      ...fiche,
    }))
    .sort((a, b) => (b.interet ?? 0) - (a.interet ?? 0) || (b.date ?? '').localeCompare(a.date ?? ''));
}

export function aplatir(resultats) {
  return resultats
    .map(({ article, fiche }) => ({
      id: article.id,
      pmid: article.pmid,
      doi: article.doi,
      titre: article.titre,
      journal: article.journal,
      journalAbrege: article.journalAbrege,
      auteurs: article.auteurs,
      date: article.date,
      typeEtude: article.typeEtude,
      rangRevue: article.rangRevue ?? null,
      accesLibre: article.accesLibre,
      ...(article.texteIntegral ? { texteLu: true } : {}),
      liens: article.liens,
      score: article.score,
      ...(article.pertinence != null ? { pertinence: article.pertinence } : {}),
      ...(article.motifPertinence ? { motifPertinence: article.motifPertinence } : {}),
      ...fiche,
    }))
    .sort((a, b) => (b.pertinence ?? b.interet ?? 0) - (a.pertinence ?? a.interet ?? 0)
      || (b.interet ?? 0) - (a.interet ?? 0) || (b.score ?? 0) - (a.score ?? 0));
}

export { existsSync };
