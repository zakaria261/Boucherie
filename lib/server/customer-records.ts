// Fiches clients (particuliers). Une fiche naît automatiquement de la
// première commande passée avec une adresse e-mail, puis se complète à
// chaque commande : nom, téléphones (qui relient la fidélité), dates.
// Les chiffres affichés (nombre de commandes, montants, produits préférés)
// sont recalculés à partir des commandes : jamais de double saisie.
import { randomBytes } from "node:crypto";
import { isFree, type Customer, type InternalNote, type Order } from "../types";
import { all, exec, kvGet, kvSet, one } from "./db";
import { loyaltyKey } from "./loyalty";

export const normalEmail = (value: unknown) => String(value ?? "").trim().toLowerCase();

const parse = (data: string) => {
  const c = JSON.parse(data) as Customer;
  return { ...c, phones: c.phones || [], notes: c.notes || [] } as Customer;
};

export async function getCustomerByEmail(email: string) {
  const row = await one<{ data: string }>("SELECT data FROM customers WHERE email = ?", normalEmail(email));
  return row ? parse(row.data) : undefined;
}
export async function getCustomerById(id: string) {
  const row = await one<{ data: string }>("SELECT data FROM customers WHERE id = ?", id);
  return row ? parse(row.data) : undefined;
}
export async function getCustomers(): Promise<Customer[]> {
  await backfill();
  return (await all<{ data: string }>("SELECT data FROM customers ORDER BY seq DESC")).map((r) => parse(r.data));
}
export async function saveCustomer(customer: Customer) {
  await exec(
    "INSERT INTO customers (id, email, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET email = excluded.email, data = excluded.data",
    customer.id,
    customer.email,
    JSON.stringify(customer),
  );
}
export async function deleteCustomer(id: string) {
  await exec("DELETE FROM customers WHERE id = ?", id);
}

const splitName = (order: Order) => {
  if (order.firstName || order.lastName) return { firstName: order.firstName || "", lastName: order.lastName || "" };
  const [firstName = "", ...rest] = order.name.trim().split(/\s+/);
  return { firstName, lastName: rest.join(" ") };
};

/**
 * Crée ou complète la fiche du client d'une commande. Appelé dans la
 * transaction qui enregistre la commande : la fiche existe dès la commande.
 */
export async function upsertCustomerFromOrder(order: Order) {
  const email = normalEmail(order.email);
  if (!email || order.customerType === "pro") return null;
  const now = new Date().toISOString();
  const existing = await getCustomerByEmail(email);
  const { firstName, lastName } = splitName(order);
  const phone = loyaltyKey(order.phone || "");
  const customer: Customer = existing
    ? {
        ...existing,
        firstName: firstName || existing.firstName,
        lastName: lastName || existing.lastName,
        phone: order.phone || existing.phone,
        phones: phone && !existing.phones.includes(phone) ? [...existing.phones, phone] : existing.phones,
        lastOrderAt: order.createdAt > existing.lastOrderAt ? order.createdAt : existing.lastOrderAt,
        updatedAt: now,
      }
    : {
        id: `CL-${randomBytes(4).toString("hex").toUpperCase()}`,
        email,
        firstName,
        lastName,
        phone: order.phone || "",
        phones: phone ? [phone] : [],
        createdAt: order.createdAt || now,
        updatedAt: now,
        lastOrderAt: order.createdAt || now,
        notes: [],
      };
  await saveCustomer(customer);
  return customer;
}

/** Une seule fois : fiches créées pour les commandes passées avant leur arrivée. */
async function backfill() {
  if (await kvGet("customers-backfill")) return;
  const rows = await all<{ data: string }>("SELECT data FROM orders ORDER BY seq ASC");
  for (const { data } of rows) {
    const order = JSON.parse(data) as Order;
    if (order.email) await upsertCustomerFromOrder(order);
  }
  await kvSet("customers-backfill", new Date().toISOString());
}

export const customerName = (c: Pick<Customer, "firstName" | "lastName" | "email">) =>
  `${c.firstName} ${c.lastName}`.trim() || c.email;

/** Commandes d'un client : celles passées avec son e-mail. */
export const ordersOf = (customer: Pick<Customer, "email">, orders: Order[]) =>
  orders.filter((o) => normalEmail(o.email) === customer.email);

const active = (o: Order) => o.status !== "Annulée";

/** Chiffres de la fiche, calculés à partir des commandes. */
export function customerStats(orders: Order[]) {
  const kept = orders.filter(active);
  const collected = kept.filter((o) => o.status === "Retirée");
  // Montant réellement encaissé au retrait, sinon le total estimé.
  const spent = collected.reduce((s, o) => s + (o.paidAmount ?? o.total ?? 0), 0);
  const counts = new Map<string, number>();
  for (const o of kept)
    for (const item of o.items) {
      const name = isFree(item) ? item.name.trim() : item.name;
      counts.set(name, (counts.get(name) || 0) + 1);
    }
  const favorites = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([name, times]) => ({ name, times }));
  const dates = kept.map((o) => o.createdAt).sort();
  return {
    orders: kept.length,
    cancelled: orders.length - kept.length,
    collected: collected.length,
    upcoming: kept.filter((o) => o.status !== "Retirée").length,
    spent,
    average: collected.length ? Math.round(spent / collected.length) : 0,
    firstOrderAt: dates[0] || "",
    lastOrderAt: dates[dates.length - 1] || "",
    favorites,
  };
}
export type CustomerStats = ReturnType<typeof customerStats>;

export function noteFor(text: string, by: string): InternalNote {
  return { id: randomBytes(6).toString("hex"), at: new Date().toISOString(), by, text };
}
