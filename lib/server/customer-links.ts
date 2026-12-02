// Liens d'accès à l'espace client, glissés dans les e-mails de commande :
// un clic ouvre « Mon compte » sans code à saisir. Recevoir l'e-mail prouve
// que l'adresse appartient au client. Valables 30 jours ; seul le haché
// du jeton est conservé.
import { randomBytes } from "node:crypto";
import { siteUrl } from "../site";
import { exec, one } from "./db";
import { hash } from "./security";

const LINK_DAYS = 30;

export async function accountLink(email: string) {
  const token = randomBytes(24).toString("hex");
  await exec("DELETE FROM customer_links WHERE expires < ?", Date.now());
  await exec(
    "INSERT INTO customer_links (hash, email, expires) VALUES (?, ?, ?)",
    hash(token),
    email.trim().toLowerCase(),
    Date.now() + LINK_DAYS * 24 * 60 * 60 * 1000,
  );
  return `${siteUrl}/api/compte/acces?jeton=${token}`;
}

/** E-mail associé à un lien encore valable, ou null. */
export async function linkEmail(token: string) {
  if (!/^[a-f0-9]{48}$/.test(token)) return null;
  const row = await one<{ email: string }>(
    "SELECT email FROM customer_links WHERE hash = ? AND expires > ?",
    hash(token),
    Date.now(),
  );
  return row?.email ?? null;
}
