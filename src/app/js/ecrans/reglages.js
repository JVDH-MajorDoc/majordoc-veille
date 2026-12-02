// Réglages : une seule page, dans l'ordre où on les cherche. Aucun champ
// libre : rien de ce qui est réglé ici ne concerne un patient.

import { esc, dateLongue, pluriel } from '../format.js';
import { chargerIndex, chargerJour } from '../donnees.js';
import { estProtege } from '../coffre.js';
import { guideInstallation } from '../gabarits.js';
import * as N from '../notifications.js';

const segments = (cle, valeur, options, etiquette) => `<div class="segments" role="group" aria-label="${esc(etiquette)}">` +
  options.map(([v, mot]) => `<button type="button" data-regler="${cle}" data-valeur="${v}" aria-pressed="${v === valeur}">${mot}</button>`).join('') + '</div>';

let themesDuJour = [];

function blocNotifications(ctx) {
  const sit = N.situation();
  const entete = '<section class="reglage" id="reglage-notif"><h2>Notification</h2>';
  if (sit === 'installer') {
    return entete + '<p>Sur iPhone, l’alerte du bulletin ne fonctionne que depuis l’icône de l’écran d’accueil.</p>' +
      guideInstallation({ ios: true, gardes: ctx.store.gardes().length }) + '</section>';
  }
  if (sit === 'indisponible') return entete + '<p>Ce navigateur ne permet pas les notifications. La lecture, elle, fonctionne normalement.</p></section>';
  if (sit === 'refusee') return entete + '<p>Les notifications de MajorDoc ont été refusées sur cet appareil. Pour les autoriser : réglages du téléphone, puis MajorDoc, puis Notifications.</p></section>';

  if (!N.pushPret()) return entete + '<p>Le service d’alertes ne répond pas pour l’instant (hors ligne ?). Réessayez plus tard ; la lecture n’en dépend pas.</p></section>';
  const config = N.reglagesPush();
  const actif = N.estActive();
  const suivis = ctx.store.suivis();
  return entete +
    '<p>Une alerte par jour au plus, et seulement les jours où une publication prioritaire est parue. Un jour calme, rien.</p>' +
    '<div class="interrupteurs">' +
      `<label class="interrupteur"><span>Prévenir quand le bulletin est prêt</span><input type="checkbox" role="switch" id="notif-actif"${actif ? ' checked' : ''}></label>` +
    '</div>' +
    `<div class="notif-details"${actif ? '' : ' hidden'}>` +
      '<label class="champ-ligne"><span>Heure</span><select id="notif-heure">' +
        N.heures().map(([v, mot]) => `<option value="${v}"${v === (config.heure ?? '') ? ' selected' : ''}>${mot}</option>`).join('') +
      '</select></label>' +
      '<div class="interrupteurs">' +
        `<label class="interrupteur"><span>Seulement mes thèmes suivis${suivis.size ? '' : ' <small>(aucun choisi)</small>'}</span>` +
        `<input type="checkbox" role="switch" id="notif-mes-themes"${config.mesThemes && suivis.size ? ' checked' : ''}${suivis.size ? '' : ' disabled'}></label>` +
      '</div>' +
    '</div>' +
    '<p class="vote-statut" role="status" id="notif-statut"></p></section>';
}

export async function rendre(ctx) {
  const { etat } = ctx.store;
  let index = null;
  try {
    index = await chargerIndex();
    const dernier = index.jours?.[0]?.date;
    if (dernier) themesDuJour = (await chargerJour(dernier)).themes ?? [];
  } catch { /* hors ligne : on règle le reste */ }
  await N.preparerPush();
  const suivis = ctx.store.suivis();
  const nbGardes = ctx.store.gardes().length;
  const protege = await estProtege();

  return '<div id="reglages"><header class="ecran-tete"><h1 class="ecran-titre">Réglages</h1><p class="meta">Pour cet appareil</p></header>' +
    blocNotifications(ctx) +
    (themesDuJour.length ? '<section class="reglage"><h2>Mes thèmes</h2>' +
      '<p>Touchez ceux que vous suivez : leurs publications passent avant le reste du bulletin. Rien n’est jamais masqué.</p>' +
      '<div class="pastilles" role="group" aria-label="Thèmes suivis">' + themesDuJour.map((t) =>
        `<button type="button" class="puce" data-suivi="${esc(t)}" aria-pressed="${suivis.has(t)}">${esc(t)}</button>`).join('') +
      '</div></section>' : '') +
    '<section class="reglage"><h2>Apparence</h2>' +
      segments('theme', etat.theme, [['auto', 'Automatique'], ['light', 'Clair'], ['dark', 'Sombre']], 'Apparence') + '</section>' +
    '<section class="reglage"><h2>Taille du texte</h2>' +
      segments('taille', etat.taille, [['petite', 'A−'], ['normale', 'A'], ['grande', 'A+'], ['tres-grande', 'A++']], 'Taille du texte') + '</section>' +
    (N.inviteDisponible() ? `<section class="reglage">${guideInstallation({ invite: true })}</section>` : '') +
    '<section class="reglage"><h2>Mes données</h2>' +
      '<p>Fiches lues, gardées et réglages restent sur cet appareil : rien n’est envoyé, hormis les avis donnés sur les fiches.' +
      (protege === true ? ' Le navigateur s’est engagé à ne pas les effacer de lui-même.' : protege === false && N.estIOS() && !N.estInstallee()
        ? ' Sur iPhone, ajouter MajorDoc à l’écran d’accueil les protège de l’effacement automatique de Safari.' : '') + '</p>' +
      (nbGardes ? `<button type="button" class="bouton" data-action="ris-gardes">Exporter mes ${pluriel(nbGardes, 'fiche gardée', 'fiches gardées')} (RIS)</button>` : '') +
    '</section>' +
    '<section class="reglage"><h2>À propos</h2><div class="texte-apropos">' +
      `<p>Veille bibliographique${index?.specialite ? ' en ' + esc(index.specialite.toLowerCase()) : ''}, résumée en français à partir des résumés publiés et, quand il est libre, du texte intégral.</p>` +
      (index?.misAJour ? `<p>Dernière publication : ${esc(dateLongue(index.misAJour.slice(0, 10)))}.</p>` : '') +
      '<p>Les fiches sont rédigées automatiquement : elles orientent la lecture, elles ne remplacent pas la source.</p>' +
      '<p><a href="../ancienne.html">Ouvrir l’ancienne présentation</a> : mêmes bulletins, mêmes fiches lues et gardées.</p>' +
    '</div></section></div>';
}

/** Les thèmes que l'alerte surveille : les suivis si demandé, sinon tous. */
function themesAlerte(ctx, mesThemes) {
  const suivis = [...ctx.store.suivis()];
  return mesThemes && suivis.length ? suivis : themesDuJour;
}

async function appliquerNotif(ctx, { actif }) {
  const statut = document.getElementById('notif-statut');
  const interrupteur = document.getElementById('notif-actif');
  const heure = document.getElementById('notif-heure')?.value ?? '';
  const mesThemes = !!document.getElementById('notif-mes-themes')?.checked;
  const themes = themesAlerte(ctx, mesThemes);
  if (actif && !themes.length) { statut.textContent = 'Thèmes indisponibles : réessayez une fois en ligne.'; interrupteur.checked = false; return; }
  interrupteur.disabled = true;
  statut.textContent = '';
  try {
    await N.regler({ actif, themes, heure, mesThemes });
    document.querySelector('.notif-details').hidden = !actif;
    statut.textContent = !actif ? 'Alerte coupée sur cet appareil.'
      : heure ? `Alerte à ${heure.replace(':00', ' h').replace(':30', ' h 30').replace(/^0/, '')}, les jours où une priorité est parue.`
      : 'Alerte dès la parution, les jours où une priorité est parue.';
  } catch {
    interrupteur.checked = N.estActive();
    document.querySelector('.notif-details').hidden = !interrupteur.checked;
    statut.textContent = typeof Notification !== 'undefined' && Notification.permission === 'denied'
      ? 'L’accès aux notifications a été refusé sur cet appareil.'
      : 'Réglage non enregistré. Réessayez dans un instant.';
  } finally { interrupteur.disabled = false; }
}

/** Les thèmes suivis ont changé : l'alerte qui s'y limite suit. */
function suivisModifies(ctx) {
  const c = N.reglagesPush();
  if (!N.estActive() || !c.mesThemes) return;
  N.regler({ actif: true, themes: themesAlerte(ctx, true), heure: c.heure ?? '', mesThemes: true }).catch(() => {});
}

export function brancher(ctx) {
  const vue = document.getElementById('reglages');
  vue.addEventListener('click', (e) => {
    const b = e.target.closest('[data-regler]');
    if (b) {
      ctx.store.regler(b.dataset.regler, b.dataset.valeur);
      b.parentNode.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      return;
    }
    const t = e.target.closest('[data-suivi]');
    if (t) {
      ctx.store.basculerSuivi(t.dataset.suivi);
      t.setAttribute('aria-pressed', String(ctx.store.suivis().has(t.dataset.suivi)));
      const mes = document.getElementById('notif-mes-themes');
      if (mes) {
        const aucun = !ctx.store.suivis().size;
        mes.disabled = aucun;
        if (aucun) mes.checked = false;
      }
      suivisModifies(ctx);
    }
  });
  vue.addEventListener('change', (e) => {
    if (e.target.id === 'notif-actif') appliquerNotif(ctx, { actif: e.target.checked });
    else if (e.target.id === 'notif-heure' || e.target.id === 'notif-mes-themes') appliquerNotif(ctx, { actif: true });
  });
}
