import {
  test,
  expect,
  devices,
  type APIRequestContext,
} from "@playwright/test";
import { addDays, parisNow } from "../../lib/shop";

const origin = `http://127.0.0.1:${process.env.E2E_PORT || 3100}`;
const headers = { Origin: origin };
const credentials = {
  email: "proprietaire@example.com",
  password: "Une-boucherie-2026-solide!",
};

test.beforeEach(async ({ request }) => {
  const setup = await request.post("/api/auth/setup", {
    headers,
    data: { ...credentials, token: "test-installation-token-only" },
  });
  expect([200, 403]).toContain(setup.status());
  expect(
    (
      await request.post("/api/auth/login", { headers, data: credentials })
    ).ok(),
  ).toBeTruthy();
});

async function manual(request: APIRequestContext, name: string, date: string) {
  const response = await request.post("/api/admin/orders", {
    headers,
    data: {
      requestKey: crypto.randomUUID(),
      origin: "telephone",
      name,
      phone: "06 48 11 22 33",
      email: "",
      date,
      time: "11:00",
      notes: "À emballer séparément",
      catalog: [],
      free: [
        { name: "Rôti de veau", quantity: "1", unit: "kg", note: "Ficelé" },
      ],
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).order;
}

type Mail = { to: string; subject: string };
const outbox = async (request: APIRequestContext, to: string) =>
  ((await (await request.get("/api/outbox")).json()) as Mail[]).filter((m) => m.to === to);
const statusOf = async (request: APIRequestContext, id: string) =>
  ((await (await request.get("/api/admin/orders")).json()).orders as { id: string; status: string; paidAmount?: number }[]).find(
    (o) => o.id === id,
  );

/** Une liste de courses passée sur le site, sur un créneau libre. */
async function listOrder(request: APIRequestContext, lastName: string, email: string, phone: string) {
  const { dates } = await (await request.get("/api/creneaux")).json();
  const free = (dates as { date: string; slots: { time: string; full: boolean }[] }[]).flatMap((d) =>
    d.slots.filter((x) => !x.full).map((x) => ({ date: d.date, time: x.time })),
  );
  const slot = free[Math.floor(Math.random() * free.length)];
  const response = await request.post("/api/liste", {
    headers,
    data: {
      requestKey: crypto.randomUUID(),
      firstName: "Lucie",
      lastName,
      phone,
      email,
      date: slot.date,
      time: slot.time,
      notes: "",
      items: [{ name: "Côtes de porc", quantity: "4", unit: "piece", note: "" }],
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string };
}

async function move(request: APIRequestContext, id: string, status: string) {
  const { orders } = await (await request.get("/api/admin/orders")).json();
  const order = orders.find((o: { id: string }) => o.id === id);
  const response = await request.patch(`/api/admin/orders/${id}`, {
    headers,
    data: { status, updatedAt: order.updatedAt },
  });
  expect(response.ok()).toBeTruthy();
}

test("une demande traverse les trois étapes, puis rejoint l’historique après la remise au client", async ({
  browser,
  request,
}) => {
  const lastName = `Parcours ${Date.now()}`;
  const { id } = await listOrder(request, lastName, "lucie-parcours@example.com", "06 48 44 55 66");
  const ctx = await browser.newContext({
    ...devices["iPhone 15"],
    baseURL: origin,
    storageState: await request.storageState(),
  });
  const page = await ctx.newPage();
  await page.goto("/admin/commandes?vue=demandes");
  const card = () => page.locator(".order-card", { hasText: `Lucie ${lastName}` });
  // Carte épurée : ni numéro technique, ni badge d'origine, ni « À confirmer ».
  await expect(card()).not.toContainText(id.replace(/^[A-Z]+-/, ""));
  await expect(card()).not.toContainText("Liste de courses");
  await expect(card()).not.toContainText("À confirmer");
  await card().getByRole("button", { name: /Accepter la commande/ }).click();
  await expect(card()).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Commande acceptée" })).toBeVisible();
  await page.getByRole("tab", { name: /À préparer/ }).click();
  await expect(card().locator(".pill")).toHaveText("À démarrer");
  await card().getByRole("button", { name: /Commencer la préparation/ }).click();
  await expect(card()).toContainText("0/1 prêt");
  await expect(card().locator(".pill")).toHaveText("En cours");
  // Toute la carte ouvre la fiche.
  await card().locator(".order-card-link").click();
  await page.getByRole("checkbox", { name: "Côtes de porc préparé" }).check();
  await expect(page.getByRole("checkbox", { name: "Côtes de porc préparé" })).toBeChecked();
  await page.getByRole("link", { name: "Commandes", exact: true }).click();
  await expect(card()).toContainText("1/1 prêt");
  await card().getByRole("button", { name: /Marquer comme prête/ }).click();
  await expect(card()).toHaveCount(0);
  await page.getByRole("tab", { name: /À retirer/ }).click();
  await card().getByRole("button", { name: /Remettre au client/ }).click();
  const pickup = page.getByRole("dialog", { name: "Remettre au client" });
  await expect(pickup).toContainText("À encaisser");
  await pickup.getByLabel("Montant encaissé (facultatif)").fill("24,50");
  await pickup.getByRole("button", { name: "Confirmer le retrait" }).click();
  await expect(pickup).toBeHidden();
  await expect(card()).toHaveCount(0);
  await page.getByRole("button", { name: /Plus d’options/ }).click();
  await page.getByRole("button", { name: /Historique/ }).click();
  await expect(card()).toContainText("Retirée");
  // L'enregistrement part après le délai d'annulation.
  await expect.poll(() => statusOf(request, id), { timeout: 15000 }).toMatchObject({ status: "Retirée", paidAmount: 2450 });
  await ctx.close();
});

test("un appui par erreur s’annule : rien n’est enregistré ni envoyé au client", async ({ browser, request }) => {
  const lastName = `Annulation ${Date.now()}`;
  const email = `annulation-${Date.now()}@example.com`;
  const { id } = await listOrder(request, lastName, email, "06 48 44 55 67");
  const ctx = await browser.newContext({ ...devices["iPhone 15"], baseURL: origin, storageState: await request.storageState() });
  const page = await ctx.newPage();
  await page.goto("/admin/commandes?vue=demandes");
  const card = () => page.locator(".order-card", { hasText: `Lucie ${lastName}` });
  await card().getByRole("button", { name: /Accepter la commande/ }).click();
  await expect(card()).toHaveCount(0);
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(card()).toHaveCount(1);
  await expect(page.getByRole("status").filter({ hasText: "Action annulée" })).toBeVisible();
  await page.waitForTimeout(5000);
  expect((await statusOf(request, id))!.status).toBe("Demande reçue");
  expect((await outbox(request, email)).map((m) => m.subject)).not.toContainEqual(expect.stringContaining("confirmée"));

  // Refuser : confirmation, puis annulation de la commande et e-mail au client.
  await card().getByRole("button", { name: /Refuser la commande/ }).click();
  const sheet = page.getByRole("dialog", { name: "Refuser la commande" });
  await expect(sheet).toContainText("prévenu automatiquement par e-mail");
  await sheet.getByRole("button", { name: "Refuser la commande" }).click();
  await expect(card()).toHaveCount(0);
  await expect.poll(async () => (await statusOf(request, id))!.status, { timeout: 15000 }).toBe("Annulée");
  await expect
    .poll(async () => (await outbox(request, email)).map((m) => m.subject.split(" · ")[0]), { timeout: 10000 })
    .toContain("Votre commande a été annulée");
  await ctx.close();
});

test("la recherche retrouve les commandes terminées et les compteurs suivent le jour choisi", async ({
  browser,
  request,
}) => {
  const name = `Camille Recherche ${Date.now()}`;
  const today = parisNow().date;
  const tomorrow = addDays(today, 1);
  const first = await manual(request, name, today);
  const second = await manual(request, name, tomorrow);
  await move(request, first.id, "Annulée");
  const ctx = await browser.newContext({ baseURL: origin, storageState: await request.storageState() });
  const page = await ctx.newPage();
  const days = page.getByRole("group", { name: "Jour de retrait", exact: true });
  const searchFor = async (text: string) => {
    if (!(await page.getByLabel("Rechercher une commande").isVisible()))
      await page.getByRole("button", { name: "Rechercher", exact: true }).click();
    await page.getByLabel("Rechercher une commande").fill(text);
  };
  await page.goto("/admin/commandes?vue=demandes");
  await searchFor(name);
  await expect(page.locator(".order-card", { hasText: name })).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "Résultats de recherche" })).toBeVisible();
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await days.getByRole("button", { name: "Demain", exact: true }).click();
  await searchFor(name);
  await expect(page.locator(".order-card", { hasText: name })).toHaveCount(1);
  await expect(page.getByRole("tab", { name: /À préparer/ })).toContainText("1");
  await expect(page.getByRole("tab", { name: /À valider/ })).toContainText("0");
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await page.getByRole("tab", { name: /À préparer/ }).click();
  await expect(page.locator(".order-card", { hasText: name })).toHaveCount(1);
  await searchFor(second.id);
  await expect(page.locator(".order-card")).toHaveCount(1);
  await searchFor("introuvable");
  await expect(page.getByRole("heading", { name: "Aucune commande trouvée" })).toBeVisible();
  await page.getByRole("button", { name: "Tout afficher" }).click();
  await expect(page.getByRole("button", { name: "Rechercher", exact: true })).toBeVisible();
  await expect(days.getByRole("button", { name: "Tout", exact: true })).toHaveAttribute("aria-pressed", "true");
  await searchFor(name);
  await page.goto(`/admin/commandes?vue=a-preparer&jour=${tomorrow}`);
  await expect(page.getByRole("button", { name: "Rechercher", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: /À préparer/ })).toHaveAttribute("aria-selected", "true");
  await expect(days.getByRole("button", { name: "Demain", exact: true })).toHaveAttribute("aria-pressed", "true");
  // Filtres avancés : rangés dans le menu « ⋯ », rappelés sous la barre.
  await page.goto("/admin/commandes?vue=a-preparer&retard=1");
  await expect(page.locator(".orders-note-line")).toContainText("En retard");
  await page.locator(".orders-note-line").getByRole("button", { name: "Effacer" }).click();
  await expect(page.locator(".orders-note-line")).toHaveCount(0);
  await ctx.close();
});

test("les commandes s’affichent dès le haut de l’écran, sur petit téléphone et ordinateur, dans les deux thèmes", async ({
  browser,
  request,
}, testInfo) => {
  await manual(request, "Élodie Martin", addDays(parisNow().date, 1));
  for (const width of [320, 393, 1440]) {
    for (const colorScheme of ["light", "dark"] as const) {
      const ctx = await browser.newContext({
        viewport: { width, height: 852 },
        colorScheme,
        baseURL: origin,
        storageState: await request.storageState(),
      });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/admin/commandes?vue=a-preparer");
      await expect(page.getByRole("heading", { name: "Commandes", exact: true })).toBeVisible();
      await expect(page.getByRole("tab", { name: /À préparer/ })).toHaveAttribute("aria-selected", "true");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      for (const bounds of await page
        .locator(".orders-head, .orders-tabs, .orders-line, .order-card")
        .evaluateAll((elements) => elements.map((e) => e.getBoundingClientRect().toJSON() as DOMRect))) {
        expect(bounds.x, "le contenu reste dans le bord gauche").toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width, "le contenu reste dans le bord droit").toBeLessThanOrEqual(width);
      }
      // Contenu d'abord : la première commande commence dans le premier tiers de l'écran.
      const first = (await page.locator(".order-card").first().boundingBox())!;
      expect(first.y, "première commande visible tout de suite").toBeLessThan(260);
      const card = page.locator(".order-card", { hasText: "Élodie Martin" }).first();
      const action = (await card.locator(".order-primary").boundingBox())!;
      expect(action.height, "bouton facile à toucher").toBeGreaterThanOrEqual(48);
      for (const line of await card.locator(".order-lines b, .order-lines span, .order-name, .order-hour").all()) {
        const bounds = (await line.boundingBox())!;
        expect(bounds.y + bounds.height <= action.y, "le bouton ne recouvre pas le contenu").toBe(true);
      }
      // Barre d'onglets ancrée en bas de l'écran, même après défilement.
      if (width < 1024) {
        await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
        const bar = (await page.locator(".tabbar").boundingBox())!;
        expect(bar.y + bar.height).toBeGreaterThan(852 - 40);
        expect(bar.y + bar.height).toBeLessThanOrEqual(852);
        await page.evaluate(() => scrollTo(0, 0));
      }
      await page.screenshot({ path: testInfo.outputPath(`commandes-${width}-${colorScheme}.png`) });
      await page.getByRole("button", { name: /Plus d’options/ }).click();
      await page.getByRole("button", { name: /Comment ça marche/ }).click();
      await expect(page.getByRole("dialog", { name: "Une commande, trois étapes" })).toBeVisible();
      await page.getByRole("button", { name: "J’ai compris" }).click();
      await expect(page.getByRole("dialog", { name: "Une commande, trois étapes" })).toBeHidden();
      await page.getByRole("tab", { name: /À préparer/ }).focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByRole("tab", { name: /À retirer/ })).toHaveAttribute("aria-selected", "true");
      expect(errors).toEqual([]);
      await ctx.close();
    }
  }
});
