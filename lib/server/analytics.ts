// Mesure d'audience du site, interne et anonyme (exemptée de consentement
// selon les règles de la CNIL) :
// - aucun cookie ni stockage sur l'appareil du visiteur pour la mesure ;
// - l'adresse IP n'est jamais enregistrée : elle sert seulement, avec le
//   navigateur, à calculer un identifiant haché avec une clé tirée au hasard
//   chaque jour puis effacée. Impossible de suivre quelqu'un d'un jour à l'autre ;
// - « Ne pas me pister » (GPC, DNT) respecté, robots et équipe exclus ;
// - données effacées au bout de 25 mois.
import { createHash, randomBytes } from "node:crypto";
import { addDays, parisNow } from "@/lib/shop";
import {
  buildReport,
  buildReports,
  classifySource,
  contactKinds,
  earliestDay,
  potential,
  type ContactKind,
  type EventRow,
  type Live,
  type ReportInput,
  type SiteSummary,
  type Statistics,
  type VisitRow,
} from "@/lib/analytics";
import { all, exec, getOrders, kvGet, one } from "./db";
import { getCustomers } from "./customer-records";
import { sessionCookie } from "./security";

/** 25 mois, durée maximale recommandée par la CNIL. */
const RETENTION_DAYS = 760;
const START_KEY = "mesure-debut";
const SALT_PREFIX = "mesure-sel:";

const BOTS =
  /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|facebookexternalhit|whatsapp|telegram|skype|discord|curl|wget|python|axios|node-fetch|go-http|java\/|okhttp|monitor|uptime/i;

// Clé du jour gardée en mémoire : une lecture en base par jour et par instance.
let cachedSalt: { day: string; salt: string } | null = null;

async function dailySalt(day: string) {
  if (cachedSalt?.day === day) return cachedSalt.salt;
  const key = `${SALT_PREFIX}${day}`;
  let salt = await kvGet(key);
  if (!salt) {
    await exec("INSERT INTO kv VALUES (?, ?) ON CONFLICT (key) DO NOTHING", key, randomBytes(24).toString("hex"));
    salt = (await kvGet(key))!;
    // Première visite du jour : la clé de la veille disparaît (plus aucun lien
    // possible entre les jours), et les données trop anciennes sont effacées.
    await exec("DELETE FROM kv WHERE key LIKE 'mesure-sel:%' AND key <> ?", key);
    await exec("INSERT INTO kv VALUES (?, ?) ON CONFLICT (key) DO NOTHING", START_KEY, day);
    const cutoff = addDays(day, -RETENTION_DAYS);
    await exec("DELETE FROM visits WHERE day < ?", cutoff);
    await exec("DELETE FROM site_events WHERE day < ?", cutoff);
  }
  cachedSalt = { day, salt };
  return salt;
}

/** Identifiant anonyme du visiteur pour aujourd'hui, ou null s'il ne doit pas être compté. */
async function visitorOf(request: Request) {
  const h = request.headers;
  if (h.get("sec-gpc") === "1" || h.get("dnt") === "1") return null;
  // L'équipe connectée qui regarde le site ne gonfle pas les chiffres.
  if ((h.get("cookie") || "").includes(`${sessionCookie}=`)) return null;
  const ua = h.get("user-agent") || "";
  if (!ua || BOTS.test(ua)) return null;
  const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || "local";
  const { date } = parisNow();
  const salt = await dailySalt(date);
  return { day: date, id: createHash("sha256").update(`${salt}|${ip}|${ua}`).digest("hex").slice(0, 20) };
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const int = (value: unknown, max: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(0, Math.round(value))) : 0;

/**
 * Enregistre un signal du site : page vue, présence (toutes les minutes tant
 * que la page est affichée) ou clic sur un lien de contact.
 */
export async function recordHit(request: Request, body: Record<string, unknown>) {
  const type = body.t;
  if (type !== "vue" && type !== "ping" && type !== "clic") return;
  const kind = body.kind as ContactKind;
  if (type === "clic" && !contactKinds.includes(kind)) return;
  const visitor = await visitorOf(request);
  if (!visitor) return;
  const now = Date.now();
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").split(",")[0].split(":")[0];
  await exec(
    `INSERT INTO visits (day, visitor, first_at, last_at, pages, source, landing, cart_items, cart_value, ordered)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
     ON CONFLICT (day, visitor) DO UPDATE SET
       last_at = excluded.last_at,
       pages = LEAST(visits.pages + excluded.pages, 1000),
       cart_items = excluded.cart_items,
       cart_value = excluded.cart_value`,
    visitor.day,
    visitor.id,
    now,
    now,
    type === "vue" ? 1 : 0,
    classifySource(text(body.ref, 500), text(body.utm, 60), host),
    text(body.path, 200) || "/",
    int(body.items, 999),
    int(body.value, 10_000_000),
  );
  // 50 clics de contact au plus par visiteur et par jour : un abus ne fausse pas les chiffres.
  if (type === "clic")
    await exec(
      "INSERT INTO site_events (at, day, visitor, type) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM site_events WHERE day = ? AND visitor = ?) < 50",
      now,
      visitor.day,
      visitor.id,
      kind,
      visitor.day,
      visitor.id,
    );
}

/** La visite a abouti à une commande : son panier ne compte plus comme abandonné. */
export async function markOrdered(request: Request) {
  try {
    const visitor = await visitorOf(request);
    if (visitor)
      await exec("UPDATE visits SET ordered = 1 WHERE day = ? AND visitor = ?", visitor.day, visitor.id);
  } catch (error) {
    console.error("mesure", error);
  }
}

export async function liveNow(nowMs = Date.now()): Promise<Live> {
  const since = addDays(parisNow().date, -1);
  const row = await one<{ online: number; carts: number; value: number }>(
    `SELECT COUNT(*) FILTER (WHERE last_at >= ?) AS online,
            COUNT(*) FILTER (WHERE last_at >= ? AND cart_items > 0 AND ordered = 0) AS carts,
            COALESCE(SUM(cart_value) FILTER (WHERE last_at >= ? AND cart_items > 0 AND ordered = 0), 0) AS value
       FROM visits WHERE day >= ?`,
    nowMs - 5 * 60 * 1000,
    nowMs - 30 * 60 * 1000,
    nowMs - 30 * 60 * 1000,
    since,
  );
  return { online: Number(row?.online || 0), carts: Number(row?.carts || 0), cartValue: Number(row?.value || 0) };
}

async function reportInput(): Promise<ReportInput> {
  const now = parisNow();
  const from = earliestDay(now);
  const [visits, events, orders, customers, since] = await Promise.all([
    all<VisitRow & { ordered: number | boolean }>(
      'SELECT day, first_at AS "firstAt", last_at AS "lastAt", source, cart_items AS "cartItems", cart_value AS "cartValue", ordered FROM visits WHERE day >= ?',
      from,
    ),
    all<EventRow>("SELECT at, type FROM site_events WHERE day >= ?", from),
    getOrders(),
    getCustomers(),
    kvGet(START_KEY),
  ]);
  return {
    orders,
    visits: visits.map((v) => ({
      ...v,
      firstAt: Number(v.firstAt),
      lastAt: Number(v.lastAt),
      cartItems: Number(v.cartItems),
      cartValue: Number(v.cartValue),
      ordered: Boolean(Number(v.ordered)),
    })),
    events: events.map((e) => ({ at: Number(e.at), type: e.type })),
    customers,
    measuredSince: since || null,
    now,
    nowMs: Date.now(),
  };
}

/** Tout l'écran Statistiques : les quatre périodes, calculées en une fois. */
export async function getStatistics(): Promise<Statistics> {
  const [input, live] = await Promise.all([reportInput(), liveNow()]);
  return {
    reports: buildReports(input),
    live,
    potential: potential(input.orders),
    measuredSince: input.measuredSince,
  };
}

/** Bloc « Site & boutique » de l'accueil. */
export async function getSiteSummary(): Promise<SiteSummary> {
  const [input, live] = await Promise.all([reportInput(), liveNow()]);
  const week = buildReport("7j", input);
  return {
    live,
    orders: week.orders,
    visitors: week.visitors,
    conversion: week.conversion,
    measuredSince: input.measuredSince,
  };
}
