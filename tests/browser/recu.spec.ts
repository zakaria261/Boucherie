import { test, expect, devices, type APIRequestContext } from "@playwright/test";

// Reçu en image (WhatsApp), adresse cliquable, avis Google, renvoi d'e-mail.
const origin = `http://127.0.0.1:${process.env.E2E_PORT || 3100}`;
const auth = { email: "proprietaire@example.com", password: "Une-boucherie-2026-solide!" };
const headers = { Origin: origin };
type Mail = { to: string; subject: string; text: string };

async function owner(request: APIRequestContext) {
  const setup = await request.post("/api/auth/setup", { headers, data: { ...auth, token: "test-installation-token-only" } });
  if (setup.status() !== 200) expect(setup.status()).toBe(403);
  expect((await request.post("/api/auth/login", { headers, data: auth })).ok()).toBeTruthy();
}

async function order(request: APIRequestContext, email: string) {
  const { dates } = await (await request.get("/api/creneaux")).json();
  const free = (dates as { date: string; slots: { time: string; full: boolean }[] }[]).flatMap((d) =>
    d.slots.filter((x) => !x.full).map((x) => ({ date: d.date, time: x.time })),
  );
  const slot = free[Math.floor(Math.random() * free.length)];
  const response = await request.post("/api/liste", {
    headers,
    data: {
      requestKey: crypto.randomUUID(),
      firstName: "Élodie",
      lastName: "Corroyer",
      phone: "06 44 55 66 77",
      email,
      date: slot.date,
      time: slot.time,
      notes: "Couper en deux",
      items: [{ name: "Côte de bœuf maturée", quantity: "1", unit: "kg", preparation: "" }],
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string; token: string };
}

test("reçu en image : lisible, privé, en aperçu du lien de suivi", async ({ request }) => {
  const { token } = await order(request, `recu-${Date.now()}@example.com`);
  const png = await request.get(`/api/documents/recu/${token}`);
  expect(png.status()).toBe(200);
  expect(png.headers()["content-type"]).toContain("image/png");
  const bytes = await png.body();
  // Signature PNG et largeur 1080 px (format téléphone).
  expect(bytes.subarray(1, 4).toString()).toBe("PNG");
  expect(bytes.readUInt32BE(16)).toBe(1080);
  expect((await request.get(`/api/documents/recu/${"0".repeat(48)}`)).status()).toBe(404);
  expect((await request.get("/api/documents/recu/pas-un-jeton")).status()).toBe(404);
  // Le lien de suivi montre le reçu en aperçu (WhatsApp, Messages).
  const html = await (await request.get(`/commande/suivi/${token}`)).text();
  expect(html).toMatch(new RegExp(`property="og:image" content="[^"]*/api/documents/recu/${token}"`));
});

test("dans l’app : section Reçu, envoi au client, renvoi de l’e-mail", async ({ browser, request }) => {
  const email = `app-recu-${Date.now()}@example.com`;
  const { id } = await order(request, email);
  await owner(request);
  const ctx = await browser.newContext({ ...devices["iPhone 15"], baseURL: origin, storageState: await request.storageState() });
  const app = await ctx.newPage();
  const errors: string[] = [];
  app.on("pageerror", (e) => errors.push(e.message));
  await app.goto(`/admin/commandes/${id}`);
  const receipt = app.getByRole("link", { name: `Voir le reçu de la commande ${id}` });
  await expect(receipt).toBeVisible();
  await expect(app.getByRole("button", { name: /Envoyer le reçu/ })).toBeVisible();
  const wa = app.getByRole("link", { name: /Écrire au client sur WhatsApp/ });
  await expect(wa).toHaveAttribute("href", /^https:\/\/wa\.me\/33644556677\?text=.*commande%2Fsuivi%2F[a-f0-9]{48}/);
  // Renvoi de l'e-mail de l'étape en cours.
  const before = ((await (await request.get("/api/outbox")).json()) as Mail[]).filter((m) => m.to === email).length;
  await app.getByRole("button", { name: "Envoyer l’e-mail de suivi au client" }).click();
  await expect(app.getByRole("status").filter({ hasText: "E-mail envoyé" })).toBeVisible();
  const after = ((await (await request.get("/api/outbox")).json()) as Mail[]).filter((m) => m.to === email);
  expect(after.length).toBe(before + 1);
  // Actions regroupées, suppression comprise (propriétaire).
  const actions = app.getByRole("region", { name: "Actions" }).or(app.locator("section", { has: app.getByRole("heading", { name: "Actions" }) }));
  await expect(actions.getByRole("button", { name: /Annuler la commande/ })).toBeVisible();
  await expect(actions.getByRole("button", { name: /Supprimer définitivement/ })).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();
});

test("adresse cliquable vers la fiche Maps, avis Google depuis l’app", async ({ browser, request }) => {
  const page = await (await browser.newContext({ baseURL: origin })).newPage();
  await page.goto("/contact");
  const address = page.locator(".contact-list a", { hasText: "rue d’Abbeville" });
  await expect(address).toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Boucherie%20du%20Faubourg%2C%206%20rue/);
  // Sans lien d'avis renseigné : la fiche Google Maps de la boutique.
  const review = page.getByRole("link", { name: /Laisser un avis Google/ });
  await expect(review).toHaveAttribute("href", /google\.com\/maps\/search/);
  // Lien d'avis renseigné dans l'app : utilisé partout.
  await owner(request);
  const app = await (await browser.newContext({ baseURL: origin, storageState: await request.storageState() })).newPage();
  await app.goto("/admin/plus/boutique");
  await app.getByLabel("Lien des avis Google").fill("https://exemple.com/avis");
  await app.getByRole("button", { name: "Enregistrer les modifications" }).click();
  await expect(app.getByText("Lien des avis Google invalide", { exact: false })).toBeVisible();
  await app.getByLabel("Lien des avis Google").fill("https://g.page/r/CbX-faubourg/review");
  await app.getByRole("button", { name: "Enregistrer les modifications" }).click();
  await expect(app.getByRole("status").filter({ hasText: "enregistrées" })).toBeVisible();
  await page.goto("/contact");
  await expect(page.getByRole("link", { name: /Laisser un avis Google/ })).toHaveAttribute("href", "https://g.page/r/CbX-faubourg/review");
});
