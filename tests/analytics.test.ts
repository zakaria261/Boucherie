import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildReport,
  classifySource,
  contactKind,
  earliestDay,
  periodRange,
  potential,
  topProducts,
  type ReportInput,
  type VisitRow,
} from "../lib/analytics.ts";
import type { Order, OrderItem, OrderStatus } from "../lib/types.ts";

// Vendredi 4 décembre 2026, 15h00 à Paris (UTC+1).
const TODAY = "2026-12-04";
const now = { date: TODAY, minutes: 15 * 60 };
const nowMs = Date.parse("2026-12-04T14:00:00Z");
/** Instant à Paris (hiver : UTC+1). */
const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+01:00`);
const iso = (day: string, hhmm: string) => new Date(at(day, hhmm)).toISOString();

let seq = 0;
function order(status: OrderStatus, createdAt: string, items: OrderItem[] = [], extra: Partial<Order> = {}): Order {
  seq++;
  return {
    id: `FB-${seq}`,
    token: String(seq),
    createdAt,
    updatedAt: createdAt,
    status,
    origin: "catalogue",
    customerType: "particulier",
    name: `Client ${seq}`,
    email: `client${seq}@example.com`,
    phone: "",
    whatsappOptIn: false,
    date: TODAY,
    time: "18:00",
    notes: "",
    items,
    total: null,
    history: [],
    ...extra,
  };
}
const priced = (name: string, total: number, extra: Partial<OrderItem> = {}): OrderItem =>
  ({ kind: "libre", name, quantity: 1, unit: "kg", note: "", price: null, total, ...extra }) as OrderItem;
const unpriced = (name: string, quantity = 1): OrderItem =>
  ({ kind: "libre", name, quantity, unit: "kg", note: "", price: null, total: null }) as OrderItem;
const visit = (day: string, hhmm: string, extra: Partial<VisitRow> = {}): VisitRow => ({
  day,
  firstAt: at(day, hhmm),
  lastAt: at(day, hhmm),
  source: "Accès direct",
  cartItems: 0,
  cartValue: 0,
  ordered: false,
  ...extra,
});
const input = (extra: Partial<ReportInput>): ReportInput => ({
  orders: [],
  visits: [],
  events: [],
  customers: [],
  measuredSince: "2026-10-01",
  now,
  nowMs,
  ...extra,
});

test("périodes : aujourd'hui à la même heure, 7 et 30 jours, mois en cours", () => {
  assert.deepEqual(periodRange("jour", now), {
    start: TODAY,
    end: TODAY,
    prevStart: "2026-12-03",
    prevEnd: "2026-12-03",
    cutoff: 900,
  });
  assert.deepEqual(periodRange("7j", now), {
    start: "2026-11-28",
    end: TODAY,
    prevStart: "2026-11-21",
    prevEnd: "2026-11-27",
    cutoff: null,
  });
  assert.equal(periodRange("30j", now).prevStart, "2026-10-06");
  assert.deepEqual(periodRange("mois", now), {
    start: "2026-12-01",
    end: TODAY,
    prevStart: "2026-11-01",
    prevEnd: "2026-11-04",
    cutoff: null,
  });
  // Le 31 mars se compare à tout février (28 jours), pas au 3 mars.
  assert.equal(periodRange("mois", { date: "2027-03-31", minutes: 600 }).prevEnd, "2027-02-28");
  assert.equal(earliestDay(now), "2026-10-06");
});

test("provenance des visites et liens de contact", () => {
  const own = "www.boucheriedufaubourg-amiens.com";
  assert.equal(classifySource("https://www.google.com/", "", own), "Google");
  assert.equal(classifySource("https://www.google.fr/search?q=boucherie", "", own), "Google");
  assert.equal(classifySource("https://maps.app.goo.gl/x", "", own), "Fiche Google");
  assert.equal(classifySource("", "gbp", own), "Fiche Google");
  assert.equal(classifySource("https://l.instagram.com/", "", own), "Instagram");
  assert.equal(classifySource("https://m.facebook.com/", "", own), "Facebook");
  assert.equal(classifySource("https://duckduckgo.com/", "", own), "Autres moteurs");
  assert.equal(classifySource("", "", own), "Accès direct");
  assert.equal(classifySource("https://boucheriedufaubourg-amiens.com/boutique", "", own), "Accès direct");
  assert.equal(classifySource("https://www.pagesjaunes.fr/", "", own), "Autres sites");
  assert.equal(classifySource("", "qr-vitrine", own), "QR code");

  assert.equal(contactKind("tel:+33322000000"), "appel");
  assert.equal(contactKind("mailto:contact@example.com"), "email");
  assert.equal(contactKind("https://wa.me/33600000000"), "whatsapp");
  assert.equal(contactKind("https://www.google.com/maps/dir/?api=1&destination=Amiens"), "itineraire");
  assert.equal(contactKind("https://maps.apple.com/?q=Amiens"), "itineraire");
  assert.equal(contactKind("https://www.instagram.com/boucherie"), "reseaux");
  assert.equal(contactKind("/boutique"), null);
  assert.equal(contactKind("https://www.google.com/search?q=avis"), null);
});

test("commandes, panier moyen et top produits sur la période", () => {
  const orders = [
    order("Retirée", iso(TODAY, "09:00"), [priced("Entrecôte", 3000)], { paidAmount: 3200 }),
    order("Acceptée", iso(TODAY, "11:00"), [priced("Entrecôte", 2000), priced("Merguez", 1000)]),
    order("Demande reçue", iso(TODAY, "14:30"), [unpriced("Gigot")]),
    order("Annulée", iso(TODAY, "10:00"), [priced("Entrecôte", 5000)]),
    // Hier : avant 15h compté dans la comparaison, après 15h ignoré.
    order("Retirée", iso("2026-12-03", "10:00"), [priced("Poulet", 1500)]),
    order("Retirée", iso("2026-12-03", "17:00"), [priced("Poulet", 1500)]),
  ];
  const report = buildReport("jour", input({ orders }));
  assert.equal(report.orders.value, 3, "la commande annulée n'est pas comptée");
  assert.equal(report.orders.previous, 1, "hier à la même heure");
  assert.equal(report.orders.change, 200);
  assert.equal(report.orders.customers, 3);
  assert.equal(report.orders.series.length, 16, "une case par heure, de 0h à 15h");
  // Panier moyen : 32 € encaissés et 30 € estimés ; la commande au poids n'est pas chiffrée.
  assert.equal(report.basket.value, 3100);
  assert.equal(report.basket.priced, 2);
  assert.equal(report.top[0].name, "Entrecôte");
  assert.equal(report.top[0].orders, 2);

  const top = topProducts([order("Acceptée", iso(TODAY, "09:00"), [unpriced("Bavette", 1), unpriced("bavette", 0.5)])]);
  assert.equal(top[0].orders, 1, "deux lignes du même article dans une commande : une commande");
  assert.equal(top[0].grams, 1500);
});

test("visiteurs, conversion, paniers abandonnés, contacts et sources", () => {
  const visits = [
    visit(TODAY, "09:00", { source: "Google" }),
    visit(TODAY, "10:00", { source: "Google", cartItems: 2, cartValue: 4500 }), // abandonné
    visit(TODAY, "13:50", { source: "Instagram", cartItems: 1, cartValue: 1200, lastAt: nowMs - 10 * 60 * 1000 }), // encore actif
    visit(TODAY, "11:00", { cartItems: 3, cartValue: 6000, ordered: true }),
    visit("2026-12-03", "09:00"),
    visit("2026-12-03", "10:00"),
  ];
  const orders = [
    order("Acceptée", iso(TODAY, "11:05")),
    order("Acceptée", iso(TODAY, "12:00"), [], { origin: "telephone" }), // pas une commande du site
  ];
  const report = buildReport(
    "jour",
    input({
      visits,
      orders,
      events: [
        { at: at(TODAY, "09:10"), type: "appel" },
        { at: at(TODAY, "10:10"), type: "itineraire" },
        { at: at(TODAY, "10:20"), type: "appel" },
      ],
    }),
  );
  assert.equal(report.visitors.value, 4);
  assert.equal(report.visitors.previous, 2);
  assert.equal(report.visitors.change, 100);
  assert.equal(report.conversion.value, 25, "1 commande du site pour 4 visiteurs");
  assert.equal(report.conversion.previous, 0);
  assert.equal(report.conversion.change, 25);
  assert.deepEqual(report.abandoned, { count: 1, value: 4500 });
  assert.equal(report.contacts.value, 3);
  assert.equal(report.contacts.byKind.appel, 2);
  assert.equal(report.contacts.byKind.itineraire, 1);
  assert.deepEqual(report.sources[0], { source: "Google", count: 2 });
});

test("pas de comparaison des visites avant le début de la mesure", () => {
  const report = buildReport("7j", input({ measuredSince: TODAY, visits: [visit(TODAY, "09:00")] }));
  assert.equal(report.visitors.value, 1);
  assert.equal(report.visitors.previous, null);
  assert.equal(report.visitors.change, null);
  assert.equal(report.conversion.value, 0);
  assert.equal(report.conversion.change, null);
  const none = buildReport("7j", input({ measuredSince: null }));
  assert.equal(none.conversion.value, null);
});

test("CA potentiel : demandes et commandes en cours, au poids à part", () => {
  const p = potential([
    order("Demande reçue", iso(TODAY, "09:00"), [priced("Côte de bœuf", 4000)]),
    order("Acceptée", iso(TODAY, "09:00"), [priced("Entrecôte", 2500)]),
    order("Prête", iso(TODAY, "09:00"), [priced("Merguez", 1000)]),
    order("En préparation", iso(TODAY, "09:00"), [unpriced("Gigot")]),
    order("Retirée", iso(TODAY, "09:00"), [priced("Poulet", 9999)]),
    order("Annulée", iso(TODAY, "09:00"), [priced("Poulet", 9999)]),
  ]);
  assert.deepEqual(p, { total: 7500, requests: 4000, accepted: 3500, unpriced: 1, count: 4 });
});
