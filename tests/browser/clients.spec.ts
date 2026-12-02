import { test, expect, devices, type APIRequestContext } from "@playwright/test";

// Compte client complet : fiche créée par la commande, lien d'accès des
// e-mails, informations préremplies, fidélité reliée, fiches dans l'app.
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

let used = 0;
async function placeList(request: APIRequestContext, data: { email: string; phone: string; firstName?: string; lastName?: string; item?: string }) {
  const { dates } = await (await request.get("/api/creneaux")).json();
  const free = (dates as { date: string; slots: { time: string; full: boolean }[] }[]).flatMap((d) =>
    d.slots.filter((x) => !x.full).map((x) => ({ date: d.date, time: x.time })),
  );
  const slot = free[(used++ * 5 + 3) % free.length];
  const response = await request.post("/api/liste", {
    headers,
    data: {
      requestKey: crypto.randomUUID(),
      firstName: data.firstName || "Camille",
      lastName: data.lastName || "Roussel",
      phone: data.phone,
      email: data.email,
      date: slot.date,
      time: slot.time,
      notes: "",
      items: [{ name: data.item || "Côte de bœuf", quantity: "1", unit: "kg", preparation: "" }],
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string; token: string };
}

test("la commande crée la fiche client ; le lien de l’e-mail ouvre l’espace client", async ({ browser, request }) => {
  const email = `fiche-${Date.now()}@example.com`;
  const first = await placeList(request, { email, phone: "06 81 00 00 01", item: "Côte de bœuf" });
  await placeList(request, { email: email.toUpperCase(), phone: "06 81 00 00 01", item: "Côte de bœuf" });
  await placeList(request, { email, phone: "06 81 00 00 01", item: "Merguez" });

  // Une seule fiche pour les trois commandes (e-mail sans tenir compte des majuscules).
  await owner(request);
  const { customers } = await (await request.get("/api/admin/fiches-clients")).json();
  const mine = customers.filter((c: { email: string }) => c.email === email);
  expect(mine).toHaveLength(1);
  expect(mine[0]).toMatchObject({ name: "Camille Roussel", orders: 3, upcoming: 3 });
  const file = await (await request.get(`/api/admin/fiches-clients/${mine[0].id}`)).json();
  expect(file.stats.favorites[0]).toEqual({ name: "Côte de bœuf", times: 2 });
  expect(file.orders.map((o: { id: string }) => o.id)).toContain(first.id);

  // L'e-mail de commande contient un lien d'accès : un clic, et le client est connecté.
  const mail = (await outbox(request, email)).find((m) => m.subject.includes(first.id))!;
  const link = mail.text.match(/https?:\/\/\S+\/api\/compte\/acces\?jeton=[a-f0-9]{48}/)![0].replace(/^https?:\/\/[^/]+/, origin);
  const ctx = await browser.newContext({ ...devices["iPhone 15"], baseURL: origin });
  const page = await ctx.newPage();
  await page.goto(link);
  await expect(page).toHaveURL("/mes-commandes");
  await expect(page.getByText("Vous êtes connecté à votre espace client.")).toBeVisible();
  await expect(page.getByText("Bonjour Camille")).toBeVisible();
  await expect(page.locator(".orders-block", { hasText: "En cours" }).locator(".my-orders > li")).toHaveCount(3);
  // Lien invalide : invitation à recevoir un code.
  await ctx.clearCookies();
  await page.goto("/api/compte/acces?jeton=" + "0".repeat(48));
  await expect(page.getByText("Ce lien a expiré", { exact: false })).toBeVisible();
  await ctx.close();
});

test("« Mes informations » préremplit les commandes suivantes", async ({ browser, request }) => {
  const email = `profil-${Date.now()}@example.com`;
  await placeList(request, { email, phone: "06 81 00 00 02", firstName: "Hugo", lastName: "Petit" });
  const ctx = await browser.newContext({ ...devices["iPhone 15"], baseURL: origin });
  const page = await ctx.newPage();
  // Connexion par code.
  await page.goto("/mes-commandes");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByRole("button", { name: "Recevoir mon code" }).click();
  await expect(page.getByLabel(/Code reçu à/)).toBeVisible();
  const code = (await outbox(request, email)).find((m) => /^\d{6} /.test(m.subject))!.subject.slice(0, 6);
  await page.getByLabel(/Code reçu à/).fill(code);
  await page.getByRole("button", { name: "Voir mes commandes" }).click();
  await expect(page.getByText("Bonjour Hugo")).toBeVisible();
  // Nouveau téléphone enregistré.
  const infos = page.getByRole("region", { name: "Mes informations" });
  await infos.getByLabel("Téléphone").fill("06 81 00 00 22");
  await infos.getByRole("button", { name: "Enregistrer" }).click();
  await expect(infos.getByText("Vos informations sont enregistrées.")).toBeVisible();
  // Le formulaire de liste de courses arrive prérempli.
  await page.goto("/liste-de-courses");
  await expect(page.getByLabel("Prénom")).toHaveValue("Hugo");
  await expect(page.getByLabel("Nom", { exact: true })).toHaveValue("Petit");
  await expect(page.getByLabel("Téléphone")).toHaveValue("06 81 00 00 22");
  await expect(page.getByLabel("E-mail")).toHaveValue(email);
  await ctx.close();
});

test("fidélité reliée au compte : points au retrait, visibles par le client et dans la fiche", async ({ browser, request }) => {
  await owner(request);
  expect(
    (
      await request.put("/api/admin/fidelite", {
        headers,
        data: { enabled: true, approved: true, pointsPerEuro: 1, threshold: 30, reward: "Une côte de bœuf offerte", validityMonths: 12, exclusions: "" },
      })
    ).status(),
  ).toBe(200);
  const email = `fidele-${Date.now()}@example.com`;
  const order = await placeList(request, { email, phone: "06 81 00 00 03" });
  for (const status of ["Acceptée", "Prête", "Retirée"]) {
    const current = (await (await request.get("/api/admin/orders")).json()).orders.find((o: { id: string }) => o.id === order.id);
    const changed = await request.patch(`/api/admin/orders/${order.id}`, {
      headers,
      data: { status, updatedAt: current.updatedAt, ...(status === "Retirée" ? { paidAmount: 4250 } : {}) },
    });
    expect(changed.status()).toBe(200);
  }
  // Côté boucherie : la fiche montre 42 points et le montant encaissé.
  const { customers } = await (await request.get("/api/admin/fiches-clients")).json();
  const row = customers.find((c: { email: string }) => c.email === email);
  expect(row).toMatchObject({ points: 42, spent: 4250 });
  const app = await (await browser.newContext({ baseURL: origin, storageState: await request.storageState() })).newPage();
  await app.goto(`/admin/fiches-clients/${row.id}`);
  await expect(app.getByText("42 points")).toBeVisible();
  await app.getByRole("button", { name: "Utiliser la récompense" }).click();
  await expect(app.getByText("12 points")).toBeVisible();
  // Note interne.
  await app.getByLabel("Nouvelle note interne").fill("Préfère les pièces bien persillées");
  await app.getByRole("button", { name: "Ajouter la note" }).click();
  await expect(app.getByText("Préfère les pièces bien persillées")).toBeVisible();
  // Depuis la commande : lien vers la fiche.
  await app.goto(`/admin/commandes/${order.id}`);
  await app.getByRole("link", { name: /Fiche client/ }).click();
  await expect(app).toHaveURL(`/admin/fiches-clients/${row.id}`);

  // Côté client : solde et historique dans « Mon compte ».
  const mail = (await outbox(request, email)).find((m) => m.text.includes("/api/compte/acces?jeton="))!;
  const link = mail.text.match(/https?:\/\/\S+\/api\/compte\/acces\?jeton=[a-f0-9]{48}/)![0].replace(/^https?:\/\/[^/]+/, origin);
  const ctx = await browser.newContext({ ...devices["iPhone 15"], baseURL: origin });
  const page = await ctx.newPage();
  await page.goto(link);
  const card = page.getByRole("region", { name: "Ma fidélité" });
  await expect(card).toContainText("12");
  await expect(card).toContainText("Plus que 18 points avant : Une côte de bœuf offerte.");
  await card.getByText("Historique des points").click();
  await expect(card).toContainText(`Commande ${order.id} retirée`);
  await expect(card).toContainText("+42");
  await ctx.close();
  // Programme désactivé pour la suite des tests.
  await request.put("/api/admin/fidelite", { headers, data: { enabled: false, pointsPerEuro: 1, threshold: 30, reward: "Une côte de bœuf offerte", validityMonths: 12 } });
});

test("fiches clients dans l’app : recherche, modification, suppression par le propriétaire", async ({ browser, request }) => {
  const email = `appli-${Date.now()}@example.com`;
  await placeList(request, { email, phone: "06 81 00 00 04", firstName: "Sofia", lastName: "Benali" });
  await owner(request);
  const ctx = await browser.newContext({ ...devices["iPhone 15"], baseURL: origin, storageState: await request.storageState() });
  const app = await ctx.newPage();
  await app.goto("/admin/plus");
  await app.getByRole("link", { name: /Clients\s*Fiches/ }).click();
  await expect(app).toHaveURL("/admin/fiches-clients");
  await app.getByLabel("Rechercher un client").fill("benali");
  await app.getByRole("link", { name: /Sofia Benali/ }).click();
  await app.getByRole("button", { name: "Modifier" }).click();
  const sheet = app.getByRole("dialog", { name: "Modifier la fiche" });
  await sheet.getByLabel("Prénom").fill("Sofiane");
  await sheet.getByRole("button", { name: "OK" }).click();
  await expect(app.getByRole("heading", { level: 2, name: "Sofiane Benali" })).toBeVisible();
  await app.getByRole("button", { name: "Supprimer la fiche…" }).click();
  await app.getByRole("dialog", { name: "Supprimer la fiche" }).getByRole("button", { name: "Supprimer la fiche" }).click();
  await expect(app).toHaveURL("/admin/fiches-clients");
  const { customers } = await (await request.get("/api/admin/fiches-clients")).json();
  expect(customers.some((c: { email: string }) => c.email === email)).toBe(false);
  // Journal : modification et suppression tracées.
  const journal = JSON.stringify(await (await request.get("/api/admin/journal")).json());
  expect(journal).toContain("client.modification");
  expect(journal).toContain("client.suppression");
  await ctx.close();
});
