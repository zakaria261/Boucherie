// Calculs de l'écran « Aujourd'hui » : ce qui compte maintenant, le rush,
// les chiffres du jour et les quantités à sortir de la chambre froide.
// Fonctions pures (aucune dépendance au navigateur) : testées par node --test.
import type { Order, OrderItem } from "./types";
import { orderTotal } from "./requests.ts";
import { addDays, parisNow } from "./shop.ts";

type Now = { date: string; minutes: number };

const toMinutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};
export const isRequest = (o: Order) => o.status === "Demande reçue" || o.status === "En attente de validation";
const isOpen = (o: Order) => o.status !== "Retirée" && o.status !== "Annulée";
const toPrepare = (o: Order) => o.status === "Acceptée" || o.status === "En préparation";

/** Minutes entre maintenant et le retrait (négatif : dépassé). Sans heure : null. */
export function minutesUntil(o: Order, now: Now) {
  if (!o.time) return null;
  const days = Math.round((Date.parse(o.date) - Date.parse(now.date)) / 86400000);
  return days * 1440 + toMinutes(o.time) - now.minutes;
}

/** « Bonjour » jusqu'à 18 h, « Bonsoir » ensuite. */
export const greeting = (now: Now) => (now.minutes >= 18 * 60 ? "Bonsoir" : "Bonjour");

/* ——— Ce qui compte maintenant ——— */
export type Focus =
  | { kind: "late"; order: Order; minutes: number } // à préparer, retrait dépassé
  | { kind: "soon"; order: Order; minutes: number } // à préparer, retrait dans l'heure
  | { kind: "waiting"; order: Order; minutes: number } // prête, client en retard
  | { kind: "arriving"; order: Order; minutes: number } // prête, client attendu dans l'heure
  | { kind: "next"; order: Order; minutes: number | null } // prochain retrait du jour
  | null;

const SOON = 60;
const CUSTOMER_LATE = 15;

/**
 * La priorité du moment, dans cet ordre : une préparation en retard, une
 * préparation pour l'heure qui vient, un client en retard, un client qui
 * arrive, puis le prochain retrait de la journée.
 */
export function focus(orders: Order[], now: Now): Focus {
  const today = orders
    .filter((o) => isOpen(o) && !isRequest(o) && o.date <= now.date)
    .map((o) => ({
      o,
      // Sans heure, un retrait d'un jour passé compte depuis minuit ce jour-là.
      m: o.time
        ? minutesUntil(o, now)
        : o.date < now.date
          ? -(Math.round((Date.parse(now.date) - Date.parse(o.date)) / 86400000) * 1440 + now.minutes - 1440)
          : null,
    }))
    .sort((a, b) => (a.m ?? 1e9) - (b.m ?? 1e9));
  const pick = (test: (o: Order, m: number | null) => boolean) => today.find(({ o, m }) => test(o, m));
  const late = pick((o, m) => toPrepare(o) && m !== null && m < 0);
  if (late) return { kind: "late", order: late.o, minutes: -late.m! };
  const soon = pick((o, m) => toPrepare(o) && m !== null && m <= SOON);
  if (soon) return { kind: "soon", order: soon.o, minutes: soon.m! };
  const waiting = pick((o, m) => o.status === "Prête" && m !== null && m < -CUSTOMER_LATE);
  if (waiting) return { kind: "waiting", order: waiting.o, minutes: -waiting.m! };
  const arriving = pick((o, m) => o.status === "Prête" && m !== null && m <= SOON);
  if (arriving) return { kind: "arriving", order: arriving.o, minutes: arriving.m! };
  const next = today.find(({ o, m }) => o.date === now.date && (m === null || m >= 0));
  return next ? { kind: "next", order: next.o, minutes: next.m } : null;
}

/* ——— Rush ——— */
/** L'heure la plus chargée encore à venir aujourd'hui (au moins 2 retraits). */
export function rush(orders: Order[], now: Now) {
  const hours = new Map<number, number>();
  for (const o of orders) {
    if (!isOpen(o) || o.date !== now.date || !o.time) continue;
    const h = Math.floor(toMinutes(o.time) / 60);
    if ((h + 1) * 60 <= now.minutes) continue;
    hours.set(h, (hours.get(h) || 0) + 1);
  }
  let best: { hour: number; count: number } | null = null;
  for (const [hour, count] of [...hours].sort((a, b) => a[0] - b[0]))
    if (count >= 2 && (!best || count > best.count)) best = { hour, count };
  return best;
}

/* ——— Poids et quantités ——— */
/** Poids (g) et pièces d'une ligne. Un article sans poids connu compte en pièces. */
export function itemAmount(item: OrderItem): { grams: number; pieces: number } {
  if (item.kind === "libre") {
    if (item.unit === "kg") return { grams: Math.round(item.quantity * 1000), pieces: 0 };
    if (item.unit === "g") return { grams: Math.round(item.quantity), pieces: 0 };
    return { grams: 0, pieces: item.quantity };
  }
  if (item.unit === "kg" || item.unit === "100g") return { grams: item.grams * item.quantity, pieces: 0 };
  return { grams: 0, pieces: item.quantity };
}

/** « Entrecôte », « entrecote » et « ENTRECÔTE » désignent la même chose. */
export const normalizeName = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’']/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export type PickLine = {
  key: string;
  name: string;
  grams: number;
  pieces: number;
  /** Commandes qui contiennent cet article. */
  orders: number;
  /** Parmi elles, celles où l'article est déjà préparé. */
  done: number;
};

/**
 * Quantités totales à sortir pour une journée, toutes commandes acceptées
 * confondues (les demandes pas encore validées sont comptées à part).
 */
export function pickList(orders: Order[], date: string) {
  const lines = new Map<string, PickLine>();
  let pending = 0;
  for (const o of orders) {
    if (o.date !== date || !isOpen(o)) continue;
    if (isRequest(o)) {
      pending++;
      continue;
    }
    for (const item of o.items) {
      const key = item.kind === "libre" ? `libre:${normalizeName(item.name)}` : `produit:${item.id}`;
      const line = lines.get(key) || { key, name: item.name, grams: 0, pieces: 0, orders: 0, done: 0 };
      const { grams, pieces } = itemAmount(item);
      line.grams += grams;
      line.pieces += pieces;
      line.orders += 1;
      if (item.prepared || o.status === "Prête") line.done += 1;
      lines.set(key, line);
    }
  }
  // Le plus lourd d'abord : c'est ce qui se voit en chambre froide.
  const sorted = [...lines.values()].sort(
    (a, b) => (a.done === a.orders ? 1 : 0) - (b.done === b.orders ? 1 : 0) || b.grams - a.grams || b.pieces - a.pieces,
  );
  return { lines: sorted, pending };
}

/* ——— Chiffres du jour ——— */
const amountOf = (o: Order) => orderTotal(o.items) ?? o.total;
/** Encaissements saisis ce jour-là, quelle que soit la date de retrait prévue. */
const paidOn = (o: Order, date: string) =>
  o.paidAmount !== undefined &&
  o.history.some((e) => e.status === "Retirée" && parisNow(new Date(e.at)).date === date);

export function dayStats(orders: Order[], date: string) {
  const day = orders.filter((o) => o.date === date && o.status !== "Annulée" && !isRequest(o));
  let estimate = 0;
  let unpriced = 0;
  let grams = 0;
  for (const o of day) {
    const amount = amountOf(o);
    if (amount === null || amount === undefined) unpriced++;
    else estimate += amount;
    for (const item of o.items) grams += itemAmount(item).grams;
  }
  return {
    total: day.length,
    prepared: day.filter((o) => o.status === "Prête" || o.status === "Retirée").length,
    handed: day.filter((o) => o.status === "Retirée").length,
    grams,
    estimate,
    unpriced,
    received: orders.filter((o) => paidOn(o, date)).reduce((sum, o) => sum + (o.paidAmount || 0), 0),
  };
}

/** Évolution du montant des commandes par rapport au même jour la semaine précédente. */
export function trend(orders: Order[], date: string) {
  const before = dayStats(orders, addDays(date, -7)).estimate;
  if (!before) return null;
  return Math.round(((dayStats(orders, date).estimate - before) / before) * 100);
}
