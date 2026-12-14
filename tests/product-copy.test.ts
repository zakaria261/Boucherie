import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GENERIC_DESCRIPTION, productBadges, productCopy, withCopy } from "../lib/product-copy.ts";

const seed = JSON.parse(readFileSync(new URL("../lib/products.json", import.meta.url), "utf8")) as { id: string }[];

test("chaque produit du catalogue de départ a sa propre description", () => {
  assert.deepEqual(seed.map((p) => p.id.normalize("NFC")).filter((id) => !productCopy[id]), []);
  assert.equal(Object.keys(productCopy).length, 61);
  assert.equal(new Set(Object.values(productCopy)).size, 61);
  for (const id of Object.keys(productBadges)) assert.ok(productCopy[id], id);
});

test("le texte de départ ou vide est remplacé, un texte personnalisé est gardé", () => {
  const p = { id: "merguez-maison", description: GENERIC_DESCRIPTION, badge: "Fait maison" };
  assert.deepEqual(withCopy(p), { ...p, description: productCopy[p.id], badge: "La signature du Faubourg" });
  assert.equal(withCopy({ ...p, description: "" })?.description, productCopy[p.id]);
  assert.equal(withCopy({ ...p, description: "Mon texte", badge: "Ma mention" }), null);
  assert.equal(withCopy({ id: "inconnu", description: GENERIC_DESCRIPTION, badge: "" }), null);
});
