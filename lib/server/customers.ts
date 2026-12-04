// Espace client sans mot de passe. Le client saisit son e-mail, reçoit un
// code à 6 chiffres (valable 10 minutes, 5 essais), puis reste connecté
// 60 jours sur cet appareil. Ses commandes sont retrouvées par leur e-mail,
// quel que soit l'appareil ou le navigateur utilisé pour commander.
import { cookies } from "next/headers";
import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { validEmail, validPhone } from "../requests";
import { exec, getLoyaltyAccount, getOrders, getSettings, one } from "./db";
import { emailLoginCode } from "./mail";
import { publicOrder } from "./orders";
import { hash, HttpError, rateLimit, textField } from "./security";
import { getCustomerByEmail, normalEmail, ordersOf, saveCustomer } from "./customer-records";
import { linkEmail } from "./customer-links";
import { balance, loyaltyKey } from "./loyalty";
import { getConsent, setConsent } from "./marketing";

export const customerCookie = "faubourg_client";
const CODE_MINUTES = 10;
const SESSION_DAYS = 60;

function checkedEmail(value: unknown) {
  const email = normalEmail(value);
  if (!email || email.length > 150 || !validEmail(email))
    throw new HttpError(400, "Vérifiez votre adresse e-mail.");
  return email;
}

/** Envoie un code de connexion. Même réponse que l'e-mail ait commandé ou non. */
export async function requestCode(value: unknown) {
  const email = checkedEmail(value);
  await rateLimit(`client-code:${email}`, 5, 60 * 60 * 1000);
  await rateLimit("client-code-global", 300, 60 * 60 * 1000);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await exec("DELETE FROM customer_codes WHERE expires < ?", Date.now());
  await exec(
    "INSERT INTO customer_codes (email, hash, expires, tries) VALUES (?, ?, ?, 0) ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, expires = excluded.expires, tries = 0",
    email,
    hash(`${email}:${code}`),
    Date.now() + CODE_MINUTES * 60 * 1000,
  );
  const delivery = await emailLoginCode(email, code);
  if (delivery === "not-configured")
    throw new HttpError(503, "L’envoi des e-mails n’est pas encore activé. Réessayez plus tard.");
  if (delivery === "failed") throw new HttpError(502, "L’e-mail n’a pas pu partir. Réessayez dans un instant.");
  return email;
}

/** Vérifie le code et ouvre la session du client. */
export async function signIn(value: unknown, codeValue: unknown) {
  const email = checkedEmail(value);
  const code = String(codeValue ?? "").replace(/\D/g, "");
  if (code.length !== 6) throw new HttpError(400, "Saisissez les 6 chiffres reçus par e-mail.");
  const row = await one<{ hash: string; expires: number; tries: number }>(
    "SELECT hash, expires, tries FROM customer_codes WHERE email = ?",
    email,
  );
  if (!row || Number(row.expires) < Date.now())
    throw new HttpError(400, "Ce code a expiré. Demandez-en un nouveau.");
  if (Number(row.tries) >= 5) {
    await exec("DELETE FROM customer_codes WHERE email = ?", email);
    throw new HttpError(429, "Trop d’essais. Demandez un nouveau code.");
  }
  const expected = Buffer.from(row.hash, "hex");
  const actual = Buffer.from(hash(`${email}:${code}`), "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    await exec("UPDATE customer_codes SET tries = tries + 1 WHERE email = ?", email);
    throw new HttpError(400, "Code incorrect. Vérifiez l’e-mail reçu.");
  }
  await exec("DELETE FROM customer_codes WHERE email = ?", email);
  await openSession(email);
  return email;
}

/** Connexion en un clic depuis le lien d'un e-mail de commande. */
export async function signInWithLink(token: string) {
  const email = await linkEmail(token);
  if (!email) return null;
  await openSession(email);
  return email;
}

async function openSession(email: string) {
  const token = randomBytes(32).toString("hex");
  await exec("DELETE FROM customer_sessions WHERE expires < ?", Date.now());
  await exec(
    "INSERT INTO customer_sessions (hash, email, expires) VALUES (?, ?, ?)",
    hash(token),
    email,
    Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000,
  );
  (await cookies()).set(customerCookie, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && !(process.env.APP_ORIGIN || "").startsWith("http://"),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
  const customer = await getCustomerByEmail(email);
  if (customer) await saveCustomer({ ...customer, lastLoginAt: new Date().toISOString() });
}

/** E-mail du client connecté, ou null. */
export async function currentCustomer() {
  const token = (await cookies()).get(customerCookie)?.value;
  if (!token) return null;
  const row = await one<{ email: string }>(
    "SELECT email FROM customer_sessions WHERE hash = ? AND expires > ?",
    hash(token),
    Date.now(),
  );
  return row?.email ?? null;
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(customerCookie)?.value;
  if (token) await exec("DELETE FROM customer_sessions WHERE hash = ?", hash(token));
  jar.delete(customerCookie);
}

/** Toutes les commandes passées avec cet e-mail, les plus récentes d'abord. */
export async function customerOrders(email: string) {
  const orders = ordersOf({ email }, await getOrders());
  return orders
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100)
    .map((o) => ({ ...publicOrder(o), token: o.token }));
}

/**
 * Fidélité du client : réunit les comptes de tous les téléphones utilisés
 * avec son adresse (la fidélité est tenue par numéro de téléphone).
 */
export async function customerLoyalty(phones: string[]) {
  const { loyalty } = await getSettings();
  if (!loyalty.enabled) return { enabled: false as const };
  const accounts = (await Promise.all([...new Set(phones.map(loyaltyKey))].filter((p) => p.length >= 9).map(getLoyaltyAccount))).filter(
    (a) => !!a,
  );
  const points = accounts.reduce((sum, a) => sum + balance(a, loyalty), 0);
  return {
    enabled: true as const,
    balance: points,
    threshold: loyalty.threshold,
    reward: loyalty.reward,
    pointsPerEuro: loyalty.pointsPerEuro,
    validityMonths: loyalty.validityMonths,
    exclusions: loyalty.exclusions,
    history: accounts
      .flatMap((a) => a.transactions)
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 30)
      .map(({ at, type, points, reason }) => ({ at, type, points, reason })),
  };
}

/** Tout ce que voit le client connecté : profil, commandes, fidélité. */
export async function accountView(email: string) {
  const customer = await getCustomerByEmail(email);
  const orders = await customerOrders(email);
  // Téléphones de la fiche et de chaque commande : toute la fidélité du client.
  const raw = ordersOf({ email }, await getOrders());
  const phones = [...(customer?.phones || []), ...raw.map((o) => o.phone)].filter(Boolean);
  return {
    email,
    profile: customer
      ? { firstName: customer.firstName, lastName: customer.lastName, phone: customer.phone, since: customer.createdAt }
      : null,
    orders,
    loyalty: await customerLoyalty(phones),
    /** Inscrit aux offres par e-mail. */
    offers: (await getConsent(email))?.status === "inscrit",
  };
}

/** Interrupteur « Recevoir les offres par e-mail » de l'espace client. */
export async function setOffers(email: string, accept: boolean) {
  const customer = await getCustomerByEmail(email);
  await setConsent(email, accept ? "inscrit" : "désinscrit", "espace client", { firstName: customer?.firstName });
}

/** « Mes informations » : nom et téléphone proposés aux prochaines commandes. */
export async function updateProfile(email: string, body: Record<string, unknown>) {
  const customer = await getCustomerByEmail(email);
  if (!customer) throw new HttpError(404, "Passez une première commande pour créer votre fiche.");
  const firstName = textField(body.firstName, "Prénom", 60, 1);
  const lastName = textField(body.lastName, "Nom", 60, 1);
  const phone = textField(body.phone, "Téléphone", 25, 8);
  if (!validPhone(phone)) throw new HttpError(400, "Vérifiez le numéro de téléphone.");
  const key = loyaltyKey(phone);
  await saveCustomer({
    ...customer,
    firstName,
    lastName,
    phone,
    phones: customer.phones.includes(key) ? customer.phones : [...customer.phones, key],
    updatedAt: new Date().toISOString(),
  });
}
