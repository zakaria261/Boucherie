import { test } from "node:test";
import assert from "node:assert/strict";
import { dayStats, focus, greeting, itemAmount, normalizeName, pickList, rush, trend } from "../lib/today.ts";
import type { Order, OrderItem, OrderStatus } from "../lib/types.ts";

const TODAY = "2026-12-04";
const now = { date: TODAY, minutes: 10 * 60 }; // 10h00

let seq = 0;
function order(status: OrderStatus, time: string, items: OrderItem[] = [], extra: Partial<Order> = {}): Order {
  seq++;
  return {
    id: `FB-${seq}`,
    token: String(seq),
    createdAt: "",
    updatedAt: "",
    status,
    origin: "catalogue",
    customerType: "particulier",
    name: `Client ${seq}`,
    email: "",
    phone: "",
    whatsappOptIn: false,
    date: TODAY,
    time,
    notes: "",
    items,
    total: null,
    history: [],
    ...extra,
  };
}
const kg = (name: string, quantity: number, extra: Partial<OrderItem> = {}): OrderItem =>
  ({ kind: "libre", name, quantity, unit: "kg", note: "", price: null, total: null, ...extra }) as OrderItem;
const pc = (name: string, quantity: number, extra: Partial<OrderItem> = {}): OrderItem =>
  ({ kind: "libre", name, quantity, unit: "piece", note: "", price: null, total: null, ...extra }) as OrderItem;
const catalog = (id: string, name: string, grams: number, quantity: number, total: number): OrderItem => ({
  id,
  name,
  unit: "kg",
  grams,
  quantity,
  price: 0,
  total,
  options: [],
});

test("salutation selon l'heure", () => {
  assert.equal(greeting({ date: TODAY, minutes: 6 * 60 + 30 }), "Bonjour");
  assert.equal(greeting({ date: TODAY, minutes: 18 * 60 }), "Bonsoir");
});

test("maintenant : préparation en retard, puis dans l'heure, puis client en retard, client attendu, prochain retrait", () => {
  const later = order("Acceptée", "15:00");
  const soon = order("En préparation", "10:40");
  const late = order("Acceptée", "09:30");
  const waiting = order("Prête", "09:00");
  const arriving = order("Prête", "10:20");
  assert.deepEqual(focus([later, soon, late, waiting, arriving], now), { kind: "late", order: late, minutes: 30 });
  assert.deepEqual(focus([later, soon, waiting, arriving], now), { kind: "soon", order: soon, minutes: 40 });
  assert.deepEqual(focus([later, waiting, arriving], now), { kind: "waiting", order: waiting, minutes: 60 });
  assert.deepEqual(focus([later, arriving], now), { kind: "arriving", order: arriving, minutes: 20 });
  assert.deepEqual(focus([later], now), { kind: "next", order: later, minutes: 300 });
  // Un client à peine en retard (moins de 15 min) est simplement attendu.
  assert.equal(focus([order("Prête", "09:50")], now)!.kind, "arriving");
  // Demandes, commandes closes et jours suivants : rien à faire maintenant.
  assert.equal(
    focus([order("Demande reçue", "10:10"), order("Retirée", "10:10"), order("Acceptée", "10:10", [], { date: "2026-12-05" })], now),
    null,
  );
  // Préparation d'hier jamais terminée : en retard.
  const yesterday = order("Acceptée", "", [], { date: "2026-12-03" });
  assert.equal(focus([yesterday], now)!.kind, "late");
});

test("rush : l'heure la plus chargée encore à venir, à partir de deux retraits", () => {
  const orders = [
    order("Acceptée", "09:15"),
    order("Acceptée", "09:45"),
    order("Acceptée", "09:50"), // la tranche 9h-10h est terminée à 10h
    order("Prête", "11:30"),
    order("Acceptée", "11:00"),
    order("Demande reçue", "11:45"),
    order("Annulée", "12:00"),
    order("Acceptée", "16:10"),
  ];
  assert.deepEqual(rush(orders, now), { hour: 11, count: 3 });
  assert.equal(rush([order("Acceptée", "11:00")], now), null);
});

test("quantités : kilos et pièces, articles du catalogue et listes libres", () => {
  assert.deepEqual(itemAmount(kg("Entrecôte", 1.5)), { grams: 1500, pieces: 0 });
  assert.deepEqual(itemAmount(pc("Merguez", 12)), { grams: 0, pieces: 12 });
  assert.deepEqual(itemAmount(catalog("p1", "Côte de bœuf", 1000, 2, 5980)), { grams: 2000, pieces: 0 });
  assert.equal(normalizeName("  ENTRECÔTE  maturée "), normalizeName("entrecote maturee"));
});

test("à sortir : regroupe par article, compte l'avancement, ignore les demandes", () => {
  const { lines, pending } = pickList(
    [
      order("Acceptée", "11:00", [kg("Entrecôte", 1), pc("Merguez", 6)]),
      order("En préparation", "12:00", [kg("entrecote", 2, { prepared: true }), pc("Merguez", 6)]),
      order("Prête", "09:00", [pc("Escalopes de poulet", 4)]),
      order("Demande reçue", "15:00", [kg("Entrecôte", 5)]),
      order("Acceptée", "11:00", [kg("Entrecôte", 9)], { date: "2026-12-05" }),
    ],
    TODAY,
  );
  assert.equal(pending, 1);
  assert.deepEqual(
    lines.map((l) => [l.name, l.grams, l.pieces, l.orders, l.done]),
    [
      ["Entrecôte", 3000, 0, 2, 1],
      ["Merguez", 0, 12, 2, 0],
      ["Escalopes de poulet", 0, 4, 1, 1], // déjà prête : en dernier
    ],
  );
});

test("chiffres du jour : estimé, sans prix, encaissé, poids, et tendance sur 7 jours", () => {
  const retired = order("Retirée", "09:00", [kg("Rôti", 1)], {
    total: 2400,
    paidAmount: 2450,
    history: [{ status: "Retirée", at: "2026-12-04T09:05:00.000Z" }],
  });
  const stats = dayStats(
    [
      retired,
      order("Prête", "11:00", [catalog("p1", "Côte de bœuf", 1000, 1, 3000)], { total: 3000 }),
      order("Acceptée", "12:00", [pc("Merguez", 6)]),
      order("Annulée", "12:00", [kg("Gigot", 2)], { total: 5000 }),
      order("Demande reçue", "12:00", [kg("Gigot", 2)], { total: 5000 }),
    ],
    TODAY,
  );
  assert.deepEqual(stats, { total: 3, prepared: 2, handed: 1, grams: 2000, estimate: 5400, unpriced: 1, received: 2450 });
  const priced = (total: number) => [catalog("p1", "Côte de bœuf", 1000, 1, total)];
  const lastWeek = order("Retirée", "10:00", priced(4000), { date: "2026-11-27" });
  assert.equal(trend([lastWeek, order("Acceptée", "10:00", priced(5000))], TODAY), 25);
  assert.equal(trend([order("Acceptée", "10:00", priced(5000))], TODAY), null);
});
