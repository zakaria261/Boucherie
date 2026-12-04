// Fiches clients côté boucherie : liste avec chiffres clés, fiche complète
// (coordonnées, commandes, produits préférés, fidélité, notes), modification.
import type { Customer, LoyaltyAccount } from "../types";
import { validPhone } from "../requests";
import { audit, getLoyaltyAccounts, getOrders, getSettings, transaction } from "./db";
import {
  customerName,
  customerStats,
  deleteCustomer,
  getCustomerById,
  getCustomers,
  noteFor,
  ordersOf,
  saveCustomer,
} from "./customer-records";
import { balance, loyaltyKey } from "./loyalty";
import { HttpError, textField } from "./security";
import { getConsent } from "./marketing";

/** Comptes fidélité d'un client (un par téléphone utilisé). */
function accountsOf(customer: Customer, accounts: LoyaltyAccount[], orderPhones: string[]) {
  const phones = new Set([...customer.phones, ...orderPhones.map(loyaltyKey)].filter((p) => p.length >= 9));
  return accounts.filter((a) => phones.has(a.phone));
}

export async function listCustomers() {
  const [customers, orders, accounts, { loyalty }] = await Promise.all([
    getCustomers(),
    getOrders(),
    getLoyaltyAccounts(),
    getSettings(),
  ]);
  return customers.map((c) => {
    const mine = ordersOf(c, orders);
    const stats = customerStats(mine);
    const linked = accountsOf(c, accounts, mine.map((o) => o.phone));
    return {
      id: c.id,
      name: customerName(c),
      email: c.email,
      phone: c.phone,
      createdAt: c.createdAt,
      orders: stats.orders,
      upcoming: stats.upcoming,
      spent: stats.spent,
      lastOrderAt: stats.lastOrderAt || c.lastOrderAt,
      points: loyalty.enabled ? linked.reduce((s, a) => s + balance(a, loyalty), 0) : null,
    };
  });
}
export type CustomerRow = Awaited<ReturnType<typeof listCustomers>>[number];

export async function customerFile(id: string) {
  const customer = await getCustomerById(id);
  if (!customer) return null;
  const [orders, accounts, { loyalty }] = await Promise.all([getOrders(), getLoyaltyAccounts(), getSettings()]);
  const mine = ordersOf(customer, orders).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const linked = accountsOf(customer, accounts, mine.map((o) => o.phone));
  const consent = await getConsent(customer.email);
  return {
    customer,
    /** Offres par e-mail : choix du client (un pro peut être démarché sauf refus). */
    offers: {
      status: consent?.status ?? null,
      at: consent?.at ?? null,
      source: consent?.source ?? null,
      pro: mine.some((o) => o.customerType === "pro" || Boolean(o.companyId)),
    },
    stats: customerStats(mine),
    orders: mine.map((o) => ({
      id: o.id,
      status: o.status,
      date: o.date,
      time: o.time,
      total: o.total,
      paidAmount: o.paidAmount ?? null,
      origin: o.origin,
      createdAt: o.createdAt,
      items: o.items.length,
    })),
    loyalty: loyalty.enabled
      ? {
          enabled: true as const,
          threshold: loyalty.threshold,
          reward: loyalty.reward,
          accounts: linked.map((a) => ({
            phone: a.phone,
            balance: balance(a, loyalty),
            history: [...a.transactions].reverse().slice(0, 20),
          })),
        }
      : { enabled: false as const },
  };
}
export type CustomerFile = NonNullable<Awaited<ReturnType<typeof customerFile>>>;

/** Coordonnées corrigées par l'équipe. */
export function updateCustomer(id: string, body: Record<string, unknown>, by: string) {
  return transaction(async () => {
    const customer = await getCustomerById(id);
    if (!customer) throw new HttpError(404, "Fiche introuvable.");
    const firstName = textField(body.firstName ?? "", "Prénom", 60, 0);
    const lastName = textField(body.lastName ?? "", "Nom", 60, 0);
    const phone = textField(body.phone ?? "", "Téléphone", 25, 0);
    if (phone && !validPhone(phone)) throw new HttpError(400, "Vérifiez le numéro de téléphone.");
    const key = phone ? loyaltyKey(phone) : "";
    const next: Customer = {
      ...customer,
      firstName,
      lastName,
      phone,
      phones: key && !customer.phones.includes(key) ? [...customer.phones, key] : customer.phones,
      updatedAt: new Date().toISOString(),
    };
    await saveCustomer(next);
    await audit(by, "client.modification", "customer", id, { nom: customerName(next) });
    return next;
  });
}

/** Note interne sur la fiche (jamais visible par le client). */
export function addCustomerNote(id: string, text: string, by: string) {
  return transaction(async () => {
    const customer = await getCustomerById(id);
    if (!customer) throw new HttpError(404, "Fiche introuvable.");
    const next = { ...customer, notes: [...customer.notes, noteFor(text, by)], updatedAt: new Date().toISOString() };
    await saveCustomer(next);
    await audit(by, "client.note", "customer", id);
    return next;
  });
}

/**
 * Suppression de la fiche (demande du client, RGPD). Les commandes restent
 * dans l'historique de la boutique ; la fiche se recréera à la prochaine commande.
 */
export function removeCustomer(id: string, by: string) {
  return transaction(async () => {
    const customer = await getCustomerById(id);
    if (!customer) throw new HttpError(404, "Fiche introuvable.");
    await deleteCustomer(id);
    await audit(by, "client.suppression", "customer", id, { nom: customerName(customer) });
  });
}
