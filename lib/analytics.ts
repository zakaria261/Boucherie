// Statistiques du site et de la boutique : définitions et calculs.
// Fonctions pures, sans dépendance au serveur ni au navigateur (testées par
// node --test) : le serveur leur passe les lignes brutes (visites anonymes,
// clics de contact, commandes, fiches clients) et reçoit des chiffres prêts à
// afficher. Le téléphone du boucher ne reçoit jamais les données brutes.
import type { Order } from "./types";
import { orderTotal } from "./requests.ts";
import { addDays, parisNow } from "./shop.ts";
import { isRequest, itemAmount, normalizeName } from "./today.ts";

type Now = { date: string; minutes: number };

/* ——— Périodes ——— */
export const periods = [
  { id: "jour", label: "Aujourd’hui" },
  { id: "7j", label: "7 jours" },
  { id: "30j", label: "30 jours" },
  { id: "mois", label: "Ce mois" },
] as const;
export type Period = (typeof periods)[number]["id"];

export type Range = {
  start: string;
  end: string;
  prevStart: string;
  prevEnd: string;
  /**
   * « Aujourd'hui » se compare à hier à la même heure (sinon une journée
   * commencée perdrait toujours contre une journée entière).
   */
  cutoff: number | null;
};

export function periodRange(period: Period, now: Now): Range {
  const today = now.date;
  if (period === "jour") {
    const yesterday = addDays(today, -1);
    return { start: today, end: today, prevStart: yesterday, prevEnd: yesterday, cutoff: now.minutes };
  }
  if (period === "7j" || period === "30j") {
    const n = period === "7j" ? 7 : 30;
    const start = addDays(today, -(n - 1));
    return { start, end: today, prevStart: addDays(start, -n), prevEnd: addDays(start, -1), cutoff: null };
  }
  // Ce mois : du 1er à aujourd'hui, comparé aux mêmes jours du mois précédent.
  const start = `${today.slice(0, 8)}01`;
  const lastOfPrevious = addDays(start, -1);
  const prevStart = `${lastOfPrevious.slice(0, 8)}01`;
  const sameDay = addDays(prevStart, Number(today.slice(8)) - 1);
  return { start, end: today, prevStart, prevEnd: sameDay < lastOfPrevious ? sameDay : lastOfPrevious, cutoff: null };
}

/** Premier jour dont les données sont nécessaires pour toutes les périodes. */
export function earliestDay(now: Now) {
  const a = periodRange("30j", now).prevStart;
  const b = periodRange("mois", now).prevStart;
  return a < b ? a : b;
}

/* ——— Provenance des visiteurs et clics de contact ——— */
const engines = /(^|\.)(bing|duckduckgo|qwant|ecosia|yahoo|yandex|startpage|search\.brave|lilo)\./;

/**
 * Provenance d'une visite, en mots simples. Le paramètre utm_source (lien de
 * la fiche Google, QR code de la vitrine…) l'emporte sur le site précédent.
 */
export function classifySource(referrer: string, utm: string, ownHost: string): string {
  const u = utm.toLowerCase().trim();
  if (u) {
    if (/gbp|business|maps|fiche/.test(u)) return "Fiche Google";
    if (u.includes("google")) return "Google";
    if (u.includes("insta") || u === "ig") return "Instagram";
    if (u.includes("facebook") || u === "fb") return "Facebook";
    if (u.includes("tiktok")) return "TikTok";
    if (u.includes("snap")) return "Snapchat";
    if (u.includes("whatsapp") || u === "wa") return "WhatsApp";
    if (u.includes("mail") || u.includes("newsletter")) return "E-mail";
    if (/qr|affiche|flyer|vitrine/.test(u)) return "QR code";
  }
  let host = "";
  try {
    host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, "");
  } catch {}
  const own = ownHost.toLowerCase().replace(/^www\./, "");
  if (!host || host === own) return u ? "Autres sites" : "Accès direct";
  if (/^maps\.google\./.test(host) || host === "maps.app.goo.gl") return "Fiche Google";
  if (/(^|\.)google\.[a-z.]+$/.test(host) || host.startsWith("com.google.android.googlequicksearchbox"))
    return "Google";
  if (engines.test(host)) return "Autres moteurs";
  if (/(^|\.)instagram\.com$/.test(host)) return "Instagram";
  if (/(^|\.)(facebook\.com|fb\.com|messenger\.com)$/.test(host)) return "Facebook";
  if (/(^|\.)tiktok\.com$/.test(host)) return "TikTok";
  if (/(^|\.)snapchat\.com$/.test(host)) return "Snapchat";
  if (/(^|\.)(whatsapp\.com|wa\.me)$/.test(host)) return "WhatsApp";
  return "Autres sites";
}

export const contactKinds = ["appel", "itineraire", "whatsapp", "email", "reseaux"] as const;
export type ContactKind = (typeof contactKinds)[number];
export const contactLabels: Record<ContactKind, string> = {
  appel: "Appels",
  itineraire: "Itinéraires",
  whatsapp: "WhatsApp",
  email: "E-mails",
  reseaux: "Réseaux sociaux",
};

/** Lien de contact du site : appel, itinéraire, WhatsApp, e-mail ou réseau social. */
export function contactKind(href: string): ContactKind | null {
  const h = href.trim().toLowerCase();
  if (h.startsWith("tel:")) return "appel";
  if (h.startsWith("mailto:")) return "email";
  if (h.startsWith("whatsapp:") || /^https?:\/\/(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|(www\.)?whatsapp\.com)\//.test(h))
    return "whatsapp";
  if (/google\.[a-z.]+\/maps|maps\.google\.|maps\.app\.goo\.gl|goo\.gl\/maps|maps\.apple\.com|waze\.com/.test(h))
    return "itineraire";
  if (/^https?:\/\/([a-z0-9-]+\.)*(instagram\.com|facebook\.com|fb\.com|tiktok\.com|snapchat\.com)/.test(h))
    return "reseaux";
  return null;
}

/* ——— Lignes brutes reçues du serveur ——— */
export type VisitRow = {
  day: string;
  firstAt: number;
  lastAt: number;
  source: string;
  cartItems: number;
  /** Valeur du panier en centimes, au dernier signal. */
  cartValue: number;
  ordered: boolean;
};
export type EventRow = { at: number; type: ContactKind };

/* ——— Chiffres ——— */
export type Metric = {
  value: number;
  previous: number | null;
  /** Évolution en % (null : pas de base de comparaison). */
  change: number | null;
  /** Mini-courbe : une valeur par jour (par heure pour « Aujourd'hui »). */
  series: number[];
};
export type Rate = {
  /** Pourcentage à une décimale, null sans visiteur. */
  value: number | null;
  previous: number | null;
  /** Écart en points de pourcentage. */
  change: number | null;
  series: number[];
};
export type TopProduct = { name: string; orders: number; grams: number; pieces: number };

export type Report = {
  period: Period;
  range: Range;
  orders: Metric & { customers: number };
  /** Panier moyen (centimes) des commandes chiffrées. */
  basket: Metric & { priced: number };
  top: TopProduct[];
  visitors: Metric;
  conversion: Rate;
  abandoned: { count: number; value: number };
  contacts: Metric & { byKind: Record<ContactKind, number> };
  sources: { source: string; count: number }[];
  customers: Metric & { total: number };
};

/** Commandes passées depuis le site (et non saisies par l'équipe). */
const SITE_ORIGINS = new Set(["catalogue", "liste", "lot", "plateau", "pro"]);
/** Un panier sans signe de vie depuis 30 minutes est abandonné. */
export const CART_IDLE_MS = 30 * 60 * 1000;

const change = (value: number, previous: number | null) =>
  previous === null || previous === 0 ? null : Math.round(((value - previous) / previous) * 100);
const round1 = (n: number) => Math.round(n * 10) / 10;

type Stamp = { date: string; minutes: number };
const stamp = (at: number | string) => parisNow(new Date(at));

/** Où tombe une date : dans la période, dans la période de comparaison, ou nulle part. */
function slot(r: Range, s: Stamp): "cur" | "prev" | null {
  if (s.date >= r.start && s.date <= r.end) return "cur";
  if (s.date >= r.prevStart && s.date <= r.prevEnd && (r.cutoff === null || s.minutes <= r.cutoff)) return "prev";
  return null;
}

/** Cases de la mini-courbe : heures de la journée, ou jours de la période. */
function bucketKeys(r: Range): string[] {
  if (r.cutoff !== null) return Array.from({ length: Math.floor(r.cutoff / 60) + 1 }, (_, h) => String(h));
  const keys: string[] = [];
  for (let d = r.start; d <= r.end; d = addDays(d, 1)) keys.push(d);
  return keys;
}
const bucketOf = (r: Range, s: Stamp) => (r.cutoff !== null ? String(Math.floor(s.minutes / 60)) : s.date);

/** Compte (ou additionne) des éléments datés sur la période et la précédente. */
function tally<T>(
  items: T[],
  at: (item: T) => Stamp,
  r: Range,
  weight: (item: T) => number = () => 1,
  comparable = true,
): Metric {
  const keys = bucketKeys(r);
  const index = new Map(keys.map((k, i) => [k, i]));
  const series = keys.map(() => 0);
  let value = 0;
  let previous = 0;
  for (const item of items) {
    const s = at(item);
    const where = slot(r, s);
    if (where === "cur") {
      const w = weight(item);
      value += w;
      const i = index.get(bucketOf(r, s));
      if (i !== undefined) series[i] += w;
    } else if (where === "prev") previous += weight(item);
  }
  const prev = comparable ? previous : null;
  return { value, previous: prev, change: change(value, prev), series };
}

const amountOf = (o: Order) => o.paidAmount ?? orderTotal(o.items) ?? o.total ?? null;
const customerKey = (o: Order) => (o.email || o.phone.replace(/\D/g, "") || o.name).trim().toLowerCase();

export function topProducts(orders: Order[], limit = 3): TopProduct[] {
  const lines = new Map<string, TopProduct>();
  for (const o of orders) {
    const seen = new Set<string>();
    for (const item of o.items) {
      const key = item.kind === "libre" ? `libre:${normalizeName(item.name)}` : `produit:${item.id}`;
      const line = lines.get(key) || { name: item.name, orders: 0, grams: 0, pieces: 0 };
      const { grams, pieces } = itemAmount(item);
      line.grams += grams;
      line.pieces += pieces;
      if (!seen.has(key)) line.orders += 1;
      seen.add(key);
      lines.set(key, line);
    }
  }
  return [...lines.values()].sort((a, b) => b.orders - a.orders || b.grams - a.grams || b.pieces - a.pieces).slice(0, limit);
}

/**
 * Argent « dans les tuyaux » : demandes à valider et commandes acceptées pas
 * encore remises. Les commandes au poids pas encore pesées sont comptées à part.
 */
export function potential(orders: Order[]) {
  let requests = 0;
  let accepted = 0;
  let unpriced = 0;
  let count = 0;
  for (const o of orders) {
    if (o.status === "Retirée" || o.status === "Annulée") continue;
    count++;
    const amount = orderTotal(o.items) ?? o.total;
    if (amount === null || amount === undefined) {
      unpriced++;
      continue;
    }
    if (isRequest(o)) requests += amount;
    else accepted += amount;
  }
  return { total: requests + accepted, requests, accepted, unpriced, count };
}
export type Potential = ReturnType<typeof potential>;

export type ReportInput = {
  orders: Order[];
  visits: VisitRow[];
  events: EventRow[];
  customers: { createdAt: string }[];
  /** Premier jour mesuré (null : aucune visite encore). */
  measuredSince: string | null;
  now: Now;
  nowMs: number;
};

export function buildReport(period: Period, input: ReportInput): Report {
  const { now, nowMs, measuredSince } = input;
  const r = periodRange(period, now);
  // Les visites ne se comparent qu'à une période entièrement mesurée.
  const comparable = measuredSince !== null && r.prevStart >= measuredSince;

  const placed = input.orders.filter((o) => o.status !== "Annulée");
  const orderStamp = (o: Order) => stamp(o.createdAt);
  const orders = tally(placed, orderStamp, r);
  const current = placed.filter((o) => slot(r, orderStamp(o)) === "cur");
  const customers = new Set(current.map(customerKey)).size;

  // Panier moyen : montant encaissé, sinon estimé ; commandes non chiffrées exclues.
  const priced = placed.filter((o) => (amountOf(o) ?? 0) > 0);
  const sum = tally(priced, orderStamp, r, (o) => amountOf(o)!);
  const count = tally(priced, orderStamp, r);
  const average = (total: number, n: number) => (n ? Math.round(total / n) : 0);
  const basketPrev =
    sum.previous !== null && count.previous ? average(sum.previous, count.previous) : null;
  const basket = {
    value: average(sum.value, count.value),
    previous: basketPrev,
    change: change(average(sum.value, count.value), basketPrev),
    series: sum.series.map((s, i) => average(s, count.series[i])),
    priced: count.value,
  };

  const visitStamp = (v: VisitRow) => stamp(v.firstAt);
  const visitors = tally(input.visits, visitStamp, r, () => 1, comparable);

  // Conversion : commandes passées sur le site, depuis le début de la mesure.
  const measured = placed.filter(
    (o) => SITE_ORIGINS.has(o.origin) && measuredSince !== null && orderStamp(o).date >= measuredSince,
  );
  const siteOrders = tally(measured, orderStamp, r, () => 1, comparable);
  const rate = (n: number, d: number) => (d ? Math.min(100, round1((n / d) * 100)) : null);
  const conversionValue = rate(siteOrders.value, visitors.value);
  const conversionPrev =
    visitors.previous !== null && siteOrders.previous !== null ? rate(siteOrders.previous, visitors.previous) : null;
  const conversion: Rate = {
    value: conversionValue,
    previous: conversionPrev,
    change: conversionValue !== null && conversionPrev !== null ? round1(conversionValue - conversionPrev) : null,
    series: visitors.series.map((v, i) => rate(siteOrders.series[i], v) ?? 0),
  };

  const abandonedVisits = input.visits.filter(
    (v) => slot(r, visitStamp(v)) === "cur" && v.cartItems > 0 && !v.ordered && nowMs - v.lastAt >= CART_IDLE_MS,
  );

  const contacts = tally(input.events, (e) => stamp(e.at), r, () => 1, comparable);
  const byKind = Object.fromEntries(contactKinds.map((k) => [k, 0])) as Record<ContactKind, number>;
  for (const e of input.events) if (slot(r, stamp(e.at)) === "cur") byKind[e.type]++;

  const sources = new Map<string, number>();
  for (const v of input.visits)
    if (slot(r, visitStamp(v)) === "cur") sources.set(v.source, (sources.get(v.source) || 0) + 1);

  return {
    period,
    range: r,
    orders: { ...orders, customers },
    basket,
    top: topProducts(current),
    visitors,
    conversion,
    abandoned: {
      count: abandonedVisits.length,
      value: abandonedVisits.reduce((s, v) => s + v.cartValue, 0),
    },
    contacts: { ...contacts, byKind },
    sources: [...sources].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
    customers: {
      ...tally(input.customers, (c) => stamp(c.createdAt), r),
      total: input.customers.length,
    },
  };
}

export function buildReports(input: ReportInput): Record<Period, Report> {
  return Object.fromEntries(periods.map((p) => [p.id, buildReport(p.id, input)])) as Record<Period, Report>;
}

/* ——— Direct ——— */
export type Live = {
  /** Visiteurs actifs dans les 5 dernières minutes. */
  online: number;
  /** Paniers garnis actifs dans les 30 dernières minutes, sans commande. */
  carts: number;
  cartValue: number;
};

/** Résumé de l'accueil : le direct et la semaine. */
export type SiteSummary = {
  live: Live;
  orders: Metric;
  visitors: Metric;
  conversion: Rate;
  measuredSince: string | null;
};

/** Écran Statistiques complet. */
export type Statistics = {
  reports: Record<Period, Report>;
  live: Live;
  potential: Potential;
  measuredSince: string | null;
};
