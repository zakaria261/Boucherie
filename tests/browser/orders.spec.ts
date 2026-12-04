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

async function move(request: APIRequestContext, id: string, status: string) {
  const { orders } = await (await request.get("/api/admin/orders")).json();
  const order = orders.find((o: { id: string }) => o.id === id);
  const response = await request.patch(`/api/admin/orders/${id}`, {
    headers,
    data: { status, updatedAt: order.updatedAt },
  });
  expect(response.ok()).toBeTruthy();
}

test("une demande traverse les trois étapes, puis rejoint l’historique après confirmation du retrait", async ({
  browser,
  request,
}) => {
  const lastName = `Parcours ${Date.now()}`;
  const { dates } = await (await request.get("/api/creneaux")).json();
  const date = dates.find((d: { slots: { full: boolean }[] }) =>
    d.slots.some((s) => !s.full),
  );
  const response = await request.post("/api/liste", {
    headers,
    data: {
      requestKey: crypto.randomUUID(),
      firstName: "Lucie",
      lastName,
      phone: "06 48 44 55 66",
      email: "lucie-parcours@example.com",
      date: date.date,
      time: date.slots.find((s: { full: boolean }) => !s.full).time,
      notes: "",
      items: [
        { name: "Côtes de porc", quantity: "4", unit: "piece", note: "" },
      ],
    },
  });
  expect(response.status()).toBe(201);
  const { id } = await response.json();
  const ctx = await browser.newContext({
    ...devices["iPhone 15"],
    baseURL: origin,
    storageState: await request.storageState(),
  });
  const page = await ctx.newPage();
  await page.goto("/admin/commandes?vue=demandes");
  const card = () =>
    page.locator(".order-card", { hasText: `Lucie ${lastName}` });
  await card()
    .getByRole("button", { name: /Accepter la commande/ })
    .click();
  await expect(card()).toHaveCount(0);
  await expect(
    page.getByRole("status").filter({ hasText: "Commande acceptée" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: /À préparer/ }).click();
  await card()
    .getByRole("button", { name: /Commencer la préparation/ })
    .click();
  await expect(card()).toContainText("0 / 1 article coché");
  await card().getByRole("link", { name: "Voir la fiche" }).click();
  await page.getByRole("checkbox", { name: "Côtes de porc préparé" }).check();
  await expect(
    page.getByRole("checkbox", { name: "Côtes de porc préparé" }),
  ).toBeChecked();
  await page.getByRole("link", { name: "Commandes", exact: true }).click();
  await expect(card()).toContainText("1 / 1 article coché");
  await card()
    .getByRole("button", { name: /Marquer comme prête/ })
    .click();
  await expect(card()).toHaveCount(0);
  await page.getByRole("tab", { name: /À retirer/ }).click();
  await card().getByRole("link", { name: "Remettre au client" }).click();
  await page.getByRole("button", { name: "Marquer comme retirée" }).click();
  const pickup = page.getByRole("dialog", { name: "Commande retirée" });
  await pickup.getByLabel("Montant encaissé (facultatif)").fill("24,50");
  await pickup.getByRole("button", { name: "Confirmer le retrait" }).click();
  await expect(pickup).toBeHidden();
  await page.getByRole("link", { name: "Commandes", exact: true }).click();
  await page.getByRole("button", { name: "Historique", exact: true }).click();
  await expect(card()).toContainText("Retirée");
  const { orders } = await (await request.get("/api/admin/orders")).json();
  expect(orders.find((o: { id: string }) => o.id === id)).toMatchObject({
    status: "Retirée",
    paidAmount: 2450,
  });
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
  const ctx = await browser.newContext({
    baseURL: origin,
    storageState: await request.storageState(),
  });
  const page = await ctx.newPage();
  await page.goto("/admin/commandes?vue=demandes");
  await page.getByLabel("Rechercher une commande").fill(name);
  await expect(page.locator(".order-card", { hasText: name })).toHaveCount(2);
  await expect(
    page.getByRole("heading", { name: "Résultats de recherche" }),
  ).toBeVisible();
  await page
    .getByRole("group", { name: "Jour de retrait", exact: true })
    .getByRole("button", { name: "Demain", exact: true })
    .click();
  await expect(page.locator(".order-card", { hasText: name })).toHaveCount(1);
  await expect(page.getByRole("tab", { name: /À préparer/ })).toContainText(
    "1",
  );
  await expect(page.getByRole("tab", { name: /À valider/ })).toContainText("0");
  await page.getByRole("button", { name: "Effacer", exact: true }).click();
  await page.getByRole("tab", { name: /À préparer/ }).click();
  await expect(page.locator(".order-card", { hasText: name })).toHaveCount(1);
  await page.getByLabel("Rechercher une commande").fill(second.id);
  await expect(page.locator(".order-card")).toHaveCount(1);
  await page.getByLabel("Rechercher une commande").fill("introuvable");
  await expect(
    page.getByRole("heading", { name: "Aucune commande trouvée" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Afficher sans recherche ni filtre" })
    .click();
  await expect(page.getByLabel("Rechercher une commande")).toHaveValue("");
  await expect(
    page
      .getByRole("group", { name: "Jour de retrait", exact: true })
      .getByRole("button", { name: "Tous les jours", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Rechercher une commande").fill(name);
  await page.goto(`/admin/commandes?vue=a-preparer&jour=${tomorrow}`);
  await expect(page.getByLabel("Rechercher une commande")).toHaveValue("");
  await expect(page.getByRole("tab", { name: /À préparer/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    page
      .getByRole("group", { name: "Jour de retrait", exact: true })
      .getByRole("button", { name: "Demain", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await ctx.close();
});

test("les commandes restent lisibles sur petit téléphone et ordinateur, dans les deux thèmes", async ({
  browser,
  request,
}, testInfo) => {
  await manual(request, "Élodie Martin", addDays(parisNow().date, 1));
  for (const width of [320, 393, 1440]) {
    for (const colorScheme of ["light", "dark"] as const) {
      const ctx = await browser.newContext({
        viewport: { width, height: 900 },
        colorScheme,
        baseURL: origin,
        storageState: await request.storageState(),
      });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/admin/commandes?vue=a-preparer");
      await expect(
        page.getByRole("heading", { name: "Commandes", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("tab", { name: /À préparer/ }),
      ).toHaveAttribute("aria-selected", "true");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const controls = await page
        .locator(".orders-step, .orders-add, .orders-search-row, .order-card")
        .evaluateAll((elements) =>
          elements.map((element) => {
            const bounds = element.getBoundingClientRect();
            return { x: bounds.x, width: bounds.width };
          }),
        );
      for (const bounds of controls) {
        expect(
          bounds.x,
          "le contenu reste dans le bord gauche",
        ).toBeGreaterThanOrEqual(0);
        expect(
          bounds.x + bounds.width,
          "le contenu reste dans le bord droit",
        ).toBeLessThanOrEqual(width);
      }
      const card = page
        .locator(".order-card", { hasText: "Élodie Martin" })
        .first();
      const action = (await card.locator(".order-quick").boundingBox())!;
      for (const line of await card
        .locator(".order-lines li, h3, .order-card-foot")
        .all()) {
        const bounds = (await line.boundingBox())!;
        expect(
          bounds.y + bounds.height <= action.y,
          "le bouton ne recouvre pas le contenu",
        ).toBe(true);
      }
      await page.screenshot({
        path: testInfo.outputPath(`commandes-${width}-${colorScheme}.png`),
        fullPage: true,
      });
      await page.getByRole("button", { name: "Aide", exact: true }).click();
      await expect(
        page.getByRole("dialog", { name: "Une commande, trois étapes" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "J’ai compris" }).click();
      await expect(
        page.getByRole("dialog", { name: "Une commande, trois étapes" }),
      ).toBeHidden();
      await page.getByRole("tab", { name: /À préparer/ }).focus();
      await page.keyboard.press("ArrowRight");
      await expect(
        page.getByRole("tab", { name: /À retirer/ }),
      ).toHaveAttribute("aria-selected", "true");
      expect(errors).toEqual([]);
      await ctx.close();
    }
  }
});
