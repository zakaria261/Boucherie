import { test } from "node:test";
import assert from "node:assert/strict";
import {
  attributedOrders,
  audience,
  audienceCounts,
  campaignChecks,
  consentSummary,
  DAY_MS,
  reachable,
  renderCampaign,
  safePath,
  templates,
  type AudienceInput,
  type Consent,
} from "../lib/campaigns.ts";
import type { Order, OrderItem, OrderStatus } from "../lib/types.ts";

const NOW = Date.parse("2026-12-04T10:00:00.000Z");
const ago = (days: number) => new Date(NOW - days * DAY_MS).toISOString();

let seq = 0;
function order(email: string, daysAgo: number, extra: Partial<Order> = {}, status: OrderStatus = "Retirée"): Order {
  seq++;
  return {
    id: `FB-${seq}`,
    token: String(seq),
    createdAt: ago(daysAgo),
    updatedAt: ago(daysAgo),
    status,
    origin: "catalogue",
    customerType: "particulier",
    name: `Client ${seq}`,
    email,
    phone: "",
    whatsappOptIn: false,
    date: "2026-12-04",
    time: "10:00",
    notes: "",
    items: [],
    total: null,
    history: [],
    ...extra,
  };
}
const consent = (email: string, status: Consent["status"], firstName?: string): Consent => ({
  email,
  status,
  at: ago(1),
  source: "commande",
  firstName,
});
const item = (name: string, extra: Partial<OrderItem> = {}): OrderItem =>
  ({ kind: "libre", name, quantity: 1, unit: "piece", note: "", price: null, total: null, ...extra }) as OrderItem;

const input = (extra: Partial<AudienceInput>): AudienceInput => ({ customers: [], orders: [], consents: [], nowMs: NOW, ...extra });
const emails = (list: { email: string }[]) => list.map((r) => r.email);

test("consentement : particulier seulement s'il est inscrit, pro sauf refus", () => {
  assert.equal(reachable(undefined, false), false);
  assert.equal(reachable({ status: "inscrit" }, false), true);
  assert.equal(reachable({ status: "en attente" }, false), false);
  assert.equal(reachable({ status: "désinscrit" }, false), false);
  assert.equal(reachable(undefined, true), true);
  assert.equal(reachable({ status: "désinscrit" }, true), false);
  assert.equal(reachable({ status: "en attente" }, true), false);
});

test("ciblage « tous » : anciens clients jamais prévenus exclus, désinscrits exclus, sans doublon", () => {
  const data = input({
    customers: [{ email: "Alice@Exemple.fr", firstName: "Alice", createdAt: ago(100) }],
    orders: [
      order("alice@exemple.fr", 10),
      order("ALICE@exemple.fr ", 5),
      order("ancien@exemple.fr", 200), // jamais prévenu : pas de consentement
      order("parti@exemple.fr", 3),
      order("pro@resto.fr", 20, { customerType: "pro" }),
    ],
    consents: [
      consent("alice@exemple.fr", "inscrit"),
      consent("parti@exemple.fr", "désinscrit"),
      consent("site@exemple.fr", "inscrit", "Samir"), // inscrit depuis le site, sans commande
      consent("attente@exemple.fr", "en attente"),
    ],
  });
  const all = audience({ kind: "tous" }, data);
  assert.deepEqual(emails(all), ["alice@exemple.fr", "pro@resto.fr", "site@exemple.fr"]);
  assert.equal(all.find((r) => r.email === "site@exemple.fr")?.firstName, "Samir");
  assert.equal(all.find((r) => r.email === "alice@exemple.fr")?.firstName, "Alice");
});

test("ciblages fidèles, nouveaux, inactifs, pros", () => {
  const data = input({
    orders: [
      order("fidele@x.fr", 5),
      order("fidele@x.fr", 40),
      order("fidele@x.fr", 90),
      order("nouveau@x.fr", 12),
      order("inactif@x.fr", 75),
      order("annule@x.fr", 70, {}, "Annulée"),
      order("pro@x.fr", 2, { companyId: "co-1" }),
    ],
    consents: ["fidele@x.fr", "nouveau@x.fr", "inactif@x.fr", "annule@x.fr"].map((e) => consent(e, "inscrit")),
  });
  assert.deepEqual(emails(audience({ kind: "fideles" }, data)), ["fidele@x.fr"]);
  assert.deepEqual(emails(audience({ kind: "nouveaux" }, data)), ["nouveau@x.fr", "pro@x.fr"]);
  assert.deepEqual(emails(audience({ kind: "inactifs" }, data)), ["inactif@x.fr"]);
  assert.deepEqual(emails(audience({ kind: "pros" }, data)), ["pro@x.fr"]);
  // Une commande annulée ne compte pas : le client n'est ni nouveau ni inactif.
  assert.ok(!emails(audience({ kind: "inactifs" }, data)).includes("annule@x.fr"));
  const counts = audienceCounts(data);
  assert.equal(counts.tous, 5);
  assert.equal(counts.fideles, 1);
  assert.equal(counts.pros, 1);
  assert.deepEqual(consentSummary(data), { reachable: 5, subscribed: 4, unsubscribed: 0, pending: 0 });
});

test("ciblage produit : par identifiant ou par nom, accents et casse ignorés", () => {
  const data = input({
    orders: [
      order("a@x.fr", 3, { items: [item("x", { kind: "catalogue", id: "p-merguez" } as Partial<OrderItem>)] }),
      order("b@x.fr", 3, { items: [item("Merguez maison")] }),
      order("c@x.fr", 3, { items: [item("MERGUEZ MAISON")] }),
      order("d@x.fr", 3, { items: [item("Côte de bœuf")] }),
    ],
    consents: ["a@x.fr", "b@x.fr", "c@x.fr", "d@x.fr"].map((e) => consent(e, "inscrit")),
  });
  const got = audience({ kind: "produit", product: { id: "p-merguez", name: "Merguez maison" } }, data);
  assert.deepEqual(emails(got), ["a@x.fr", "b@x.fr", "c@x.fr"]);
  assert.deepEqual(audience({ kind: "produit" }, data), []);
});

test("résultats : commandes des destinataires dans les 7 jours après l'envoi", () => {
  const sentAt = ago(10);
  const orders = [
    order("a@x.fr", 9, { paidAmount: 4200 }),
    order("a@x.fr", 2, { paidAmount: 1000 }), // trop tard
    order("b@x.fr", 8, { items: [item("Steak", { price: 1500, total: 1500 } as Partial<OrderItem>)] }),
    order("b@x.fr", 11, { paidAmount: 999 }), // avant l'envoi
    order("c@x.fr", 9, { paidAmount: 5000 }), // pas destinataire
    order("a@x.fr", 9, { paidAmount: 7000 }, "Annulée"),
  ];
  const got = attributedOrders(orders, new Set(["a@x.fr", "b@x.fr"]), sentAt);
  assert.equal(got.orders, 2);
  assert.equal(got.revenue, 4200 + 1500);
});

test("liens internes seulement", () => {
  assert.ok(safePath("/"));
  assert.ok(safePath("/catalogue?categorie=boeuf"));
  assert.ok(!safePath("//evil.example"));
  assert.ok(!safePath("https://evil.example"));
  assert.ok(!safePath("/\\evil.example"));
  assert.ok(!safePath("javascript:alert(1)"));
  for (const t of templates) assert.ok(safePath(t.button.href), t.id);
});

test("gabarit : texte échappé, prénom, désinscription, liens suivis", () => {
  const { html, text } = renderCampaign(
    {
      subject: "Arrivage <b>",
      preheader: "Aperçu",
      title: "Le <script>alert(1)</script> du week-end",
      body: "Premier paragraphe.\n\nSecond & dernier.",
      image: "/uploads/photo.jpg",
      button: { label: "Commander", href: "/catalogue" },
    },
    {
      siteUrl: "https://boucherie.test",
      shop: { name: "Boucherie du Faubourg", address: "1 rue Test, Amiens", phone: "" },
      firstName: "Léa",
      unsubscribeUrl: "https://boucherie.test/offres/desinscription?e=x&t=y",
      link: (path) => `https://boucherie.test/api/offres/clic?u=${encodeURIComponent(path)}`,
    },
  );
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("Bonjour Léa,"));
  assert.ok(html.includes("Second &amp; dernier."));
  assert.ok(html.includes("https://boucherie.test/uploads/photo.jpg"));
  assert.ok(html.includes("/api/offres/clic?u=%2Fcatalogue"));
  assert.ok(html.includes("offres/desinscription?e=x&amp;t=y"));
  assert.ok(text.includes("Se désinscrire : https://boucherie.test/offres/desinscription?e=x&t=y"));
  assert.ok(text.includes("Commander : https://boucherie.test/api/offres/clic?u=%2Fcatalogue"));
  const anonymous = renderCampaign(
    { subject: "s", preheader: "", title: "t", body: "b", image: "", button: null },
    {
      siteUrl: "https://boucherie.test",
      shop: { name: "B", address: "A", phone: "03" },
      firstName: "",
      unsubscribeUrl: "u",
      link: (p) => p,
    },
  );
  assert.ok(anonymous.html.includes("Bonjour,"));
  assert.ok(!anonymous.html.includes("<img src=\"https://boucherie.test/uploads"));
});

test("vérifications avant l'envoi", () => {
  const ok = campaignChecks({ subject: "Le colis du week-end", title: "Titre", body: "Texte", button: { label: "Voir", href: "/" } });
  assert.deepEqual(ok, { errors: [], tips: [] });
  const empty = campaignChecks({ subject: "", title: "", body: " ", button: { label: "Voir", href: "https://ailleurs.fr" } });
  assert.equal(empty.errors.length, 4);
  const spammy = campaignChecks({ subject: "PROMO GRATUIT !!!", title: "t", body: "b", button: null });
  assert.equal(spammy.errors.length, 0);
  assert.ok(spammy.tips.some((t) => t.includes("indésirables")));
  assert.ok(spammy.tips.some((t) => t.includes("bouton")));
});
