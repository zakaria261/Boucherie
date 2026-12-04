// Campagnes e-mail : consentements, ciblage et gabarit des e-mails.
// Fonctions pures (testées par node --test), partagées par le serveur (envoi)
// et l'app (aperçu en direct, compteurs de destinataires).
//
// Règle française (CNIL, art. L34-5 CPCE) appliquée ici :
// - un particulier ne reçoit des offres que s'il est « inscrit » : prévenu à
//   la commande sans refuser (exception « client »), ou inscrit lui-même ;
// - un professionnel peut être démarché sur son activité, sauf s'il refuse ;
// - toute personne désinscrite n'est plus jamais contactée.
import type { Order } from "./types";
import { orderTotal } from "./requests.ts";
import { normalizeName } from "./today.ts";

/* ——— Consentement ——— */
export type ConsentStatus = "inscrit" | "désinscrit" | "en attente";
export type ConsentSource = "commande" | "site" | "espace client" | "boutique" | "lien de désinscription";
export type Consent = {
  email: string;
  status: ConsentStatus;
  at: string;
  source: ConsentSource;
  firstName?: string;
  /** Campagne d'où vient la désinscription. */
  campaign?: string;
};

/* ——— Campagnes ——— */
export const segmentKinds = ["tous", "fideles", "nouveaux", "inactifs", "pros", "produit"] as const;
export type SegmentKind = (typeof segmentKinds)[number];
export const segmentLabels: Record<SegmentKind, { label: string; detail: string }> = {
  tous: { label: "Tous les inscrits", detail: "Clients inscrits aux offres et professionnels" },
  fideles: { label: "Clients fidèles", detail: "3 commandes ou plus" },
  nouveaux: { label: "Nouveaux clients", detail: "Première commande il y a moins de 30 jours" },
  inactifs: { label: "À reconquérir", detail: "Aucune commande depuis 60 jours" },
  pros: { label: "Professionnels", detail: "Restaurants, traiteurs, entreprises" },
  produit: { label: "Ont acheté un produit", detail: "Clients qui ont déjà commandé ce produit" },
};
export type Segment = { kind: SegmentKind; product?: { id: string; name: string } };

export type CampaignStatus = "brouillon" | "envoi" | "pause" | "envoyée";
export type CampaignButton = { label: string; href: string };
export type Campaign = {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  status: CampaignStatus;
  subject: string;
  /** Texte d'aperçu affiché après l'objet dans la boîte de réception. */
  preheader: string;
  title: string;
  /** Message en texte simple ; une ligne vide sépare les paragraphes. */
  body: string;
  /** Photo (adresse absolue ou chemin du site), facultative. */
  image: string;
  button: CampaignButton | null;
  segment: Segment;
  sentAt?: string;
  recipients?: number;
  /** Envoi interrompu (limite du fournisseur d'e-mails) : reprise possible. */
  pauseReason?: string;
};

export const DAY_MS = 86_400_000;

/* ——— Ciblage ——— */
export type Recipient = { email: string; firstName: string };
type CustomerLike = { email: string; firstName: string; createdAt: string };

const placed = (o: Order) => o.status !== "Annulée";
const isPro = (o: Order) => o.customerType === "pro" || Boolean(o.companyId);
export const emailKey = (email: string) => email.trim().toLowerCase();

/** Peut-on écrire à cette adresse ? */
export function reachable(consent: Pick<Consent, "status"> | undefined, pro: boolean) {
  if (consent?.status === "inscrit") return true;
  // Professionnel : démarchage permis sur son activité, sauf refus.
  return pro && consent?.status !== "désinscrit" && consent?.status !== "en attente";
}

export type AudienceInput = {
  customers: CustomerLike[];
  orders: Order[];
  consents: Consent[];
  nowMs: number;
};

/** Destinataires d'un ciblage, sans doublon. */
export function audience(segment: Segment, input: AudienceInput): Recipient[] {
  const consents = new Map(input.consents.map((c) => [emailKey(c.email), c]));
  const byEmail = new Map<string, Order[]>();
  for (const o of input.orders) {
    if (!o.email || !placed(o)) continue;
    const key = emailKey(o.email);
    byEmail.set(key, [...(byEmail.get(key) || []), o]);
  }
  const people = new Map<string, Recipient>();
  for (const c of input.customers) people.set(emailKey(c.email), { email: emailKey(c.email), firstName: c.firstName });
  for (const [email, orders] of byEmail)
    if (!people.has(email)) people.set(email, { email, firstName: orders[0].firstName || "" });
  // Inscrits depuis le site, sans commande.
  for (const c of input.consents)
    if (!people.has(emailKey(c.email))) people.set(emailKey(c.email), { email: emailKey(c.email), firstName: c.firstName || "" });

  const product = segment.product;
  const productName = product ? normalizeName(product.name) : "";
  const result: Recipient[] = [];
  for (const [email, person] of people) {
    const orders = byEmail.get(email) || [];
    const pro = orders.some(isPro);
    if (!reachable(consents.get(email), pro)) continue;
    const dates = orders.map((o) => Date.parse(o.createdAt)).filter(Number.isFinite).sort((a, b) => a - b);
    const first = dates[0];
    const last = dates[dates.length - 1];
    const keep =
      segment.kind === "tous" ||
      (segment.kind === "fideles" && orders.length >= 3) ||
      (segment.kind === "nouveaux" && first !== undefined && input.nowMs - first <= 30 * DAY_MS) ||
      (segment.kind === "inactifs" && last !== undefined && input.nowMs - last > 60 * DAY_MS) ||
      (segment.kind === "pros" && pro) ||
      (segment.kind === "produit" &&
        !!product &&
        orders.some((o) =>
          o.items.some((i) => (i.kind !== "libre" && i.id === product.id) || normalizeName(i.name) === productName),
        ));
    if (keep) result.push({ ...person, firstName: person.firstName || consents.get(email)?.firstName || "" });
  }
  return result.sort((a, b) => a.email.localeCompare(b.email));
}

/** Nombre de destinataires pour chaque ciblage (hors « produit »). */
export function audienceCounts(input: AudienceInput) {
  return Object.fromEntries(
    segmentKinds.filter((k) => k !== "produit").map((k) => [k, audience({ kind: k }, input).length]),
  ) as Record<Exclude<SegmentKind, "produit">, number>;
}

/** Bilan des inscriptions, pour l'écran Campagnes. */
export function consentSummary(input: AudienceInput) {
  const all = audience({ kind: "tous" }, input).length;
  const consents = input.consents;
  return {
    reachable: all,
    subscribed: consents.filter((c) => c.status === "inscrit").length,
    unsubscribed: consents.filter((c) => c.status === "désinscrit").length,
    pending: consents.filter((c) => c.status === "en attente").length,
  };
}

/* ——— Résultats ——— */
/** Commandes passées par les destinataires dans les 7 jours suivant l'envoi. */
export function attributedOrders(orders: Order[], recipients: Set<string>, sentAt: string) {
  const from = Date.parse(sentAt);
  const until = from + 7 * DAY_MS;
  const matched = orders.filter((o) => {
    const at = Date.parse(o.createdAt);
    return placed(o) && o.email && recipients.has(emailKey(o.email)) && at >= from && at <= until;
  });
  const revenue = matched.reduce((sum, o) => sum + (o.paidAmount ?? orderTotal(o.items) ?? o.total ?? 0), 0);
  return { orders: matched.length, revenue };
}

/* ——— Modèles de départ (textes génériques : aucun prix ni produit inventé) ——— */
export type Template = { id: string; label: string; subject: string; preheader: string; title: string; body: string; button: CampaignButton };
export const templates: Template[] = [
  {
    id: "week-end",
    label: "Offre du week-end",
    subject: "Ce week-end chez votre boucher",
    preheader: "Commandez en ligne, retirez au comptoir.",
    title: "Préparez votre week-end",
    body: "Pour vos repas du week-end, votre boucher vous a préparé une sélection de viandes et de préparations maison.\n\nCommandez dès maintenant sur notre site : nous préparons votre commande et elle vous attend au comptoir.",
    button: { label: "Voir la boutique", href: "/boutique" },
  },
  {
    id: "arrivage",
    label: "Arrivage",
    subject: "Nouvel arrivage à la boucherie",
    preheader: "Les premiers servis seront les mieux servis.",
    title: "Nouvel arrivage",
    body: "Un nouvel arrivage vient d’entrer en boutique.\n\nRéservez votre part en ligne : nous la préparons pour l’heure de votre choix.",
    button: { label: "Réserver en ligne", href: "/boutique" },
  },
  {
    id: "barbecue",
    label: "Barbecue",
    subject: "La saison du barbecue est lancée",
    preheader: "Brochettes, saucisses, marinades maison…",
    title: "Prêt pour le barbecue ?",
    body: "Brochettes, saucisses, viandes marinées maison : tout pour vos grillades est à commander en ligne.\n\nPassez commande la veille, retirez au comptoir.",
    button: { label: "Voir le barbecue", href: "/barbecue" },
  },
  {
    id: "fetes",
    label: "Fêtes",
    subject: "Vos fêtes se préparent chez votre boucher",
    preheader: "Réservez tôt pour être sûr d’être servi.",
    title: "Les fêtes approchent",
    body: "Pour vos repas de fêtes, pensez à réserver tôt : les commandes se remplissent vite.\n\nDécouvrez notre catalogue des fêtes et réservez en quelques minutes.",
    button: { label: "Voir le catalogue des fêtes", href: "/catalogue-des-fetes" },
  },
  {
    id: "nouveau",
    label: "Nouveau produit",
    subject: "Nouveau à la boucherie",
    preheader: "Venez le découvrir en boutique ou en ligne.",
    title: "Une nouveauté vous attend",
    body: "Nous avons ajouté une nouveauté à notre vitrine.\n\nDécouvrez-la en ligne et commandez-la pour votre prochain passage.",
    button: { label: "Découvrir", href: "/boutique" },
  },
];

/** Destinations du bouton : uniquement des pages du site. */
export const destinations: CampaignButton[] = [
  { label: "La boutique", href: "/boutique" },
  { label: "Les promotions", href: "/promotions" },
  { label: "Lots et marinades", href: "/lots-et-marinades" },
  { label: "Plateaux à partager", href: "/plateaux-a-partager" },
  { label: "Barbecue", href: "/barbecue" },
  { label: "Catalogue des fêtes", href: "/catalogue-des-fetes" },
  { label: "Ma liste de courses", href: "/liste-de-courses" },
];
/** Chemin interne sûr (pas de redirection vers un autre site). */
export const safePath = (href: string) => /^\/(?!\/)[^\s\\]*$/.test(href);

/* ——— Gabarit de l'e-mail ——— */
const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type RenderContext = {
  siteUrl: string;
  shop: { name: string; address: string; phone: string };
  firstName: string;
  unsubscribeUrl: string;
  /** Lien suivi vers une page du site (compte les clics de la campagne). */
  link: (path: string) => string;
};

const absolute = (siteUrl: string, src: string) => (/^https?:\/\//.test(src) ? src : `${siteUrl}${src.startsWith("/") ? "" : "/"}${src}`);

export function renderCampaign(c: Pick<Campaign, "subject" | "preheader" | "title" | "body" | "image" | "button">, ctx: RenderContext) {
  const hello = ctx.firstName ? `Bonjour ${ctx.firstName},` : "Bonjour,";
  const paragraphs = c.body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const logo = `${ctx.siteUrl}/images/logo-original.png`;
  const site = ctx.siteUrl.replace(/^https?:\/\//, "");
  const image = c.image
    ? `<tr><td style="padding:0;"><a href="${escape(ctx.link(c.button?.href || "/"))}"><img src="${escape(absolute(ctx.siteUrl, c.image))}" width="560" alt="" style="display:block;width:100%;max-width:560px;height:auto;border:0;"></a></td></tr>`
    : "";
  const cta = c.button
    ? `<tr><td style="padding:8px 28px 4px;"><a href="${escape(ctx.link(c.button.href))}" style="display:inline-block;padding:15px 28px;border-radius:999px;background:#8a1c2c;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;">${escape(c.button.label)}</a></td></tr>`
    : "";
  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(c.subject)}</title></head>
<body style="margin:0;padding:0;background:#f5f4f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#121212;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(c.preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f4f2;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;">
<tr><td style="padding:22px 28px 18px;"><a href="${escape(ctx.link("/"))}" style="text-decoration:none;color:#121212;"><img src="${logo}" width="40" height="40" alt="" style="vertical-align:middle;border-radius:50%;border:0;"> <span style="font-size:16px;font-weight:700;vertical-align:middle;">&nbsp;${escape(ctx.shop.name)}</span></a></td></tr>
${image}
<tr><td style="padding:24px 28px 8px;">
<h1 style="margin:0 0 14px;font-size:28px;line-height:1.15;letter-spacing:-0.02em;font-weight:800;">${escape(c.title)}</h1>
<p style="margin:0 0 12px;font-size:16px;line-height:1.55;color:#3f3c39;">${escape(hello)}</p>
${paragraphs.map((p) => `<p style="margin:0 0 12px;font-size:16px;line-height:1.55;color:#3f3c39;">${escape(p).replace(/\n/g, "<br>")}</p>`).join("\n")}
</td></tr>
${cta}
<tr><td style="padding:24px 28px 26px;font-size:13px;line-height:1.6;color:#6e6a65;">
<strong style="color:#121212;">${escape(ctx.shop.name)}</strong><br>${escape(ctx.shop.address)}${ctx.shop.phone ? `<br>${escape(ctx.shop.phone)}` : ""}
</td></tr>
</table>
<p style="margin:16px 0 0;max-width:520px;font-size:12px;line-height:1.6;color:#8f8a83;">Vous recevez cet e-mail car vous êtes client ou inscrit aux offres de ${escape(ctx.shop.name)} (${escape(site)}).<br><a href="${escape(ctx.unsubscribeUrl)}" style="color:#8f8a83;">Se désinscrire</a> : un clic suffit, vous ne recevrez plus nos offres.</p>
</td></tr></table></body></html>`;
  const text = [
    c.title,
    "",
    hello,
    "",
    ...paragraphs.flatMap((p) => [p, ""]),
    ...(c.button ? [`${c.button.label} : ${ctx.link(c.button.href)}`, ""] : []),
    `${ctx.shop.name}, ${ctx.shop.address}${ctx.shop.phone ? `, ${ctx.shop.phone}` : ""}`,
    "",
    `Se désinscrire : ${ctx.unsubscribeUrl}`,
  ].join("\n");
  return { html, text };
}

/** Points à revoir avant l'envoi (bloquants ou simples conseils). */
export function campaignChecks(c: Pick<Campaign, "subject" | "title" | "body" | "button">) {
  const errors: string[] = [];
  const tips: string[] = [];
  if (!c.subject.trim()) errors.push("Ajoutez un objet.");
  if (!c.title.trim()) errors.push("Ajoutez un titre.");
  if (!c.body.trim()) errors.push("Écrivez le message.");
  if (c.button && (!c.button.label.trim() || !safePath(c.button.href))) errors.push("Vérifiez le bouton.");
  if (c.subject.length > 60) tips.push("Objet un peu long : il sera coupé sur téléphone (60 caractères conseillés).");
  if (/!{2,}|gratuit|urgent|€€|100 ?%/i.test(c.subject) || (c.subject.length > 8 && c.subject === c.subject.toUpperCase()))
    tips.push("Évitez les majuscules, « gratuit », « urgent » et les points d’exclamation répétés : ils envoient en indésirables.");
  if (!c.button) tips.push("Un bouton vers le site aide vos clients à commander.");
  return { errors, tips };
}
