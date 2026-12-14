import { test, expect, devices, type APIRequestContext } from "@playwright/test";

// Accueil du site modifié depuis l'app : photos, textes, ordre, visibilité.
const origin = `http://127.0.0.1:${process.env.E2E_PORT || 3100}`;
const headers = { Origin: origin };
const auth = { email: "proprietaire@example.com", password: "Une-boucherie-2026-solide!" };

async function owner(request: APIRequestContext) {
  const setup = await request.post("/api/auth/setup", { headers, data: { ...auth, token: "test-installation-token-only" } });
  if (setup.status() !== 200) expect(setup.status()).toBe(403);
  expect((await request.post("/api/auth/login", { headers, data: auth })).ok()).toBeTruthy();
}

test("changer les photos, textes et l'ordre de l'accueil depuis l'app", async ({ browser, request }) => {
  await owner(request);
  const ctx = await browser.newContext({ ...devices["iPhone 15"], baseURL: origin, storageState: await request.storageState() });
  const app = await ctx.newPage();
  const site = await ctx.newPage();
  await app.goto("/admin/publications");
  await app.getByRole("link", { name: /Accueil du site/ }).click();
  await expect(app).toHaveURL("/admin/publications/accueil");

  // Spécialité : photo importée, cadrage, titre, première place.
  await app.getByRole("tab", { name: "Spécialités" }).click();
  await app.getByRole("button", { name: /Ma liste de courses/ }).click();
  const sheet = app.getByRole("dialog", { name: "Modifier" });
  const publish = sheet.getByRole("button", { name: "Mettre en ligne" });
  await expect(publish).toBeDisabled();
  await sheet.getByLabel("Photo", { exact: true }).setInputFiles("public/images/gigot.jpg");
  const photo = sheet.locator(".home-frame img");
  await expect(photo).toHaveAttribute("src", /^\/media\/.+\.webp$/);
  const uploaded = (await photo.getAttribute("src"))!;
  const frame = sheet.locator(".home-frame");
  const box = (await frame.boundingBox())!;
  await app.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await app.mouse.down();
  await app.mouse.move(box.x + box.width / 2 + 400, box.y + box.height / 2, { steps: 5 });
  await app.mouse.up();
  await expect(photo).toHaveCSS("object-position", /^0% /);
  await sheet.getByLabel("Titre", { exact: true }).fill("Votre liste, notre métier");
  for (let i = 0; i < 3; i++) await sheet.getByRole("button", { name: "Diminuer Place" }).click();
  await publish.click();
  await expect(sheet).toBeHidden();
  await expect(app.locator(".product-row").first()).toContainText("Votre liste, notre métier");

  await site.goto("/");
  const first = site.locator(".special-card").first();
  await expect(first.getByRole("heading")).toHaveText("Votre liste, notre métier");
  await expect(first.locator("img")).toHaveCSS("object-position", /^0% /);
  expect(decodeURIComponent((await first.locator("img").getAttribute("src"))!)).toContain(uploaded);

  // Grande photo : prise parmi les photos de la boutique, puis masquée.
  await app.getByRole("tab", { name: "Grandes photos" }).click();
  await app.getByRole("button", { name: /Plateaux à partager/ }).click();
  await sheet.getByRole("button", { name: "Prendre parmi mes photos" }).click();
  await sheet.getByRole("button", { name: "Merguez maison" }).click();
  await publish.click();
  await expect(sheet).toBeHidden();
  await site.goto("/");
  const slide = site.locator(".slide").filter({ hasText: "Plateaux à partager" });
  expect(decodeURIComponent((await slide.locator("img").getAttribute("src"))!)).toContain("/images/merguez-maison.jpg");
  await app.getByRole("button", { name: /Plateaux à partager/ }).click();
  await sheet.getByRole("switch", { name: /Visible sur le site/ }).click();
  await publish.click();
  await expect(sheet).toBeHidden();
  await site.goto("/");
  await expect(slide).toHaveCount(0);
  // De nouveau visible (les autres tests s'en servent).
  await app.getByRole("button", { name: /Plateaux à partager/ }).click();
  await sheet.getByRole("switch", { name: /Visible sur le site/ }).click();
  await publish.click();
  await expect(sheet).toBeHidden();
  await site.goto("/");
  await expect(slide).toHaveCount(1);

  // Carte ajoutée puis supprimée.
  await app.getByRole("button", { name: "Ajouter une grande photo" }).click();
  const creation = app.getByRole("dialog", { name: "Nouvelle carte" });
  await creation.getByLabel("Titre", { exact: true }).fill("Raclette du vendredi");
  await creation.getByRole("button", { name: "Mettre en ligne" }).click();
  await expect(creation.getByRole("alert")).toContainText("ajoutez une photo");
  await creation.getByRole("button", { name: "Prendre parmi mes photos" }).click();
  await creation.getByRole("button", { name: "Merguez maison" }).click();
  await creation.getByRole("button", { name: "Mettre en ligne" }).click();
  await expect(creation).toBeHidden();
  await site.goto("/");
  await expect(site.locator(".slide").filter({ hasText: "Raclette du vendredi" })).toHaveCount(1);
  await app.getByRole("button", { name: /Raclette du vendredi/ }).click();
  await sheet.getByRole("button", { name: "Supprimer cette carte" }).click();
  await sheet.getByRole("button", { name: "Toucher encore pour supprimer" }).click();
  await expect(app.getByRole("button", { name: /Raclette du vendredi/ })).toHaveCount(0);

  // Le reste : encart de l'accueil et question.
  await app.getByRole("tab", { name: "Le reste" }).click();
  await app.getByRole("button", { name: /^Guide des morceaux/ }).click();
  const guide = app.getByRole("dialog", { name: "Guide des morceaux" });
  await guide.getByLabel("Titre", { exact: true }).fill("Bien choisir son morceau");
  await guide.getByRole("button", { name: "Mettre en ligne" }).click();
  await expect(guide).toBeHidden();
  await site.goto("/");
  await expect(site.getByRole("heading", { name: "Bien choisir son morceau" })).toBeVisible();
  await ctx.close();
});

test("accueil : accès réservé, liens et photos externes refusés, modifications simultanées détectées", async ({ request, playwright }) => {
  const anonymous = await playwright.request.newContext({ baseURL: origin });
  expect((await anonymous.put("/api/admin/accueil", { headers, data: {} })).status()).toBe(401);
  await anonymous.dispose();
  await owner(request);
  const slide = { id: "essai", kind: "libre", visible: false, image: "/images/kefta.jpg", focus: [50, 50], kicker: "", title: "Essai", text: "", cta: "Voir", href: "/boutique" };
  const put = (patch: object, version = 9999) =>
    request.put("/api/admin/accueil", { headers, data: { version, slides: [{ ...slide, ...patch }], specialties: [], blocks: [], faq: [] } });
  expect((await put({ href: "https://evil.example" })).status()).toBe(400);
  expect((await put({ image: "https://evil.example/x.webp" })).status()).toBe(400);
  expect((await put({})).status()).toBe(409);
});
