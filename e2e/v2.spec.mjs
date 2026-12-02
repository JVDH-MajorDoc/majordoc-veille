// Parcours de lecture de la v2, au téléphone et au bureau (cf. playwright.config.mjs).
// Données : le bulletin de démonstration, construit à chaque lancement.
import { test, expect } from '@playwright/test';

async function demo(request) {
  const index = await (await request.get('/data/index.json')).json();
  const date = index.jours[0].date;
  const jour = await (await request.get(`/data/${date}.json`)).json();
  return { date, jour };
}

const auBureau = (info) => info.project.name === 'bureau';
const position = (page) => page.locator('#panneau-position');
const premiere = (page) => page.locator('.vue [data-id] > a').first();

test('la racine ouvre la v2, et un ancien lien ouvre sa fiche', async ({ page, request }) => {
  const { date, jour } = await demo(request);
  const x = jour.articles[0];
  await page.goto(`/?jour=${date}&article=${encodeURIComponent(x.id)}`);
  await expect(page).toHaveURL(new RegExp(`/v2/#/b/${date}/f/`));
  await expect(page.locator('#panneau-defile .fiche-titre')).toHaveText(x.titre_fr || x.titre);
});

test('lire : ouvrir une fiche, enchaîner, compter les lues', async ({ page }, info) => {
  await page.goto('/v2/');
  await premiere(page).click();
  await expect(position(page)).toHaveText(/^1 sur \d+$/);
  await page.locator('#panneau-suite a[data-remplacer]').click();
  await expect(position(page)).toHaveText(/^2 sur \d+$/);
  await expect(page.locator('#progression')).toContainText('2 sur');
  if (!auBureau(info)) {
    await page.locator('[data-action="fermer"]').click();
    await expect(page.locator('body')).not.toHaveClass(/avec-fiche/);
    await expect(premiere(page)).toBeVisible();
  }
});

test('garder une fiche la retrouve dans « Gardés »', async ({ page }) => {
  await page.goto('/v2/');
  await premiere(page).click();
  const garder = page.locator('.panneau-barre [data-action="garder"]');
  await garder.click();
  await expect(garder).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/v2/#/gardes');
  await expect(page.locator('.vue [data-id]')).toHaveCount(1);
});

test('rechercher surligne les mots trouvés', async ({ page, request }) => {
  const { jour } = await demo(request);
  const mot = (jour.articles[0].titre_fr || '').split(/[^\p{L}]+/u).filter((m) => m.length > 6)[0];
  test.skip(!mot, 'pas de mot assez long dans la démonstration');
  await page.goto('/v2/#/recherche');
  await page.locator('#champ-q').fill(mot);
  await expect(page.locator('#resultats mark').first()).toBeVisible();
});

test('au bureau : deux colonnes et navigation au clavier', async ({ page }, info) => {
  test.skip(!auBureau(info), 'deux colonnes à partir de 900 px');
  await page.goto('/v2/');
  await expect(page.locator('.panneau-attente .astuce')).toBeVisible();
  await premiere(page).click();
  await expect(position(page)).toHaveText(/^1 sur \d+$/);
  await page.keyboard.press('j');
  await expect(position(page)).toHaveText(/^2 sur \d+$/);
  await expect(page.locator('.vue [aria-current="true"]')).toHaveCount(1);
  await page.keyboard.press('ArrowLeft');
  await expect(position(page)).toHaveText(/^1 sur \d+$/);
  await page.keyboard.press('Escape');
  await expect(page.locator('body')).not.toHaveClass(/avec-fiche/);
  await expect(premiere(page)).toBeVisible();
});

test('imprimer une fiche : la fiche seule, avec sa référence', async ({ page }) => {
  await page.goto('/v2/');
  await premiere(page).click();
  await expect(position(page)).toHaveText(/^1 sur/);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.entete')).toBeHidden();
  await expect(page.locator('#vue')).toBeHidden();
  await expect(page.locator('.panneau-barre')).toBeHidden();
  await expect(page.locator('#panneau-defile .fiche-titre')).toBeVisible();
  await expect(page.locator('#panneau-defile .reference-papier')).toBeVisible();
  await expect(page.locator('#panneau-defile .references')).toBeHidden();
});

test('lectrice de l’ancienne présentation : un mot d’accueil, une seule fois', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('e2e')) { localStorage.setItem('md.lus', '["ancienne:1"]'); sessionStorage.setItem('e2e', '1'); }
  });
  await page.goto('/v2/');
  const accueil = page.locator('.vue .bienvenue');
  await expect(accueil).toBeVisible();
  await accueil.getByRole('button', { name: 'Compris' }).click();
  await expect(accueil).toHaveCount(0);
  await page.reload();
  await expect(premiere(page)).toBeVisible();
  await expect(accueil).toHaveCount(0);
});

test('nouvelle lectrice : pas de mot d’accueil', async ({ page }) => {
  await page.goto('/v2/');
  await expect(premiere(page)).toBeVisible();
  await expect(page.locator('.vue .bienvenue')).toHaveCount(0);
});

test('l’ancienne présentation reste ouverte depuis Réglages', async ({ page }) => {
  await page.goto('/v2/#/reglages');
  await page.getByRole('link', { name: 'Ouvrir l’ancienne présentation' }).click();
  await expect(page).toHaveURL(/\/ancienne\.html$/);
  await expect(page).toHaveTitle(/MajorDoc/);
  // Elle ne renvoie pas vers la v2 d'elle-même.
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/ancienne\.html/);
});

test('hors ligne : le bulletin déjà ouvert reste lisible', async ({ page, context }) => {
  await page.goto('/v2/');
  await expect(premiere(page)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  // Seconde visite : le service worker contrôle la page et garde ce qu'elle charge.
  await page.reload();
  await expect(premiere(page)).toBeVisible();
  await page.waitForFunction(async () => (await caches.keys()).includes('majordoc-donnees-1'));
  await context.setOffline(true);
  await page.reload();
  await expect(premiere(page)).toBeVisible();
  await context.setOffline(false);
});
