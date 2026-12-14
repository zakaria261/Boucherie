// Accueil du site : contenu enregistré depuis l'app (table kv), sinon contenu
// de départ (lib/home-content.ts).
import {
  blockDefs,
  cardKinds,
  defaultHome,
  LIMITS,
  mergeHome,
  type Focus,
  type HomeCard,
  type HomeContent,
  type ShopState,
} from "../home-content";
import { getPublicProducts, kvGet, kvSet, transaction } from "./db";
import { getFestive } from "./fetes";
import { getOffers } from "./offers";
import { safePath } from "../campaigns";
import { HttpError, textField } from "./security";

const KEY = "accueil";

export async function getHome(): Promise<HomeContent> {
  try {
    const raw = await kvGet(KEY);
    return raw ? mergeHome(JSON.parse(raw)) : defaultHome;
  } catch {
    return defaultHome;
  }
}

/** Promotions, lots et fêtes en cours : certaines cartes en dépendent. */
export async function shopState(): Promise<ShopState> {
  const [products, offers, festive] = await Promise.all([getPublicProducts(), getOffers(), getFestive()]);
  const promos = products.filter((p) => p.promo && p.available);
  const lots = offers.lots.filter((l) => l.visible);
  return {
    festive: festive.visible,
    promoCount: promos.length,
    promoImage: promos[0]?.image || "",
    bestDiscount: Math.max(0, ...promos.map((p) => Math.round((1 - p.promo!.price / p.price) * 100))),
    lotPrice: lots.length ? Math.min(...lots.map((l) => l.price)) : 0,
  };
}

type Raw = Record<string, unknown>;
const record = (v: unknown) => (v && typeof v === "object" ? v : {}) as Raw;

/** Photos du site, importées dans l'app, ou vide si la photo est facultative. */
function photo(value: unknown, label: string, optional: boolean) {
  const image = String(value ?? "").trim();
  if (!image && optional) return "";
  if (!image) throw new HttpError(400, `${label} : ajoutez une photo.`);
  if (
    image.length > 250 ||
    !(
      /^\/images\/(plateaux\/)?[\p{L}\p{N}_-]+\.(jpg|png|webp)$/u.test(image) ||
      /^\/media\/[a-f0-9-]+\.webp$/.test(image) ||
      /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/photos\/[a-f0-9-]+\.webp$/.test(image)
    )
  )
    throw new HttpError(400, `${label} : utilisez une photo importée dans l’app.`);
  return image;
}
function focus(value: unknown): Focus {
  const [x, y] = Array.isArray(value) ? value.map(Number) : [50, 50];
  const clean = (n: number) => (Number.isFinite(n) ? Math.round(Math.min(100, Math.max(0, n))) : 50);
  return [clean(x), clean(y)];
}

function parseCards(value: unknown, what: string, max: number): HomeCard[] {
  if (!Array.isArray(value) || value.length > max) throw new HttpError(400, `${what} : ${max} au maximum.`);
  const cards = value.map((raw, n): HomeCard => {
    const x = record(raw);
    const kind = cardKinds.find((k) => k === x.kind);
    const id = String(x.id ?? "");
    if (!kind || !/^[a-z0-9-]{2,60}$/.test(id)) throw new HttpError(400, `${what} : carte ${n + 1} invalide.`);
    const name = String(x.title || "").trim() || `${what} ${n + 1}`;
    const label = `« ${name.slice(0, 60)} »`;
    const href = String(x.href ?? "").trim();
    if (href.length > 200 || !safePath(href)) throw new HttpError(400, `${label} : choisissez une page du site.`);
    return {
      id,
      kind,
      visible: x.visible !== false,
      image: photo(x.image, label, kind === "promotions"),
      focus: focus(x.focus),
      kicker: textField(x.kicker ?? "", `${label}, petit texte`, LIMITS.kicker, 0),
      // Vide : calculé d'après les promotions ou les lots en cours.
      title: textField(x.title ?? "", `${label}, titre`, LIMITS.title, kind === "promotions" || kind === "lots" ? 0 : 2),
      text: textField(x.text ?? "", `${label}, texte`, LIMITS.text, 0),
      cta: textField(x.cta ?? "", `${label}, bouton`, LIMITS.cta, 2),
      href,
    };
  });
  if (new Set(cards.map((c) => c.id)).size !== cards.length) throw new HttpError(400, `${what} : carte en double.`);
  return cards;
}

export function parseHome(body: Raw): Omit<HomeContent, "version"> {
  const blocks = Array.isArray(body.blocks) ? body.blocks.map(record) : [];
  if (!Array.isArray(body.faq) || body.faq.length > LIMITS.faq)
    throw new HttpError(400, `Questions : ${LIMITS.faq} au maximum.`);
  return {
    slides: parseCards(body.slides, "Grandes photos", LIMITS.slides),
    specialties: parseCards(body.specialties, "Spécialités", LIMITS.specialties),
    blocks: blockDefs.map((def) => {
      const x = blocks.find((b) => b.id === def.id);
      if (!x) return defaultHome.blocks.find((b) => b.id === def.id)!;
      const value = (key: "kicker" | "title" | "text") => {
        const field = def.fields.find((f) => f.key === key);
        return field
          ? textField(x[key] ?? "", `${def.label}, ${field.label.toLowerCase()}`, LIMITS[key], field.required ? 2 : 0)
          : "";
      };
      return {
        id: def.id,
        image: def.photo ? photo(x.image, def.label, !def.initial.image) : "",
        focus: focus(x.focus),
        kicker: value("kicker"),
        title: value("title"),
        text: value("text"),
      };
    }),
    faq: body.faq.map((raw, n) => {
      const x = record(raw);
      return {
        question: textField(x.question, `Question ${n + 1}`, 150, 3),
        answer: textField(x.answer, `Réponse ${n + 1}`, 1000, 3),
      };
    }),
  };
}

/** Enregistre si personne n'a modifié l'accueil entre-temps. */
export function saveHome(content: Omit<HomeContent, "version">, version: number): Promise<HomeContent> {
  return transaction(async () => {
    const current = await getHome();
    if (current.version !== version)
      throw new HttpError(409, "L’accueil a été modifié sur un autre appareil. Rechargez la page.");
    const next = { ...content, version: version + 1 };
    await kvSet(KEY, JSON.stringify(next));
    return next;
  });
}
