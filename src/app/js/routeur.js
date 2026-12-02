// Les adresses de l'application. Le fragment (#/…) suffit : aucun réglage
// serveur, le retour du téléphone et l'actualisation de la page fonctionnent.
//
//   #/                        bulletin le plus récent
//   #/b/2026-12-02            un bulletin
//   #/b/2026-12-02/f/<id>     une fiche de ce bulletin
//   #/b/2026-12-02/fin        fin de lecture du bulletin
//   #/recherche?q=…&f=…       recherche et anciens bulletins (f : r, ou t:<thème>)
//   #/gardes   #/gardes/f/<id>
//   #/reglages

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function analyser(hash) {
  const brut = String(hash ?? '').replace(/^#\/?/, '');
  const [chemin, requete = ''] = brut.split('?');
  const p = chemin.split('/').filter(Boolean).map((x) => {
    try { return decodeURIComponent(x); } catch { return x; }
  });
  const params = new URLSearchParams(requete);
  const q = params.get('q') ?? '';

  if (p[0] === 'b' && DATE.test(p[1] ?? '')) {
    if (p[2] === 'f' && p[3]) return { ecran: 'bulletin', date: p[1], fiche: p[3] };
    if (p[2] === 'fin') return { ecran: 'bulletin', date: p[1], fin: true };
    return { ecran: 'bulletin', date: p[1] };
  }
  if (p[0] === 'recherche') return { ecran: 'recherche', q, f: params.get('f') ?? '' };
  if (p[0] === 'gardes') return p[1] === 'f' && p[2] ? { ecran: 'gardes', fiche: p[2] } : { ecran: 'gardes' };
  if (p[0] === 'reglages') return { ecran: 'reglages' };
  return { ecran: 'bulletin', date: null };
}

export function adresse(r) {
  const id = (x) => encodeURIComponent(x);
  switch (r.ecran) {
    case 'recherche': {
      const p = new URLSearchParams();
      if (r.q) p.set('q', r.q);
      if (r.f) p.set('f', r.f);
      const s = p.toString();   // URLSearchParams.size manque aux Safari d'avant la 17
      return '#/recherche' + (s ? '?' + s : '');
    }
    case 'gardes': return r.fiche ? `#/gardes/f/${id(r.fiche)}` : '#/gardes';
    case 'reglages': return '#/reglages';
    default:
      if (!r.date) return '#/';
      return `#/b/${r.date}` + (r.fiche ? `/f/${id(r.fiche)}` : r.fin ? '/fin' : '');
  }
}

/** L'ancienne adresse partagée (./?jour=…&article=…) devient une route. */
export function depuisRequete(search) {
  const p = new URLSearchParams(search ?? '');
  const jour = p.get('jour'), article = p.get('article');
  if (!jour || !DATE.test(jour)) return null;
  return article ? { ecran: 'bulletin', date: jour, fiche: article } : { ecran: 'bulletin', date: jour };
}

/** Lien partageable : il passe aussi par l'ancienne version, qui le comprend. */
export function lienPartage(base, date, id) {
  const u = new URL('../', base);
  u.search = new URLSearchParams({ jour: date, article: id }).toString();
  return u.href;
}
