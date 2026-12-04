import { test, expect, devices, type APIRequestContext } from "@playwright/test";
import { addDays, parisNow } from "../../lib/shop";

// Écran « Aujourd'hui » : carte Maintenant, demandes, chiffres, quantités à sortir.
const origin = `http://127.0.0.1:${process.env.E2E_PORT || 3100}`;
const headers = { Origin: origin };
const credentials = { email: "proprietaire@example.com", password: "Une-boucherie-2026-solide!" };

test.beforeEach(async ({ request }) => {
  const setup = await request.post("/api/auth/setup", { headers, data: { ...credentials, token: "test-installation-token-only" } });
  expect([200, 403]).toContain(setup.status());
  expect((await request.post("/api/auth/login", { headers, data: credentials })).ok()).toBeTruthy();
});

/** Commande saisie à la boutique (déjà acceptée), avec des articles libres. */
async function manual(
  request: APIRequestContext,
  name: string,
  date: string,
  time: string,
  free: { name: string; quantity: string; unit: string }[],
) {
  const response = await request.post("/api/admin/orders", {
    headers,
    data: {
      requestKey: crypto.randomUUID(),
      origin: "telephone",
      name,
      phone: "06 48 11 22 33",
      email: "",
      date,
      time,
      notes: "",
      catalog: [],
      free: free.map((f) => ({ ...f, note: "" })),
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).order as { id: string };
}

test("à sortir : quantités additionnées pour aujourd’hui et pour demain", async ({ browser, request }) => {
  const stamp = Date.now();
  const roast = `Rôti essai ${stamp}`;
  const today = parisNow().date;
  await manual(request, `Atelier A ${stamp}`, today, "23:50", [{ name: roast, quantity: "1", unit: "kg" }]);
  await manual(request, `Atelier B ${stamp}`, today, "23:55", [
    { name: roast.toUpperCase(), quantity: "1.5", unit: "kg" },
    { name: `Merguez ${stamp}`, quantity: "12", unit: "piece" },
  ]);
  await manual(request, `Atelier C ${stamp}`, addDays(today, 1), "10:00", [{ name: `Gigot ${stamp}`, quantity: "2", unit: "kg" }]);
  const ctx = await browser.newContext({ ...devices["iPhone 15"], baseURL: origin, storageState: await request.storageState() });
  const page = await ctx.newPage();
  await page.goto("/admin");
  const pick = page.getByRole("region", { name: "À sortir" });
  await expect(page.getByRole("heading", { level: 1, name: /^(Bonjour|Bonsoir)$/ })).toBeVisible();
  // Voir tout : la liste peut contenir les commandes des autres tests.
  const all = pick.getByRole("button", { name: /Voir tout/ });
  if (await all.isVisible()) await all.click();
  await expect(pick.locator("li", { hasText: roast })).toContainText("2,5 kg");
  await expect(pick.locator("li", { hasText: `Merguez ${stamp}` })).toContainText("12 ×");
  await expect(pick.locator("li", { hasText: roast })).toContainText("0/2");
  await pick.getByRole("button", { name: "Demain" }).click();
  if (await all.isVisible()) await all.click();
  await expect(pick.locator("li", { hasText: `Gigot ${stamp}` })).toContainText("2 kg");
  await expect(pick.locator("li", { hasText: roast })).toHaveCount(0);
  await ctx.close();
});

test("montants masqués par défaut, affichés à la demande et mémorisés", async ({ browser, request }) => {
  const ctx = await browser.newContext({ ...devices["iPhone 15"], baseURL: origin, storageState: await request.storageState() });
  const page = await ctx.newPage();
  await page.goto("/admin");
  await expect(page.locator(".tile-money")).toHaveText("••• €");
  await page.getByRole("button", { name: "Afficher les montants" }).click();
  await expect(page.locator(".tile-money")).toHaveText(/^(\d+,\d{2}\s€|—)$/);
  await page.reload();
  await expect(page.locator(".tile-money")).toHaveText(/^(\d+,\d{2}\s€|—)$/);
  await page.getByRole("button", { name: "Masquer les montants" }).click();
  await expect(page.locator(".tile-money")).toHaveText("••• €");
  await ctx.close();
});

test("une demande s’accepte depuis l’accueil, avec possibilité d’annuler", async ({ browser, request }) => {
  const { dates } = await (await request.get("/api/creneaux")).json();
  const free = (dates as { date: string; slots: { time: string; full: boolean }[] }[]).flatMap((d) =>
    d.slots.filter((x) => !x.full).map((x) => ({ date: d.date, time: x.time })),
  );
  const slot = free[Math.floor(Math.random() * free.length)];
  const created = await request.post("/api/liste", {
    headers,
    data: {
      requestKey: crypto.randomUUID(),
      firstName: "Nora",
      lastName: `Accueil ${Date.now()}`,
      phone: "06 48 99 88 77",
      email: `accueil-${Date.now()}@example.com`,
      date: slot.date,
      time: slot.time,
      notes: "",
      items: [{ name: "Épaule d’agneau", quantity: "2", unit: "kg", preparation: "" }],
    },
  });
  expect(created.status()).toBe(201);
  const ctx = await browser.newContext({ ...devices["iPhone 15"], baseURL: origin, storageState: await request.storageState() });
  const page = await ctx.newPage();
  await page.goto("/admin");
  const strip = page.getByRole("region", { name: "Demandes à valider" });
  await expect(strip).toBeVisible();
  const first = strip.locator(".today-request").first();
  const name = (await first.locator("strong").textContent())!;
  await first.getByRole("button", { name: /Accepter la commande/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Commande acceptée" })).toContainText(name);
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Action annulée" })).toBeVisible();
  await expect(strip.locator(".today-request", { hasText: name })).toBeVisible();
  await ctx.close();
});

test("l’accueil tient sur petit téléphone et ordinateur, dans les deux thèmes", async ({ browser, request }, testInfo) => {
  for (const width of [320, 393, 1440]) {
    for (const colorScheme of ["light", "dark"] as const) {
      const ctx = await browser.newContext({ viewport: { width, height: 852 }, colorScheme, baseURL: origin, storageState: await request.storageState() });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/admin");
      await expect(page.getByRole("region", { name: "Maintenant" })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Raccourcis" }).getByRole("link")).toHaveCount(4);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      for (const box of await page
        .locator(".today-head, .now-card, .bento, .pick, .quick")
        .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect))) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      await page.screenshot({ path: testInfo.outputPath(`aujourdhui-${width}-${colorScheme}.png`) });
      expect(errors).toEqual([]);
      await ctx.close();
    }
  }
});
