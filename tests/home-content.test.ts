import { test } from "node:test";
import assert from "node:assert/strict";
import { blockDefs, defaultHome, mergeHome, placeAt, siteCards, sitePlateaux, type ShopState } from "../lib/home-content.ts";

const shop: ShopState = { festive: true, promoCount: 2, promoImage: "/images/kefta.jpg", bestDiscount: 20, lotPrice: 1300 };
const ids = (cards: { id: string }[]) => cards.map((c) => c.id);

test("les cartes suivent la boutique : fêtes, promotions et lots", () => {
  assert.deepEqual(ids(siteCards(defaultHome.slides, shop)), ["fetes", "plateaux", "promotions", "lots"]);
  const quiet = { festive: false, promoCount: 0, promoImage: "", bestDiscount: 0, lotPrice: 0 };
  assert.deepEqual(ids(siteCards(defaultHome.slides, quiet)), ["plateaux"]);
  const hidden = defaultHome.slides.map((c) => ({ ...c, visible: c.id !== "plateaux" }));
  assert.ok(!ids(siteCards(hidden, shop)).includes("plateaux"));
});

test("champ vide : calculé ; champ rempli dans l'app : respecté", () => {
  const [, , promo, lots] = siteCards(defaultHome.slides, shop);
  assert.equal(promo.title, "Jusqu’à −20 % cette semaine");
  assert.equal(promo.image, "/images/kefta.jpg");
  assert.match(lots.title, /^Nos lots dès 13\s€$/);
  const own = siteCards([{ ...defaultHome.slides[2], title: "Mon titre", image: "/media/a.webp" }], shop)[0];
  assert.equal(own.title, "Mon titre");
  assert.equal(own.image, "/media/a.webp");
});

test("changer de place, sans doublon", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(ids(placeAt(list, { id: "c" }, 0)), ["c", "a", "b"]);
  assert.deepEqual(ids(placeAt(list, { id: "a" }, 2)), ["b", "c", "a"]);
  assert.deepEqual(ids(placeAt(list, { id: "d" }, 3)), ["a", "b", "c", "d"]);
});

test("un contenu enregistré garde ses choix et reçoit les nouveaux encarts", () => {
  const guide = { ...defaultHome.blocks.find((b) => b.id === "guide")!, title: "Mon guide" };
  const home = mergeHome({ version: 4, blocks: [guide] });
  assert.equal(home.version, 4);
  assert.equal(home.blocks.length, blockDefs.length);
  assert.equal(home.blocks.find((b) => b.id === "guide")!.title, "Mon guide");
  assert.deepEqual(mergeHome({ slides: [] }).slides, []);
});

test("plateaux : nom et photo choisis, grammages inchangés", () => {
  const blocks = defaultHome.blocks.map((b) => (b.id === "pierrade-plancha" ? { ...b, title: "Raclette", image: "/media/b.webp" } : b));
  const p = sitePlateaux({ ...defaultHome, blocks }).find((x) => x.id === "pierrade-plancha")!;
  assert.equal(p.name, "Raclette");
  assert.equal(p.image, "/media/b.webp");
  assert.deepEqual(p.perPerson, [200, 250]);
});
