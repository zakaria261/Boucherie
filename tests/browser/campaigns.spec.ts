import { test, expect, devices, type APIRequestContext } from "@playwright/test";

// Offres par e-mail : consentement à la commande, inscription confirmée depuis
// le site, campagne écrite puis envoyée depuis l'app, clic, désinscription, bilan.
const origin = `http://127.0.0.1:${process.env.E2E_PORT || 3100}`;
const headers = { Origin: origin };
const auth = { email: "proprietaire@example.com", password: "Une-boucherie-2026-solide!" };
const iphone = devices["iPhone 15"];
type Mail = { to: string; subject: string; text: string; headers?: Record<string, string> };

async function owner(request: APIRequestContext) {
  const setup = await request.post("/api/auth/setup", { headers, data: { ...auth, token: "test-installation-token-only" } });
  if (setup.status() !== 200) expect(setup.status()).toBe(403);
  expect((await request.post("/api/auth/login", { headers, data: auth })).ok()).toBeTruthy();
}
const outbox = async (request: APIRequestContext, to: string) =>
  ((await (await request.get("/api/outbox")).json()) as Mail[]).filter((m) => m.to === to);

let used = 0;
async function placeList(request: APIRequestContext, email: string, offers?: boolean) {
  const { dates } = await (await request.get("/api/creneaux")).json();
  const free = (dates as { date: string; slots: { time: string; full: boolean }[] }[]).flatMap((d) =>
    d.slots.filter((x) => !x.full).map((x) => ({ date: d.date, time: x.time })),
  );
  const slot = free[(used++ * 11 + 5) % free.length];
  const response = await request.post("/api/liste", {
    headers,
    data: {
      requestKey: crypto.randomUUID(),
      firstName: "Nora",
      lastName: "Petit",
      phone: "06 72 00 00 0" + (used % 10),
      email,
      date: slot.date,
      time: slot.time,
      notes: "",
      items: [{ name: "Merguez", quantity: "1", unit: "kg", preparation: "" }],
      ...(offers === undefined ? {} : { offers }),
    },
  });
  expect(response.status()).toBe(201);
}
async function offersStatus(request: APIRequestContext, email: string) {
  const { customers } = await (await request.get("/api/admin/fiches-clients")).json();
  const row = (customers as { id: string; email: string }[]).find((c) => c.email === email);
  if (!row) return null;
  return ((await (await request.get(`/api/admin/fiches-clients/${row.id}`)).json()).offers?.status ?? null) as string | null;
}

test("à la commande, le client est prévenu et peut refuser les offres", async ({ page, request }) => {
  await page.goto("/liste-de-courses");
  const notice = page.getByText("Vous recevrez aussi nos offres et nouveautés", { exact: false });
  await expect(notice).toHaveCount(0);
  await page.getByLabel("E-mail").fill("client@example.com");
  await expect(notice).toBeVisible();
  const refuse = page.getByLabel("Non merci, je ne veux pas recevoir les offres");
  await expect(refuse).not.toBeChecked();

  const stamp = Date.now();
  const yes = `offres-oui-${stamp}@example.com`;
  const no = `offres-non-${stamp}@example.com`;
  await placeList(request, yes);
  await placeList(request, no, false);
  await owner(request);
  await expect.poll(() => offersStatus(request, yes)).toBe("inscrit");
  await expect.poll(() => offersStatus(request, no)).toBe("désinscrit");
  // Une nouvelle commande ne réinscrit jamais quelqu'un qui a refusé.
  await placeList(request, no);
  await new Promise((r) => setTimeout(r, 500));
  expect(await offersStatus(request, no)).toBe("désinscrit");
});

test("inscription depuis le site : rien n'est envoyé avant la confirmation", async ({ page, request }) => {
  const email = `offres-site-${Date.now()}@example.com`;
  await page.goto("/offres");
  await page.getByLabel("Prénom").fill("Yanis");
  await page.getByLabel("E-mail").fill(email);
  await page.getByRole("button", { name: "Recevoir les offres" }).click();
  await expect(page.locator(".offers-done")).toContainText("Presque fini");
  // Pas d'inscription en double avec le pied de page sur cette page.
  await expect(page.locator(".footer-offers")).toHaveCount(0);

  const mail = (await outbox(request, email))[0];
  expect(mail.subject).toBe("Confirmez votre inscription à nos offres");
  const link = mail.text.match(/https?:\/\/\S+\/offres\/confirmer\?\S+/)![0];
  await page.goto(link.replace(/^https?:\/\/[^/]+/, ""));
  await expect(page.getByRole("heading", { name: "C’est confirmé, merci !" })).toBeVisible();

  // Lien falsifié : refusé.
  await page.goto(`/offres/confirmer?e=${encodeURIComponent(email)}&t=faux`);
  await expect(page.getByRole("heading", { name: "Lien non valide" })).toBeVisible();
});

test("campagne : aperçu, test, envoi, clic, désinscription en un clic et bilan", async ({ browser, request }) => {
  const stamp = Date.now();
  const yes = `campagne-oui-${stamp}@example.com`;
  const no = `campagne-non-${stamp}@example.com`;
  await placeList(request, yes);
  await placeList(request, no, false);
  await owner(request);
  await expect.poll(() => offersStatus(request, yes)).toBe("inscrit");

  const ctx = await browser.newContext({ ...iphone, baseURL: origin, storageState: await request.storageState() });
  const app = await ctx.newPage();
  await app.goto("/admin/publications");
  await app.getByRole("link", { name: /Campagnes e-mail/ }).click();
  await expect(app).toHaveURL("/admin/publications/emails");
  await expect(app.getByRole("region", { name: "Vos destinataires" })).toContainText(/\d+ clients? joignables?/);
  await app.getByRole("link", { name: "Nouvelle campagne" }).click();

  // Point de départ : un modèle générique, puis un objet propre au test.
  await app.getByRole("button", { name: "Offre du week-end" }).click();
  const subject = `Week-end ${stamp}`;
  await app.getByLabel(/^Objet/).fill(subject);
  await expect(app.locator(".campaign-inbox")).toContainText(subject);
  const preview = app.frameLocator("iframe.campaign-frame");
  await expect(preview.getByRole("heading", { name: "Préparez votre week-end" })).toBeVisible();
  await expect(preview.getByText("Se désinscrire")).toBeVisible();

  // Test envoyé au propriétaire.
  await app.getByRole("button", { name: "M’envoyer un test" }).click();
  await expect.poll(async () => (await outbox(request, auth.email)).some((m) => m.subject === `[Test] ${subject}`)).toBe(true);

  // Envoi à tous les inscrits.
  await app.getByRole("button", { name: /^Envoyer à \d+ clients?$/ }).click();
  await expect(app.getByText(`« ${subject} »`)).toBeVisible();
  await app.getByRole("button", { name: "Envoyer maintenant" }).click();
  await expect(app.getByRole("heading", { name: subject })).toBeVisible({ timeout: 30000 });
  await expect(app.locator(".campaign-report-head .pill")).toHaveText("Envoyée");

  const mail = (await outbox(request, yes)).find((m) => m.subject === subject)!;
  expect(mail).toBeTruthy();
  expect(mail.text).toContain("Bonjour Nora,");
  expect(mail.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  expect(mail.headers?.["List-Unsubscribe"]).toMatch(/^<https?:\/\/\S+\/api\/offres\/desinscription\?\S+>$/);
  // Le client qui a refusé ne reçoit rien.
  expect((await outbox(request, no)).some((m) => m.subject === subject)).toBe(false);

  // Clic suivi : redirection vers une page du site, jamais ailleurs.
  const click = mail.text.match(/https?:\/\/\S+\/api\/offres\/clic\?\S+/)![0].replace(/^https?:\/\/[^/]+/, "");
  const visit = await request.get(click, { maxRedirects: 0 });
  expect(visit.status()).toBe(302);
  expect(visit.headers().location).toMatch(/^https?:\/\/[^/]+\/boutique\?.*utm_source=email/);
  const evil = await request.get(click.replace(/u=[^&]+/, "u=%2F%2Fevil.example"), { maxRedirects: 0 });
  expect(evil.headers().location).not.toContain("evil.example");

  // Désinscription en un clic (bouton de la messagerie) : lien falsifié refusé.
  const oneClick = mail.headers!["List-Unsubscribe"].slice(1, -1).replace(/^https?:\/\/[^/]+/, "");
  expect((await request.post(oneClick.replace(/t=[^&]+/, "t=faux"))).status()).toBe(400);
  expect((await request.post(oneClick)).ok()).toBeTruthy();
  await expect.poll(() => offersStatus(request, yes)).toBe("désinscrit");

  // Page de désinscription du site (lien en bas de l'e-mail).
  const page = await ctx.newPage();
  const unsubscribe = mail.text.match(/Se désinscrire : (\S+)/)![1].replace(/^https?:\/\/[^/]+/, "");
  await page.goto(unsubscribe);
  await page.getByRole("button", { name: "Me désinscrire" }).click();
  await expect(page.locator(".offers-done")).toContainText("vous ne recevrez plus nos offres");

  // Bilan : envoyés, clic, désinscription.
  await app.reload();
  const metric = (label: string) => app.locator(".campaign-metric").filter({ hasText: label }).locator(".tile-money");
  await expect(metric("Envoyés")).toHaveText(/^[1-9]\d*$/);
  await expect(metric("Clics")).toHaveText("1");
  await expect(metric("Désinscriptions")).toHaveText("1");
  await ctx.close();
});

test("les campagnes sont réservées au propriétaire et protégées", async ({ request, playwright }) => {
  const anonymous = await playwright.request.newContext({ baseURL: origin });
  expect((await anonymous.get("/api/admin/campagnes")).status()).toBe(401);
  await owner(request);
  // Requête d'un autre site : refusée.
  const foreign = await request.post("/api/admin/campagnes", {
    headers: { Origin: "https://evil.example" },
    data: { action: "brouillon", subject: "x", title: "x", body: "x" },
  });
  expect(foreign.status()).toBe(403);
  // Bouton vers un autre site : refusé à l'enregistrement.
  const outside = await request.post("/api/admin/campagnes", {
    headers,
    data: { action: "test", subject: "Objet", preheader: "", title: "Titre", body: "Texte", image: "", button: { label: "Voir", href: "https://evil.example" }, segment: { kind: "tous" } },
  });
  expect(outside.status()).toBe(400);
  await anonymous.dispose();
});
