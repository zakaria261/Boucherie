import { test, expect, devices, type APIRequestContext } from "@playwright/test";

// E-mails de suivi, espace client par code, annulation par le client,
// ménage des commandes de test, réseaux sociaux.
const origin = `http://127.0.0.1:${process.env.E2E_PORT || 3100}`;
const auth = { email: "proprietaire@example.com", password: "Une-boucherie-2026-solide!" };
const headers = { Origin: origin };
type Mail = { to: string; subject: string; text: string };

async function owner(request: APIRequestContext) {
  const setup = await request.post("/api/auth/setup", { headers, data: { ...auth, token: "test-installation-token-only" } });
  if (setup.status() !== 200) expect(setup.status()).toBe(403);
  expect((await request.post("/api/auth/login", { headers, data: auth })).ok()).toBeTruthy();
}
const outbox = async (request: APIRequestContext, to: string) =>
  ((await (await request.get("/api/outbox")).json()) as Mail[]).filter((m) => m.to === to);

/** Une liste de courses passée par l'API, avec un e-mail et un téléphone propres au test. */
let used = 0;
async function placeList(request: APIRequestContext, email: string, phone: string) {
  // Chaque commande de test prend son propre créneau libre (capacité par créneau).
  const { dates } = await (await request.get("/api/creneaux")).json();
  const free = (dates as { date: string; slots: { time: string; full: boolean }[] }[]).flatMap((d) =>
    d.slots.filter((x) => !x.full).map((x) => ({ date: d.date, time: x.time })),
  );
  const slot = free[(used++ * 7) % free.length];
  const response = await request.post("/api/liste", {
    headers,
    data: {
      requestKey: crypto.randomUUID(),
      firstName: "Inès",
      lastName: "Moreau",
      phone,
      email,
      date: slot.date,
      time: slot.time,
      notes: "",
      items: [{ name: "Gigot d’agneau", quantity: "1", unit: "kg", preparation: "" }],
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string; token: string };
}

test("e-mail obligatoire, puis un e-mail à chaque étape de la commande", async ({ request }) => {
  const { dates } = await (await request.get("/api/creneaux")).json();
  const missing = await request.post("/api/liste", {
    headers,
    data: {
      requestKey: crypto.randomUUID(),
      firstName: "Sans",
      lastName: "Adresse",
      phone: "06 70 00 00 01",
      email: "",
      date: dates[0].date,
      time: dates[0].slots[0].time,
      notes: "",
      items: [{ name: "Merguez", quantity: "1", unit: "kg", preparation: "" }],
    },
  });
  expect(missing.status()).toBe(400);
  expect((await missing.json()).error).toMatch(/adresse e-mail/);

  const email = `suivi-${Date.now()}@example.com`;
  const order = await placeList(request, email, "06 70 00 00 02");
  let mails = await outbox(request, email);
  expect(mails[0].subject).toBe(`Nous avons bien reçu votre commande · ${order.id}`);
  expect(mails[0].text).toContain(`/commande/suivi/${order.token}`);
  expect(mails[0].text).toContain("Gigot d’agneau");

  await owner(request);
  for (const status of ["Acceptée", "En préparation", "Prête"]) {
    const current = (await (await request.get("/api/admin/orders")).json()).orders.find((o: { id: string }) => o.id === order.id);
    const changed = await request.patch(`/api/admin/orders/${order.id}`, { headers, data: { status, updatedAt: current.updatedAt } });
    expect(changed.status()).toBe(200);
    expect((await changed.json()).order.emails[status]).toBe("sent");
  }
  mails = await outbox(request, email);
  expect(mails.map((m) => m.subject.split(" · ")[0])).toEqual([
    "Votre commande est prête",
    "Votre commande est en préparation",
    "Votre commande est confirmée",
    "Nous avons bien reçu votre commande",
  ]);
});

test("espace client : code par e-mail, commandes retrouvées sur un autre appareil", async ({ browser, request }) => {
  const email = `compte-${Date.now()}@example.com`;
  const order = await placeList(request, email, "06 70 00 00 03");
  // Autre appareil, sans aucune commande mémorisée.
  const ctx = await browser.newContext({ ...devices["iPhone 15"], baseURL: origin });
  const page = await ctx.newPage();
  await page.goto("/mes-commandes");
  await expect(page.getByText("Aucune commande sur cet appareil.")).toBeVisible();
  await page.getByLabel("Adresse e-mail").fill(email.toUpperCase());
  await page.getByRole("button", { name: "Recevoir mon code" }).click();
  await expect(page.getByLabel(/Code reçu à/)).toBeVisible();
  const code = (await outbox(request, email))[0].subject.match(/^(\d{6})/)![1];
  // Mauvais code : refusé, sans ouvrir de session.
  await page.getByLabel(/Code reçu à/).fill(code === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "Voir mes commandes" }).click();
  await expect(page.locator(".account-card .form-error")).toContainText("Code incorrect");
  await page.getByLabel(/Code reçu à/).fill(code);
  await page.getByRole("button", { name: "Voir mes commandes" }).click();
  await expect(page.getByText(`Connecté avec ${email}`)).toBeVisible();
  const card = page.locator(".my-orders li", { hasText: order.id });
  await expect(card).toBeVisible();
  await expect(card.locator(".order-steps li.done")).toHaveCount(1);
  // La session tient au rechargement, puis se ferme.
  await page.reload();
  await expect(page.locator(".my-orders li", { hasText: order.id })).toBeVisible();
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("button", { name: "Recevoir mon code" })).toBeVisible();
  expect((await (await page.request.get("/api/compte")).json()).email).toBeNull();
  await ctx.close();
});

test("le client annule sa demande tant qu’elle n’est pas acceptée", async ({ page, request }) => {
  const email = `annule-${Date.now()}@example.com`;
  const order = await placeList(request, email, "06 70 00 00 04");
  await page.goto(`/commande/suivi/${order.token}`);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Annuler ma demande" }).click();
  await expect(page.getByRole("button", { name: "Annuler ma demande" })).toHaveCount(0);
  await expect(page.locator(".status-cancelled")).toBeVisible();
  expect((await outbox(request, email))[0].subject).toBe(`Votre commande a été annulée · ${order.id}`);
  // Une commande acceptée ne s'annule plus en ligne.
  const accepted = await placeList(request, `accepte-${Date.now()}@example.com`, "06 70 00 00 05");
  await owner(request);
  const current = (await (await request.get("/api/admin/orders")).json()).orders.find((o: { id: string }) => o.id === accepted.id);
  await request.patch(`/api/admin/orders/${accepted.id}`, { headers, data: { status: "Acceptée", updatedAt: current.updatedAt } });
  const refused = await request.post(`/api/orders/${accepted.token}`, { headers, data: { action: "annuler" } });
  expect(refused.status()).toBe(409);
});

test("ménage : le propriétaire sélectionne et supprime des commandes de test", async ({ browser, request }) => {
  const a = await placeList(request, `test-a-${Date.now()}@example.com`, "06 70 00 00 06");
  const b = await placeList(request, `test-b-${Date.now()}@example.com`, "06 70 00 00 07");
  await owner(request);
  const ctx = await browser.newContext({ ...devices["iPhone 15"], baseURL: origin, storageState: await request.storageState() });
  const app = await ctx.newPage();
  await app.goto("/admin/commandes");
  await app.getByRole("tab", { name: /À valider/ }).click();
  await app.getByRole("button", { name: /Plus d’options/ }).click();
  await app.getByRole("button", { name: /Sélectionner des commandes/ }).click();
  await app.getByRole("button", { name: new RegExp(`Sélectionner la commande ${a.id}`) }).click();
  await app.getByRole("button", { name: new RegExp(`Sélectionner la commande ${b.id}`) }).click();
  await app.getByRole("button", { name: "Supprimer (2)" }).click();
  await app.getByRole("button", { name: "Supprimer définitivement (2)" }).click();
  await expect(app.getByRole("status").filter({ hasText: "2 commandes supprimées" })).toBeVisible();
  const ids = (await (await request.get("/api/admin/orders")).json()).orders.map((o: { id: string }) => o.id);
  expect(ids).not.toContain(a.id);
  expect(ids).not.toContain(b.id);
  // Journal des actions : la suppression est tracée.
  const journal = await (await request.get("/api/admin/journal")).json();
  expect(JSON.stringify(journal)).toContain("commande.suppression");
  await ctx.close();
  // Un collaborateur ou un visiteur ne peut pas supprimer.
  const visitor = await request.post("/api/admin/orders/supprimer", { headers: { Origin: origin, Cookie: "" }, data: { ids: [a.id] } });
  expect([401, 403, 400]).toContain(visitor.status());
});

test("réseaux sociaux : Snapchat ajouté depuis l’app, mis en avant sur Contact", async ({ browser, request }) => {
  await owner(request);
  const ctx = await browser.newContext({ baseURL: origin, storageState: await request.storageState() });
  const app = await ctx.newPage();
  await app.goto("/admin/plus/boutique");
  // Lien d'un autre site : refusé.
  await app.getByLabel("Snapchat").fill("https://exemple.com/snap");
  await app.getByRole("button", { name: "Enregistrer les modifications" }).click();
  await expect(app.getByText("Lien Snapchat invalide", { exact: false })).toBeVisible();
  await app.getByLabel("Snapchat").fill("https://www.snapchat.com/add/faubourg80");
  await app.getByRole("button", { name: "Enregistrer les modifications" }).click();
  await expect(app.getByRole("status").filter({ hasText: "enregistrées" })).toBeVisible();
  await app.goto("/contact");
  const tiles = app.getByRole("list", { name: "Nos réseaux sociaux" });
  await expect(tiles.getByRole("link", { name: /Snapchat/ })).toHaveAttribute("href", "https://www.snapchat.com/add/faubourg80");
  await expect(tiles.getByRole("link", { name: /Snapchat/ })).toContainText("@faubourg80");
  await ctx.close();
});
