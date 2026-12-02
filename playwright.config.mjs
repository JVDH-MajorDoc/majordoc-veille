// Tests de bout en bout de la v2 : npm run e2e.
// Un site de démonstration (aucun appel à l'IA, aucune clé) est construit à
// part dans .e2e-site/, puis servi par src/preview.mjs sur le port 4174.
// En local, Edge (déjà présent sous Windows) évite de télécharger un navigateur ;
// en CI, le Chromium de Playwright (npx playwright install chromium).
import { defineConfig } from '@playwright/test';

const PORT = 4174;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.CI ? undefined : 'msedge',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'telephone', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: 'bureau', use: { viewport: { width: 1280, height: 860 } } },
  ],
  webServer: {
    command: `node src/run.mjs --demo --out .e2e-site && node src/preview.mjs .e2e-site`,
    url: `http://localhost:${PORT}/v2/`,
    env: { PORT: String(PORT) },
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});
