// Campagnes e-mail : consentements, liens signés (désinscription, clics,
// confirmation), campagnes et envoi par lots reprenable. Règles et gabarit :
// lib/campaigns.ts.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  attributedOrders,
  audience,
  audienceCounts,
  campaignChecks,
  consentSummary,
  emailKey,
  renderCampaign,
  safePath,
  segmentKinds,
  type AudienceInput,
  type Campaign,
  type Consent,
  type ConsentSource,
  type Segment,
} from "@/lib/campaigns";
import { siteUrl } from "@/lib/site";
import { all, exec, getOrders, getSettings, kvGet, one } from "./db";
import { getCustomers } from "./customer-records";
import { emailConfirmOffers, sendBatch, sendMail, sender } from "./mail";
import { HttpError, textField } from "./security";

/** Expéditeur des campagnes : CAMPAIGN_FROM, sinon celui des e-mails de commande (déjà vérifié dans Resend). */
const campaignSender = () => process.env.CAMPAIGN_FROM || sender();
const BATCH = 100;

/* ——— Liens signés ——— */
async function secret() {
  const key = "marketing-secret";
  let value = await kvGet(key);
  if (!value) {
    await exec("INSERT INTO kv VALUES (?, ?) ON CONFLICT (key) DO NOTHING", key, randomBytes(32).toString("hex"));
    value = (await kvGet(key))!;
  }
  return value;
}
const sign = async (purpose: string, email: string) =>
  createHmac("sha256", await secret()).update(`${purpose}:${emailKey(email)}`).digest("base64url").slice(0, 32);
async function verify(purpose: string, email: string, token: string) {
  const expected = Buffer.from(await sign(purpose, email));
  const given = Buffer.from(String(token));
  return expected.length === given.length && timingSafeEqual(expected, given);
}
const encodeEmail = (email: string) => Buffer.from(emailKey(email)).toString("base64url");
export const decodeEmail = (value: string) => {
  try {
    return emailKey(Buffer.from(String(value), "base64url").toString());
  } catch {
    return "";
  }
};
const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200;

export async function unsubscribeUrl(email: string, campaign = "") {
  const params = new URLSearchParams({ e: encodeEmail(email), t: await sign("desinscription", email) });
  if (campaign) params.set("c", campaign);
  return `${siteUrl}/offres/desinscription?${params}`;
}
/** Adresse de désinscription en un clic (en-tête List-Unsubscribe, RFC 8058). */
async function oneClickUrl(email: string, campaign: string) {
  const params = new URLSearchParams({ e: encodeEmail(email), t: await sign("desinscription", email), c: campaign });
  return `${siteUrl}/api/offres/desinscription?${params}`;
}
/** Identifiant de destinataire pour compter les clics, sans exposer l'adresse. */
const recipientId = (email: string) => createHash("sha256").update(emailKey(email)).digest("base64url").slice(0, 16);
const trackedLink = (campaign: string, email: string) => (path: string) =>
  `${siteUrl}/api/offres/clic?${new URLSearchParams({ c: campaign, r: recipientId(email), u: path })}`;

/* ——— Consentements ——— */
export async function getConsents(): Promise<Consent[]> {
  return (await all<{ data: string }>("SELECT data FROM marketing")).map((r) => JSON.parse(r.data));
}
export async function getConsent(email: string): Promise<Consent | undefined> {
  const row = await one<{ data: string }>("SELECT data FROM marketing WHERE email = ?", emailKey(email));
  return row ? JSON.parse(row.data) : undefined;
}
async function saveConsent(consent: Consent) {
  await exec(
    "INSERT INTO marketing (email, data) VALUES (?, ?) ON CONFLICT (email) DO UPDATE SET data = excluded.data",
    consent.email,
    JSON.stringify(consent),
  );
}
export async function setConsent(
  email: string,
  status: Consent["status"],
  source: ConsentSource,
  extra: { firstName?: string; campaign?: string } = {},
) {
  const key = emailKey(email);
  if (!validEmail(key)) throw new HttpError(400, "Vérifiez l’adresse e-mail.");
  const previous = await getConsent(key);
  await saveConsent({
    email: key,
    status,
    at: new Date().toISOString(),
    source,
    ...(extra.firstName || previous?.firstName ? { firstName: extra.firstName || previous?.firstName } : {}),
    ...(extra.campaign ? { campaign: extra.campaign } : {}),
  });
}

/**
 * Choix fait à la commande. Le client a été prévenu et pouvait refuser
 * (exception « client ») : sans refus, il est inscrit. Une désinscription
 * passée n'est jamais annulée par une simple commande.
 */
export async function recordOrderConsent(order: { email: string; firstName?: string; name: string }, refused: boolean) {
  if (!order.email || !validEmail(emailKey(order.email))) return;
  try {
    const previous = await getConsent(order.email);
    const firstName = order.firstName || order.name.split(" ")[0] || "";
    if (refused) await setConsent(order.email, "désinscrit", "commande", { firstName });
    else if (!previous || previous.status === "en attente") await setConsent(order.email, "inscrit", "commande", { firstName });
  } catch (error) {
    console.error("consentement", error);
  }
}
/** Lecture du champ du formulaire de commande : true = le client refuse les offres. */
export const refusedOffers = (body: Record<string, unknown>) => body.offers === false;

/** Inscription depuis le site : l'adresse est confirmée par un lien envoyé par e-mail. */
export async function requestSubscription(value: unknown, firstNameValue: unknown) {
  const email = emailKey(String(value ?? ""));
  if (!validEmail(email)) throw new HttpError(400, "Vérifiez l’adresse e-mail.");
  const firstName = typeof firstNameValue === "string" ? firstNameValue.trim().slice(0, 60) : "";
  const previous = await getConsent(email);
  if (previous?.status === "inscrit") return;
  if (!previous || previous.status === "en attente")
    await saveConsent({ email, status: "en attente", at: new Date().toISOString(), source: "site", ...(firstName ? { firstName } : {}) });
  const params = new URLSearchParams({ e: encodeEmail(email), t: await sign("confirmation", email) });
  await emailConfirmOffers(email, `${siteUrl}/offres/confirmer?${params}`);
}
export async function confirmSubscription(encoded: string, token: string) {
  const email = decodeEmail(encoded);
  if (!email || !(await verify("confirmation", email, token))) return false;
  await setConsent(email, "inscrit", "site");
  return true;
}
export async function unsubscribe(encoded: string, token: string, campaign = "") {
  const email = decodeEmail(encoded);
  if (!email || !(await verify("desinscription", email, token))) return false;
  const previous = await getConsent(email);
  if (previous?.status !== "désinscrit")
    await setConsent(email, "désinscrit", "lien de désinscription", { campaign: campaign.slice(0, 40) });
  return true;
}

/* ——— Clics ——— */
export async function recordClick(campaign: string, recipient: string, path: string) {
  const target = safePath(path) ? path : "/";
  if (campaign && /^[\w-]{4,40}$/.test(campaign) && /^[\w-]{8,32}$/.test(recipient))
    await exec(
      "INSERT INTO campaign_clicks (campaign, recipient, at) VALUES (?, ?, ?) ON CONFLICT (campaign, recipient) DO NOTHING",
      campaign,
      recipient,
      Date.now(),
    ).catch(() => {});
  const url = new URL(target, siteUrl);
  url.searchParams.set("utm_source", "email");
  url.searchParams.set("utm_campaign", campaign.slice(0, 40));
  return url.toString();
}

/* ——— Campagnes ——— */
async function audienceInput(): Promise<AudienceInput> {
  const [customers, orders, consents] = await Promise.all([getCustomers(), getOrders(), getConsents()]);
  return { customers, orders, consents, nowMs: Date.now() };
}

export async function getCampaigns(): Promise<Campaign[]> {
  return (await all<{ data: string }>("SELECT data FROM campaigns ORDER BY seq DESC")).map((r) => JSON.parse(r.data));
}
export async function getCampaign(id: string): Promise<Campaign | undefined> {
  const row = await one<{ data: string }>("SELECT data FROM campaigns WHERE id = ?", id);
  return row ? JSON.parse(row.data) : undefined;
}
async function saveCampaign(c: Campaign) {
  await exec(
    "INSERT INTO campaigns (id, data) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data",
    c.id,
    JSON.stringify(c),
  );
}

/** Contenu d'une campagne reçu de l'app, vérifié. */
function parseContent(body: Record<string, unknown>) {
  const button = body.button as { label?: unknown; href?: unknown } | null;
  const segment = (body.segment || {}) as { kind?: unknown; product?: { id?: unknown; name?: unknown } };
  const kind = segmentKinds.find((k) => k === segment.kind) || "tous";
  const image = typeof body.image === "string" ? body.image.trim().slice(0, 600) : "";
  if (image && !/^(https:\/\/|\/)/.test(image)) throw new HttpError(400, "Photo invalide.");
  const parsedButton =
    button && typeof button === "object"
      ? { label: textField(button.label, "Texte du bouton", 40, 1), href: String(button.href || "") }
      : null;
  if (parsedButton && !safePath(parsedButton.href)) throw new HttpError(400, "Le bouton doit mener à une page du site.");
  const parsedSegment: Segment =
    kind === "produit"
      ? {
          kind,
          product: {
            id: textField(segment.product?.id, "Produit", 120, 1),
            name: textField(segment.product?.name, "Produit", 160, 1),
          },
        }
      : { kind };
  return {
    subject: textField(body.subject ?? "", "Objet", 120, 0),
    preheader: textField(body.preheader ?? "", "Texte d’aperçu", 150, 0),
    title: textField(body.title ?? "", "Titre", 120, 0),
    body: textField(body.body ?? "", "Message", 5000, 0),
    image,
    button: parsedButton,
    segment: parsedSegment,
  };
}

export async function saveDraft(id: string | null, body: Record<string, unknown>, by: string) {
  const content = parseContent(body);
  const now = new Date().toISOString();
  if (id) {
    const existing = await getCampaign(id);
    if (!existing) throw new HttpError(404, "Campagne introuvable.");
    if (existing.status !== "brouillon") throw new HttpError(409, "Cette campagne est déjà envoyée.");
    const next = { ...existing, ...content, updatedAt: now };
    await saveCampaign(next);
    return next;
  }
  const campaign: Campaign = {
    id: `CP-${randomBytes(4).toString("hex").toUpperCase()}`,
    createdAt: now,
    updatedAt: now,
    createdBy: by,
    status: "brouillon",
    ...content,
  };
  await saveCampaign(campaign);
  return campaign;
}

export async function deleteDraft(id: string) {
  const existing = await getCampaign(id);
  if (!existing) return;
  if (existing.status !== "brouillon") throw new HttpError(409, "Une campagne envoyée est conservée.");
  await exec("DELETE FROM campaigns WHERE id = ?", id);
}

async function renderFor(campaign: Pick<Campaign, "id" | "subject" | "preheader" | "title" | "body" | "image" | "button">, email: string, firstName: string) {
  const settings = await getSettings();
  return renderCampaign(campaign, {
    siteUrl,
    shop: { name: settings.name, address: settings.address, phone: settings.phone },
    firstName,
    unsubscribeUrl: await unsubscribeUrl(email, campaign.id),
    link: trackedLink(campaign.id, email),
  });
}

/** E-mail de test à l'équipe, avec le contenu en cours de saisie (même non enregistré). */
export async function sendTest(id: string, body: Record<string, unknown>, to: string) {
  const content = parseContent(body);
  const { errors } = campaignChecks(content);
  if (errors.length) throw new HttpError(400, errors[0]);
  const settings = await getSettings();
  const { html, text } = await renderFor({ id: id || "test", ...content }, to, "");
  let reason = "";
  const result = await sendMail({
    to,
    subject: `[Test] ${content.subject}`,
    html,
    text,
    replyTo: settings.email,
    onError: (r) => (reason = r),
  });
  if (result === "not-configured") throw new HttpError(503, "L’envoi d’e-mails n’est pas configuré (clé RESEND_API_KEY absente dans Vercel).");
  if (result !== "sent") throw new HttpError(502, `L’e-mail de test n’est pas parti. ${reason || "Réessayez dans un instant."}`);
}

export type Progress = { status: Campaign["status"]; total: number; sent: number; failed: number; remaining: number; pauseReason?: string };

async function progressOf(campaign: Campaign): Promise<Progress> {
  const rows = await all<{ status: string; n: number }>(
    "SELECT status, COUNT(*) AS n FROM campaign_sends WHERE campaign = ? GROUP BY status",
    campaign.id,
  );
  const count = (s: string) => Number(rows.find((r) => r.status === s)?.n || 0);
  const sent = count("envoyé");
  const failed = count("échec");
  const skipped = count("ignoré");
  const remaining = count("attente") + count("envoi");
  return { status: campaign.status, total: sent + failed + skipped + remaining, sent, failed, remaining, pauseReason: campaign.pauseReason };
}

/**
 * Lance ou poursuit l'envoi : au premier appel, la liste des destinataires est
 * figée ; chaque appel envoie quelques lots puis rend la main (l'app rappelle
 * tant qu'il en reste). Un destinataire n'est jamais servi deux fois.
 */
export async function sendCampaign(id: string, body: Record<string, unknown> | null, maxBatches = 5): Promise<Progress> {
  let campaign = await getCampaign(id);
  if (!campaign) throw new HttpError(404, "Campagne introuvable.");
  if (campaign.status === "envoyée") return progressOf(campaign);

  if (campaign.status === "brouillon") {
    if (body) campaign = { ...campaign, ...parseContent(body) };
    const { errors } = campaignChecks(campaign);
    if (errors.length) throw new HttpError(400, errors[0]);
    const recipients = audience(campaign.segment, await audienceInput());
    if (!recipients.length) throw new HttpError(400, "Aucun destinataire pour ce ciblage.");
    const now = Date.now();
    for (let i = 0; i < recipients.length; i += 200) {
      const chunk = recipients.slice(i, i + 200);
      await exec(
        `INSERT INTO campaign_sends (campaign, email, first_name, status, at) VALUES ${chunk.map(() => "(?, ?, ?, 'attente', ?)").join(", ")} ON CONFLICT DO NOTHING`,
        ...chunk.flatMap((r) => [campaign!.id, r.email, r.firstName.slice(0, 60), now]),
      );
    }
    campaign = { ...campaign, status: "envoi", sentAt: new Date().toISOString(), recipients: recipients.length, updatedAt: new Date().toISOString() };
    await saveCampaign(campaign);
  } else if (campaign.status === "pause") {
    campaign = { ...campaign, status: "envoi", pauseReason: undefined };
    await saveCampaign(campaign);
  }

  // Lots bloqués par une coupure (plus de 10 minutes) : remis dans la file.
  await exec(
    "UPDATE campaign_sends SET status = 'attente' WHERE campaign = ? AND status = 'envoi' AND at < ?",
    id,
    Date.now() - 10 * 60 * 1000,
  );
  const settings = await getSettings();
  for (let n = 0; n < maxBatches; n++) {
    const claimed = await all<{ email: string; first_name: string }>(
      `UPDATE campaign_sends SET status = 'envoi', at = ?
        WHERE campaign = ? AND status = 'attente' AND email IN (
          SELECT email FROM campaign_sends WHERE campaign = ? AND status = 'attente' ORDER BY email LIMIT ${BATCH})
        RETURNING email, first_name`,
      Date.now(),
      id,
      id,
    );
    if (!claimed.length) break;
    // Désinscrit entre-temps : ignoré.
    const consents = new Map((await getConsents()).map((c) => [c.email, c]));
    const ready = claimed.filter((r) => consents.get(r.email)?.status !== "désinscrit");
    const skipped = claimed.filter((r) => consents.get(r.email)?.status === "désinscrit");
    const messages = await Promise.all(
      ready.map(async (r) => {
        const { html, text } = await renderFor(campaign!, r.email, r.first_name);
        return {
          to: r.email,
          subject: campaign!.subject,
          html,
          text,
          replyTo: settings.email,
          headers: {
            "List-Unsubscribe": `<${await oneClickUrl(r.email, id)}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        };
      }),
    );
    const emails = ready.map((r) => r.email).sort();
    const key = `${id}-${createHash("sha256").update(emails.join(",")).digest("hex").slice(0, 24)}`;
    let refused = "";
    const result = await sendBatch(messages, { from: campaignSender(), idempotencyKey: key, onError: (r) => (refused = r) });
    const mark = async (list: { email: string }[], status: string) => {
      if (!list.length) return;
      await exec(
        `UPDATE campaign_sends SET status = ?, at = ? WHERE campaign = ? AND email IN (${list.map(() => "?").join(", ")})`,
        status,
        Date.now(),
        id,
        ...list.map((r) => r.email),
      );
    };
    await mark(skipped, "ignoré");
    if (result === "sent") await mark(ready, "envoyé");
    else {
      // Rien n'est parti : ces destinataires restent dans la file.
      await mark(ready, "attente");
      const reason =
        result === "limited"
          ? "Limite d’envoi du fournisseur d’e-mails atteinte. Reprenez l’envoi plus tard : personne ne recevra l’e-mail deux fois."
          : result === "not-configured"
            ? "L’envoi d’e-mails n’est pas configuré (clé Resend manquante)."
            : `${refused || "Le fournisseur d’e-mails n’a pas répondu."} Reprenez l’envoi une fois le problème réglé : personne ne recevra l’e-mail deux fois.`;
      campaign = { ...campaign, status: "pause", pauseReason: reason, updatedAt: new Date().toISOString() };
      await saveCampaign(campaign);
      return progressOf(campaign);
    }
  }
  const progress = await progressOf(campaign);
  if (!progress.remaining) {
    campaign = { ...campaign, status: "envoyée", updatedAt: new Date().toISOString() };
    await saveCampaign(campaign);
    return { ...progress, status: "envoyée" };
  }
  return progress;
}

/* ——— Vues de l'app ——— */
export async function campaignsOverview() {
  const [input, campaigns, clicks, sends] = await Promise.all([
    audienceInput(),
    getCampaigns(),
    all<{ campaign: string; n: number }>("SELECT campaign, COUNT(*) AS n FROM campaign_clicks GROUP BY campaign"),
    all<{ campaign: string; n: number }>("SELECT campaign, COUNT(*) AS n FROM campaign_sends WHERE status = 'envoyé' GROUP BY campaign"),
  ]);
  return {
    summary: consentSummary(input),
    counts: audienceCounts(input),
    campaigns: campaigns.map((c) => ({
      ...c,
      delivered: Number(sends.find((s) => s.campaign === c.id)?.n || 0),
      clicks: Number(clicks.find((s) => s.campaign === c.id)?.n || 0),
    })),
  };
}

export async function campaignReport(id: string) {
  const campaign = await getCampaign(id);
  if (!campaign) return null;
  const [input, progress, clicks, recipients] = await Promise.all([
    audienceInput(),
    progressOf(campaign),
    one<{ n: number }>("SELECT COUNT(*) AS n FROM campaign_clicks WHERE campaign = ?", id),
    all<{ email: string }>("SELECT email FROM campaign_sends WHERE campaign = ? AND status = 'envoyé'", id),
  ]);
  const unsubscribed = input.consents.filter((c) => c.status === "désinscrit" && c.campaign === id).length;
  const sales = campaign.sentAt
    ? attributedOrders(input.orders, new Set(recipients.map((r) => r.email)), campaign.sentAt)
    : { orders: 0, revenue: 0 };
  return {
    campaign,
    progress,
    clicks: Number(clicks?.n || 0),
    unsubscribed,
    sales,
    counts: audienceCounts(input),
  };
}

/** Nombre de destinataires d'un ciblage « a acheté ce produit ». */
export async function productAudience(product: { id: string; name: string }) {
  return audience({ kind: "produit", product }, await audienceInput()).length;
}
