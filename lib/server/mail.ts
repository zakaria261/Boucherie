// E-mails aux clients, envoyés avec Resend (https://resend.com).
// Clé : RESEND_API_KEY (ou RESEND). Expéditeur : EMAIL_FROM, sinon
// « Boucherie du Faubourg <commandes@boucheriedufaubourg-amiens.com> »
// (domaine vérifié dans Resend). Un envoi raté n'empêche jamais une commande
// d'être enregistrée ni un statut de changer : le résultat est seulement noté.
import { amountLabel, itemLabel } from "../requests";
import { formatTime, longDate } from "../shop";
import { reviewUrl, siteUrl } from "../site";
import { isFree, type Order, type OrderStatus } from "../types";
import { getSettings, kvGet, kvSet } from "./db";
import { accountLink } from "./customer-links";

export type EmailDelivery = "sent" | "not-configured" | "not-requested" | "failed";
/** Étape d'une commande qui donne lieu à un e-mail. */
export type OrderEmailEvent = "reçue" | OrderStatus;

const apiKey = () => process.env.RESEND_API_KEY || process.env.RESEND || "";
export const sender = () =>
  process.env.EMAIL_FROM || "Boucherie du Faubourg <commandes@boucheriedufaubourg-amiens.com>";

/**
 * Refus de Resend : le motif est écrit dans les journaux Vercel et traduit
 * pour l'app (domaine non vérifié, compte en mode test, clé invalide…).
 */
async function refusal(response: Response, context: string) {
  const raw = await response.text().catch(() => "");
  let message = raw.slice(0, 300);
  try {
    message = String((JSON.parse(raw) as { message?: unknown }).message ?? message);
  } catch {}
  console.error(`[e-mail] Resend ${response.status} (${context}) : ${message}`);
  return explainRefusal(response.status, message);
}
export function explainRefusal(status: number, message: string) {
  if (/domain.*not verified|verify a domain/i.test(message))
    return `Le domaine de l’adresse d’expédition n’est pas vérifié dans Resend (${message}).`;
  if (/only send testing emails/i.test(message))
    return "Resend est encore en mode test : il n’envoie qu’à l’adresse du compte Resend. Vérifiez votre domaine dans Resend.";
  if (status === 401 || (status === 403 && /api key/i.test(message))) return "Clé Resend refusée : vérifiez RESEND_API_KEY dans Vercel.";
  if (status === 429) return "Limite d’envoi Resend atteinte pour le moment.";
  return `Resend a refusé l’envoi (${status}${message ? ` : ${message}` : ""}).`;
}


const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Envoi brut. idempotencyKey : un même e-mail n'est jamais envoyé deux fois. */
export async function sendMail(message: {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  idempotencyKey?: string;
  /** Motif d'un refus, pour l'afficher (e-mail de test). */
  onError?: (reason: string) => void;
}): Promise<EmailDelivery> {
  if (!message.to) return "not-requested";
  // Tests automatisés uniquement (MAIL_OUTBOX=1) : l'e-mail est gardé en base
  // au lieu d'être envoyé. Jamais activé en ligne.
  if (process.env.MAIL_OUTBOX === "1") {
    const outbox = JSON.parse((await kvGet("mail-outbox")) || "[]") as unknown[];
    outbox.unshift({ to: message.to, subject: message.subject, text: message.text, at: new Date().toISOString() });
    await kvSet("mail-outbox", JSON.stringify(outbox.slice(0, 100)));
    return "sent";
  }
  const key = apiKey();
  if (!key) return "not-configured";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        ...(message.idempotencyKey ? { "Idempotency-Key": message.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: sender(),
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (response.ok) return "sent";
    message.onError?.(await refusal(response, message.subject));
    return "failed";
  } catch (error) {
    console.error(`[e-mail] Resend injoignable (${message.subject}) : ${(error as Error).message}`);
    message.onError?.("Resend ne répond pas pour le moment.");
    return "failed";
  }
}

export type BatchMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  headers?: Record<string, string>;
};
/**
 * Envoi groupé (100 e-mails au plus par appel), pour les campagnes.
 * « limited » : limite du fournisseur atteinte (par seconde, jour ou mois),
 * l'envoi reprendra plus tard ; rien n'est parti.
 */
export async function sendBatch(
  messages: BatchMessage[],
  options: { from: string; idempotencyKey: string; onError?: (reason: string) => void },
): Promise<"sent" | "limited" | "not-configured" | "failed"> {
  if (!messages.length) return "sent";
  if (process.env.MAIL_OUTBOX === "1") {
    const outbox = JSON.parse((await kvGet("mail-outbox")) || "[]") as unknown[];
    for (const m of messages)
      outbox.unshift({ to: m.to, subject: m.subject, text: m.text, headers: m.headers, at: new Date().toISOString() });
    await kvSet("mail-outbox", JSON.stringify(outbox.slice(0, 200)));
    return "sent";
  }
  const key = apiKey();
  if (!key) return "not-configured";
  try {
    const response = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "Idempotency-Key": options.idempotencyKey,
      },
      body: JSON.stringify(
        messages.map((m) => ({
          from: options.from,
          to: [m.to],
          subject: m.subject,
          html: m.html,
          text: m.text,
          ...(m.replyTo ? { reply_to: m.replyTo } : {}),
          ...(m.headers ? { headers: m.headers } : {}),
        })),
      ),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok) return "sent";
    const reason = await refusal(response, "campagne");
    if (response.status === 429) return "limited";
    options.onError?.(reason);
    return "failed";
  } catch (error) {
    console.error(`[e-mail] Resend injoignable (campagne) : ${(error as Error).message}`);
    options.onError?.("Resend ne répond pas pour le moment.");
    return "failed";
  }
}

/* ——— Gabarit commun : sobre, lisible sur téléphone, sans image obligatoire ——— */

function layout(opts: { preheader: string; title: string; intro: string; body: string; footer: string; reason?: string }) {
  const logo = `${siteUrl}/images/logo-original.png`;
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(opts.title)}</title></head>
<body style="margin:0;padding:0;background:#f5f4f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#121212;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(opts.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f4f2;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;">
<tr><td style="padding:24px 28px 8px;" align="left">
<a href="${siteUrl}" style="text-decoration:none;color:#121212;"><img src="${logo}" width="44" height="44" alt="" style="vertical-align:middle;border-radius:50%;border:0;"> <span style="font-size:16px;font-weight:700;vertical-align:middle;">&nbsp;Boucherie du Faubourg</span></a>
</td></tr>
<tr><td style="padding:12px 28px 0;">
<h1 style="margin:0 0 10px;font-size:26px;line-height:1.15;letter-spacing:-0.02em;font-weight:700;">${escape(opts.title)}</h1>
<p style="margin:0;font-size:16px;line-height:1.5;color:#3f3c39;">${opts.intro}</p>
</td></tr>
${opts.body}
<tr><td style="padding:24px 28px 28px;border-top:1px solid #eeece9;font-size:13px;line-height:1.6;color:#6e6a65;">${opts.footer}</td></tr>
</table>
<p style="margin:16px 0 0;font-size:12px;color:#8f8a83;">${escape(opts.reason || `Vous recevez cet e-mail car vous avez passé commande sur ${siteUrl.replace(/^https?:\/\//, "")}.`)}</p>
</td></tr></table></body></html>`;
}

const button = (href: string, label: string) =>
  `<a href="${href}" style="display:inline-block;padding:14px 26px;border-radius:999px;background:#121212;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;">${escape(label)}</a>`;

/** Progression : Reçue → Confirmée → En préparation → Prête. */
function progress(status: OrderStatus) {
  const steps = ["Reçue", "Confirmée", "En préparation", "Prête"];
  const reached: Record<string, number> = {
    "Demande reçue": 0,
    "En attente de validation": 0,
    Acceptée: 1,
    "En préparation": 2,
    Prête: 3,
    Retirée: 3,
  };
  const at = reached[status];
  if (at === undefined) return "";
  const cells = steps
    .map(
      (label, i) =>
        `<td width="25%" style="padding:0 3px;"><div style="height:5px;border-radius:5px;background:${i <= at ? "#b81d24" : "#e6e3df"};"></div><div style="padding-top:7px;font-size:12px;color:${i <= at ? "#121212" : "#8f8a83"};font-weight:${i === at ? "700" : "500"};">${label}</div></td>`,
    )
    .join("");
  return `<tr><td style="padding:22px 25px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table></td></tr>`;
}

const pickupLabel = (order: Order) =>
  `${longDate(order.date).replace(/^./, (c) => c.toUpperCase())}${order.time ? ` à ${formatTime(order.time)}` : ""}`;

function summary(order: Order) {
  const lines = order.items
    .map(
      (item) =>
        `<tr><td style="padding:9px 0;border-bottom:1px solid #eeece9;font-size:15px;">${escape(itemLabel(item))}${
          isFree(item) && item.note ? `<br><span style="font-size:13px;color:#6e6a65;">${escape(item.note)}</span>` : ""
        }</td><td align="right" style="padding:9px 0 9px 12px;border-bottom:1px solid #eeece9;font-size:15px;white-space:nowrap;">${escape(amountLabel(item.total))}</td></tr>`,
    )
    .join("");
  return `<tr><td style="padding:20px 28px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f4f2;border-radius:14px;"><tr><td style="padding:16px 18px;">
<div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#6e6a65;">Retrait en boutique</div>
<div style="font-size:17px;font-weight:700;padding-top:4px;">${escape(pickupLabel(order))}</div>
<div style="font-size:14px;color:#3f3c39;padding-top:2px;">Commande ${escape(order.id)}</div>
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;">${lines}
<tr><td style="padding:12px 0 0;font-size:15px;font-weight:700;">${order.total === null ? "Total" : "Total estimé"}</td><td align="right" style="padding:12px 0 0;font-size:15px;font-weight:700;">${escape(amountLabel(order.total))}</td></tr>
</table>
<p style="margin:10px 0 0;font-size:13px;color:#6e6a65;line-height:1.5;">Le montant final dépend du poids réellement préparé. Paiement en boutique, au retrait.</p>
</td></tr>`;
}

const messages: Record<OrderEmailEvent, { subject: string; title: string; intro: (o: Order) => string } | null> = {
  reçue: {
    subject: "Nous avons bien reçu votre commande",
    title: "Commande bien reçue",
    intro: (o) =>
      `Merci ${escape(o.firstName || o.name.split(" ")[0])} ! Votre boucher va vérifier votre demande et vous confirmer la commande par e-mail.`,
  },
  "Demande reçue": null,
  "En attente de validation": null,
  Acceptée: {
    subject: "Votre commande est confirmée",
    title: "Commande confirmée",
    intro: () => "Bonne nouvelle : votre boucher a validé votre commande. Nous la préparons pour votre passage.",
  },
  "En préparation": {
    subject: "Votre commande est en préparation",
    title: "En cours de préparation",
    intro: () => "Votre boucher est en train de préparer votre commande. Nous vous écrivons dès qu’elle est prête.",
  },
  Prête: {
    subject: "Votre commande est prête",
    title: "Votre commande est prête",
    intro: () => "Elle vous attend au comptoir. Pensez à indiquer votre numéro de commande en arrivant.",
  },
  Retirée: {
    subject: "Merci pour votre visite",
    title: "Merci et à bientôt",
    intro: (o) => `Merci ${escape(o.firstName || o.name.split(" ")[0])} pour votre confiance. Toute l’équipe vous souhaite un bon appétit !`,
  },
  Annulée: {
    subject: "Votre commande a été annulée",
    title: "Commande annulée",
    intro: () =>
      "Votre commande a été annulée. Une question, ou envie de la repasser ? Répondez simplement à cet e-mail ou appelez-nous.",
  },
};

/** Lien de suivi d'une commande (sans compte). */
export const trackingLink = (order: Order) => `${siteUrl}/commande/suivi/${order.token}`;

/** E-mail au client pour une étape de sa commande. */
export async function emailOrder(
  order: Order,
  event: OrderEmailEvent,
  /** Renvoi demandé par la boucherie : nouvel envoi, même s'il est récent. */
  options: { resend?: boolean } = {},
): Promise<EmailDelivery> {
  const message = messages[event];
  if (!message || !order.email) return "not-requested";
  const settings = await getSettings();
  const subject = `${message.subject} · ${order.id}`;
  // Espace client en un clic : historique, suivi, fidélité, sans code à saisir.
  const account = await accountLink(order.email).catch(() => `${siteUrl}/mes-commandes`);
  const footer = `<strong style="color:#121212;">${escape(settings.name)}</strong><br>${escape(settings.address)}${
    settings.phone ? `<br><a href="tel:${settings.phone.replace(/[^+\d]/g, "")}" style="color:#121212;">${escape(settings.phone)}</a>` : ""
  }`;
  const html = layout({
    preheader: `${message.title} — ${pickupLabel(order)}`,
    title: message.title,
    intro: message.intro(order),
    body: `${event === "Annulée" ? "" : progress(event === "reçue" ? order.status : event)}${summary(order)}
${
      event === "Retirée"
        ? `<tr><td style="padding:24px 28px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff8e6;border-radius:14px;"><tr><td style="padding:18px 20px;"><div style="font-size:22px;color:#e8a33d;letter-spacing:2px;">★★★★★</div><div style="font-size:16px;font-weight:700;padding-top:6px;color:#121212;">Satisfait de votre commande ?</div><div style="font-size:14px;line-height:1.5;color:#3f3c39;padding:4px 0 12px;">Un avis sur Google prend 30 secondes et aide énormément votre boucherie de quartier.</div>${button(reviewUrl(settings), "Laisser un avis Google")}</td></tr></table></td></tr>`
        : ""
    }<tr><td style="padding:24px 28px 8px;" align="left">${button(trackingLink(order), "Suivre ma commande")}</td></tr>
<tr><td style="padding:12px 28px 26px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #eeece9;border-radius:14px;"><tr><td style="padding:14px 16px;font-size:14px;line-height:1.5;color:#3f3c39;"><strong style="color:#121212;">Votre espace client</strong><br>Toutes vos commandes, leur suivi et vos points de fidélité, en un clic.<br><a href="${account}" style="color:#b81d24;font-weight:600;">Accéder à mon espace</a></td></tr></table></td></tr>`,
    footer,
  });
  const text = [
    message.title,
    "",
    message.intro(order).replace(/<[^>]+>/g, "").replace(/&#39;/g, "’").replace(/&amp;/g, "&"),
    "",
    `Retrait : ${pickupLabel(order)} — commande ${order.id}`,
    ...order.items.map((i) => `• ${itemLabel(i)} : ${amountLabel(i.total)}`),
    `Total : ${amountLabel(order.total)}`,
    "",
    ...(event === "Retirée" ? [`Votre avis sur Google : ${reviewUrl(settings)}`] : []),
    `Suivre ma commande : ${trackingLink(order)}`,
    `Mon espace client (commandes, fidélité) : ${account}`,
    "",
    `${settings.name} — ${settings.address}${settings.phone ? ` — ${settings.phone}` : ""}`,
  ].join("\n");
  return sendMail({
    to: order.email,
    subject,
    html,
    text,
    replyTo: settings.email,
    idempotencyKey: options.resend ? `${order.id}-${event}-${Date.now()}` : `${order.id}-${event}`,
  });
}

/** Code de connexion à l'espace client (valable quelques minutes). */
export async function emailLoginCode(to: string, code: string): Promise<EmailDelivery> {
  const settings = await getSettings();
  const html = layout({
    preheader: `Votre code : ${code}`,
    title: "Votre code de connexion",
    intro: "Saisissez ce code sur le site pour retrouver toutes vos commandes. Il est valable 10 minutes.",
    body: `<tr><td style="padding:22px 28px 26px;"><div style="display:inline-block;padding:14px 22px;border-radius:14px;background:#f5f4f2;font-size:32px;font-weight:700;letter-spacing:0.18em;">${escape(code)}</div>
<p style="margin:14px 0 0;font-size:13px;color:#6e6a65;">Vous n’avez rien demandé ? Ignorez simplement cet e-mail.</p></td></tr>`,
    footer: `<strong style="color:#121212;">${escape(settings.name)}</strong><br>${escape(settings.address)}`,
  });
  return sendMail({
    to,
    subject: `${code} est votre code de connexion`,
    html,
    text: `Votre code de connexion : ${code}\nValable 10 minutes. Vous n’avez rien demandé ? Ignorez cet e-mail.\n\n${settings.name}`,
    replyTo: settings.email,
  });
}

/** Inscription aux offres depuis le site : confirmation par lien (l'adresse est bien la sienne). */
export async function emailConfirmOffers(to: string, url: string): Promise<EmailDelivery> {
  const settings = await getSettings();
  const html = layout({
    preheader: "Un clic pour confirmer votre inscription.",
    title: "Confirmez votre inscription",
    intro: `Vous avez demandé à recevoir les offres et nouveautés de ${escape(settings.name)}. Confirmez d’un clic : sans confirmation, vous ne recevrez rien.`,
    body: `<tr><td style="padding:22px 28px 26px;">${button(url, "Confirmer mon inscription")}
<p style="margin:14px 0 0;font-size:13px;color:#6e6a65;">Vous n’avez rien demandé ? Ignorez simplement cet e-mail.</p></td></tr>`,
    footer: `<strong style="color:#121212;">${escape(settings.name)}</strong><br>${escape(settings.address)}`,
    reason: "Vous recevez cet e-mail car votre adresse a été saisie sur notre site.",
  });
  return sendMail({
    to,
    subject: "Confirmez votre inscription à nos offres",
    html,
    text: `Confirmez votre inscription aux offres de ${settings.name} : ${url}\n\nVous n’avez rien demandé ? Ignorez cet e-mail.`,
    replyTo: settings.email,
  });
}
