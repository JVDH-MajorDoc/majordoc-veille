// Notifications web push et installation sur l'écran d'accueil.
//
// L'abonnement est celui de l'ancienne version : même service worker (/sw.js),
// même jeton (md.push), même point d'écriture (/api/push/abonnement). La v2
// ajoute l'heure d'envoi et `version: 2`, qui fait annoncer le bulletin entier
// et ouvrir la v2.

const CLE = 'md.push';

function lire() {
  try { return JSON.parse(localStorage.getItem(CLE) ?? '{}') ?? {}; } catch { return {}; }
}
function ecrire(v) {
  try { localStorage.setItem(CLE, JSON.stringify(v)); } catch { /* navigation privée */ }
}
export const reglagesPush = lire;

/* ---------- ce que permet cet appareil ---------- */

export const estIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const estInstallee = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushPossible = () => window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/**
 * Ce que l'écran Réglages doit proposer :
 *   'indisponible' · 'installer' (iPhone hors écran d'accueil) · 'refusee' · 'possible'
 */
export function situation() {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) return 'indisponible';
  if (estIOS() && !estInstallee()) return 'installer';
  if (!pushPossible()) return 'indisponible';
  if (Notification.permission === 'denied') return 'refusee';
  return 'possible';
}

/* ---------- service worker ---------- */

let pret = null;
/** Enregistre /sw.js (lecture hors ligne et notifications), une fois. */
export function enregistrerTravailleur() {
  if (!pret && window.isSecureContext && 'serviceWorker' in navigator) {
    pret = navigator.serviceWorker.register('../sw.js', { scope: '../' }).then(() => navigator.serviceWorker.ready).catch(() => null);
  }
  return pret ?? Promise.resolve(null);
}

let contexte = null;   // { reg, cle, sub }
/** À préparer avant le geste : `subscribe` doit partir du toucher, sans attente réseau. */
export async function preparerPush() {
  if (!pushPossible()) return null;
  try {
    const reg = await enregistrerTravailleur();
    if (!reg) return null;
    const r = await fetch('../api/push/cle', { cache: 'no-store' });
    if (!r.ok) return null;
    contexte = { reg, cle: (await r.json()).publique, sub: await reg.pushManager.getSubscription() };
    return contexte;
  } catch { return null; }
}

export const estActive = () => !!(contexte?.sub && lire().actif);
/** Le service d'alertes a répondu : l'interrupteur peut marcher. */
export const pushPret = () => !!contexte;

function nouveauJeton() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, '0')).join('');
}

/**
 * Active, met à jour ou coupe l'alerte de cet appareil.
 * `themes` : ceux qui déclenchent l'alerte (au moins un). `heure` : '' = dès la parution.
 */
export async function regler({ actif, themes, heure = '', mesThemes = false }) {
  if (!contexte) throw new Error('indisponible');
  const config = lire();
  const jeton = config.jeton || nouveauJeton();
  ecrire({ ...config, jeton });
  if (actif) {
    // Premier geste : la demande d'autorisation part ici, avant toute requête.
    if (!contexte.sub) contexte.sub = await contexte.reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: contexte.cle });
    const r = await fetch('../api/push/abonnement', {
      method: 'PUT',
      headers: { Authorization: 'Bearer ' + jeton, 'Content-Type': 'application/json' },
      body: JSON.stringify({ abonnement: contexte.sub, themes, version: 2, ...(heure ? { heure } : {}) }),
    });
    if (!r.ok) throw new Error(String(r.status));
  } else {
    const r = await fetch('../api/push/abonnement', { method: 'DELETE', headers: { Authorization: 'Bearer ' + jeton } });
    if (!r.ok) throw new Error(String(r.status));
    await contexte.sub?.unsubscribe().catch(() => {});
    contexte.sub = null;
  }
  ecrire({ jeton, actif, themes: actif ? themes : config.themes, heure, mesThemes });
}

/** Les heures proposées : dès la parution, puis chaque demi-heure de 6 h à 21 h. */
export function heures() {
  const h = [['', 'Dès la parution, le matin']];
  for (let m = 6 * 60; m <= 21 * 60; m += 30) {
    const v = `${String(Math.floor(m / 60)).padStart(2, '0')}:${m % 60 ? '30' : '00'}`;
    h.push([v, `${Math.floor(m / 60)} h${m % 60 ? ' 30' : ''}`]);
  }
  return h;
}

/* ---------- installation ---------- */

let invite = null;   // Android et Chrome : l'invite d'installation, gardée pour le bouton
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); invite = e; });
  window.addEventListener('appinstalled', () => { invite = null; });
}

export const installationProposable = () => !estInstallee() && (estIOS() || !!invite);
export async function installer() {
  if (!invite) return false;
  invite.prompt();
  const { outcome } = await invite.userChoice.catch(() => ({}));
  invite = null;
  return outcome === 'accepted';
}
export const inviteDisponible = () => !!invite;
