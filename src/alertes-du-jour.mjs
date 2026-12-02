// MajorDoc — envoi différé des notifications à l'heure choisie par chaque lectrice.
//
// La génération du matin (run.mjs) prévient celles qui veulent l'alerte dès la
// parution, ou dont l'heure est déjà passée. Ce script, lancé toutes les quinze
// minutes par majordoc-alertes.timer, sert les autres quand leur heure arrive.
// Il ne génère rien, n'appelle aucune API payante, et ne relit que le bulletin
// du jour déjà publié : un jour sans bulletin, il se tait.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { notifierPush, jourParis } from './push.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function alertesDuJour({ racine = RACINE, maintenant = new Date(), log = console.log, envoyer } = {}) {
  const data = path.join(racine, 'site', 'data');
  const aujourdhui = jourParis(maintenant);
  let digest;
  try {
    digest = JSON.parse(await readFile(path.join(data, `${aujourdhui}.json`), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return { envoye: false, raison: 'pas de bulletin aujourd’hui' };
    throw e;
  }
  if (digest.date !== aujourdhui || digest.demo) return { envoye: false, raison: 'bulletin hors du jour' };
  await notifierPush({ racine, digest, maintenant, log, ...(envoyer ? { envoyer } : {}) });
  return { envoye: true };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  alertesDuJour().catch((e) => { console.error('Alertes du jour :', e.message); process.exitCode = 1; });
}
