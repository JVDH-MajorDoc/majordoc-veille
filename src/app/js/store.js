// L'état propre à cet appareil : fiches lues, gardées, avis donnés, réglages.
// Les clés sont celles de la version actuelle (md.*) : passer d'une version à
// l'autre ne perd rien, puisqu'elles partagent le même site.

function stockageTolerant(stockage) {
  const repli = new Map();
  return {
    lire(k, defaut) {
      try { const v = stockage?.getItem(k); return v == null ? defaut : JSON.parse(v); } catch { return repli.has(k) ? repli.get(k) : defaut; }
    },
    ecrire(k, v) {
      try { stockage.setItem(k, JSON.stringify(v)); } catch { repli.set(k, v); }
    },
  };
}

/**
 * `coffre` (facultatif) garde une seconde copie des fiches gardées, dans
 * IndexedDB (cf. coffre.js). localStorage reste la référence tant que
 * l'ancienne version le lit et l'écrit aussi : le coffre ne sert qu'à
 * restaurer les gardés quand localStorage a été vidé.
 */
export function creerStore(stockage = globalThis.localStorage, coffre = null) {
  const S = stockageTolerant(stockage);
  let gardesEnLocal = false;
  try { gardesEnLocal = stockage?.getItem('md.gardes') != null; } catch { /* stockage refusé */ }
  const ecouteurs = new Set();

  const gardesBrut = S.lire('md.gardes', {});
  const etat = {
    lus: new Set(S.lire('md.lus', [])),
    // Ancien format : liste d'identifiants sans contenu, illisible hors de sa journée.
    gardes: Array.isArray(gardesBrut) ? {} : (gardesBrut ?? {}),
    avis: S.lire('md.avis', {}),
    theme: S.lire('md.theme', 'auto'),
    taille: S.lire('md.taille', 'normale'),
    // 1 = suivi. L'ancienne valeur -1 (« en retrait ») n'a plus d'effet.
    affinites: S.lire('md.affinites', {}),
  };

  const prevenir = (quoi) => ecouteurs.forEach((f) => f(quoi));

  return {
    etat,
    ecouter(f) { ecouteurs.add(f); return () => ecouteurs.delete(f); },

    estLu: (id) => etat.lus.has(id),
    marquerLu(id, lu = true) {
      if (lu === etat.lus.has(id)) return;
      if (lu) etat.lus.add(id); else etat.lus.delete(id);
      // Borné : un an de bulletins tient largement dans 3 000 identifiants.
      S.ecrire('md.lus', [...etat.lus].slice(-3000));
      prevenir('lus');
    },

    estGarde: (id) => Object.prototype.hasOwnProperty.call(etat.gardes, id),
    basculerGarde(fiche) {
      if (this.estGarde(fiche.id)) delete etat.gardes[fiche.id];
      else etat.gardes[fiche.id] = { ...fiche, _gardeLe: new Date().toISOString().slice(0, 10) };
      S.ecrire('md.gardes', etat.gardes);
      coffre?.ecrire(etat.gardes).catch(() => {});
      prevenir('gardes');
      return this.estGarde(fiche.id);
    },
    /** À appeler une fois au démarrage. Vrai si des gardés ont été restaurés. */
    async restaurerGardes() {
      if (!coffre) return false;
      let copie;
      try { copie = await coffre.lire(); } catch { return false; }
      if (!gardesEnLocal && copie && Object.keys(copie).length) {
        etat.gardes = copie;
        S.ecrire('md.gardes', copie);
        prevenir('gardes');
        return true;
      }
      coffre.ecrire(etat.gardes).catch(() => {});
      return false;
    },
    gardes() {
      return Object.values(etat.gardes).filter((g) => !g._partiel)
        .sort((a, b) => String(b._gardeLe ?? b._jour ?? '').localeCompare(String(a._gardeLe ?? a._jour ?? '')));
    },

    avis: (id) => etat.avis[id] ?? null,
    noterAvis(id, valeur) {
      if (valeur) etat.avis[id] = valeur; else delete etat.avis[id];
      S.ecrire('md.avis', etat.avis);
      prevenir('avis');
    },

    suivis() {
      return new Set(Object.keys(etat.affinites).filter((t) => etat.affinites[t] > 0));
    },
    basculerSuivi(theme) {
      if (etat.affinites[theme] > 0) delete etat.affinites[theme]; else etat.affinites[theme] = 1;
      S.ecrire('md.affinites', etat.affinites);
      prevenir('suivis');
    },

    regler(cle, valeur) {
      etat[cle] = valeur;
      S.ecrire('md.' + cle, valeur);
      prevenir(cle);
    },
  };
}
