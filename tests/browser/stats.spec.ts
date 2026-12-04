import { test, expect, devices, request as playwrightRequest, type Page } from "@playwright/test";

// Mesure d'audience anonyme et écran « Statistiques ».
const origin = `http://127.0.0.1:${process.env.E2E_PORT || 3100}`;
const headers = { Origin: origin };
const credentials = { email: "proprietaire@example.com", password: "Une-boucherie-2026-solide!" };
const iphone = devices["iPhone 15"];

test.beforeEach(async ({ request }) => {
  const setup = await request.post("/api/auth/setup", { headers, data: { ...credentials, token: "test-installation-token-only" } });
  expect([200, 403]).toContain(setup.status());
  expect((await request.post("/api/auth/login", { headers, data: credentials })).ok()).toBeTruthy();
});

/** Un visiteur ordinaire (Safari sur iPhone), distinct des autres tests. */
const visitorAgent = (label: string) => `${iphone.userAgent} Visiteur/${label}-${Date.now()}`;
const measured = (page: Page) =>
  page.waitForResponse((r) => r.url().endsWith("/api/mesure") && r.request().method() === "POST");

test("un visiteur est compté en direct, ses clics de contact aussi", async ({ browser, request }) => {
  const visitor = await browser.newContext({ ...iphone, baseURL: origin, userAgent: visitorAgent("contact") });
  const site = await visitor.newPage();
  const seen = measured(site);
  await site.goto("/contact");
  expect((await seen).status()).toBe(204);
  // Clic sur « Appeler » (la composition du numéro est bloquée pour le test).
  const clicked = measured(site);
  await site
    .locator('a[href^="tel:"]')
    .first()
    .evaluate((a: HTMLAnchorElement) => {
      a.addEventListener("click", (e) => e.preventDefault());
      a.click();
    });
  expect(JSON.parse((await clicked).request().postData() || "{}")).toMatchObject({ t: "clic", kind: "appel" });

  const ctx = await browser.newContext({ ...iphone, baseURL: origin, storageState: await request.storageState() });
  const app = await ctx.newPage();
  await app.goto("/admin/statistiques");
  await expect(app.getByRole("heading", { name: "Statistiques" })).toBeVisible();
  await expect(app.getByRole("region", { name: "En direct" })).toContainText(/\d+ personnes? sur le site/);
  await app.getByRole("button", { name: "Aujourd’hui", exact: true }).click();
  await expect(app.getByRole("button", { name: "Aujourd’hui", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(app.locator(".stats-caption")).toContainText("comparé à hier à la même heure");
  const siteGroup = app.getByRole("region", { name: "Site", exact: true });
  const visitorsRow = siteGroup.locator(".stat-row").filter({ has: app.locator(".stat-label", { hasText: /^Visiteurs$/ }) });
  await expect(visitorsRow.locator(".stat-value strong")).toHaveText(/^[1-9]\d*$/);
  await expect(app.getByRole("region", { name: "Contacts depuis le site" })).toContainText(/Appels [1-9]/);
  await expect(app.getByRole("region", { name: "D’où viennent les visiteurs" })).toContainText("Accès direct");
  await ctx.close();
  await visitor.close();
});

test("robots, équipe connectée et refus de la mesure ne sont pas comptés", async ({ browser, request }) => {
  const online = async () => (await (await request.get("/api/admin/statistiques")).json()).live.online as number;
  const before = await online();

  // Un robot et l'équipe connectée : réponse 204, mais rien n'est compté.
  const bot = await playwrightRequest.newContext({ baseURL: origin, userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)" });
  expect((await bot.post("/api/mesure", { headers, data: { t: "vue", path: "/" } })).status()).toBe(204);
  await bot.dispose();
  expect((await request.post("/api/mesure", { headers, data: { t: "vue", path: "/" } })).status()).toBe(204);
  // « Ne pas me pister » du navigateur.
  const gpc = await playwrightRequest.newContext({ baseURL: origin, userAgent: visitorAgent("gpc"), extraHTTPHeaders: { "Sec-GPC": "1" } });
  expect((await gpc.post("/api/mesure", { headers, data: { t: "vue", path: "/" } })).status()).toBe(204);
  await gpc.dispose();
  // Un autre site ne peut pas envoyer de mesures.
  const foreign = await playwrightRequest.newContext({ baseURL: origin, userAgent: visitorAgent("ailleurs") });
  expect((await foreign.post("/api/mesure", { headers: { Origin: "https://exemple.org" }, data: { t: "vue" } })).status()).toBe(204);
  expect(await online()).toBe(before);

  // Un visiteur ordinaire, lui, est compté.
  const person = await playwrightRequest.newContext({ baseURL: origin, userAgent: visitorAgent("personne") });
  await person.post("/api/mesure", { headers, data: { t: "vue", path: "/" } });
  await person.dispose();
  expect(await online()).toBe(before + 1);

  // Refus depuis la page Informations : plus aucun envoi sur ce navigateur.
  const visitor = await browser.newContext({ ...iphone, baseURL: origin, userAgent: visitorAgent("refus") });
  const page = await visitor.newPage();
  await page.goto("/informations");
  await expect(page.getByRole("heading", { name: "Mesure d’audience" })).toBeVisible();
  await page.getByRole("button", { name: "Ne pas être compté" }).click();
  await expect(page.getByText("Vos visites ne sont plus comptées sur ce navigateur.")).toBeVisible();
  let sent = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/mesure")) sent++;
  });
  await page.goto("/boutique");
  await page.waitForLoadState("networkidle");
  expect(sent).toBe(0);
  await page.goto("/informations");
  await expect(page.getByRole("button", { name: "Accepter de nouveau la mesure" })).toBeVisible();
  await visitor.close();

  // Les chiffres sont réservés au propriétaire connecté.
  const anonymous = await playwrightRequest.newContext({ baseURL: origin });
  expect((await anonymous.get("/api/admin/statistiques")).status()).toBe(401);
  await anonymous.dispose();
});

test("l’accueil résume le site et ouvre les statistiques", async ({ browser, request }) => {
  const ctx = await browser.newContext({ ...iphone, baseURL: origin, storageState: await request.storageState() });
  const page = await ctx.newPage();
  await page.goto("/admin");
  const card = page.getByRole("link", { name: "Statistiques : site et boutique" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("En ligne");
  await expect(card).toContainText("CA potentiel");
  await expect(card.locator(".site-cell-value").nth(1)).toHaveText("••• €");
  await card.click();
  await expect(page).toHaveURL(/\/admin\/statistiques$/);
  await expect(page.getByRole("region", { name: "CA potentiel" })).toBeVisible();
  await ctx.close();
});

test("les statistiques tiennent sur petit téléphone et ordinateur, dans les deux thèmes", async ({ browser, request }, testInfo) => {
  for (const width of [320, 393, 1440]) {
    for (const colorScheme of ["light", "dark"] as const) {
      const ctx = await browser.newContext({ viewport: { width, height: 852 }, colorScheme, baseURL: origin, storageState: await request.storageState() });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/admin/statistiques");
      await expect(page.getByRole("region", { name: "Ventes" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`statistiques-${width}-${colorScheme}.png`) });
      expect(errors).toEqual([]);
      await ctx.close();
    }
  }
});
