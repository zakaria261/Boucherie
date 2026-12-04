"use client";
import Link from "next/link";
import { Check } from "lucide-react";
import type { Order, OrderItem, OrderStatus } from "@/lib/types";
import { origins } from "@/lib/types";
import { amountLabel, freeQuantity, itemLabel, orderTotal } from "@/lib/requests";
import {
  formatTime,
  longDate,
  parisNow,
  addDays,
  portionLabel,
} from "@/lib/shop";
import { PUSH } from "./ui";
import { customerName, type OrderIntent } from "./order-actions";

export const nextAction: Partial<
  Record<OrderStatus, { label: string; status: OrderStatus }>
> = {
  "Demande reçue": { label: "Accepter la commande", status: "Acceptée" },
  "En attente de validation": {
    label: "Accepter la commande",
    status: "Acceptée",
  },
  Acceptée: { label: "Commencer la préparation", status: "En préparation" },
  "En préparation": { label: "Marquer comme prête", status: "Prête" },
  Prête: { label: "Marquer comme retirée", status: "Retirée" },
};
/** Retrait dépassé (y compris une demande jamais validée pour un jour passé). */
export function overdue(o: Order, now = parisNow()) {
  if (!active(o)) return false;
  if (isRequest(o)) return o.date < now.date;
  return late(o, now);
}

/** « 2 jours », « 3 h » : depuis combien de temps le retrait est dépassé. */
export function overdueLabel(o: Order, now = parisNow()) {
  if (o.date < now.date) {
    const days = Math.round(
      (Date.parse(now.date) - Date.parse(o.date)) / 86400000,
    );
    return days === 1 ? "depuis hier" : `depuis ${days} jours`;
  }
  if (!o.time) return "";
  const [h, m] = o.time.split(":").map(Number);
  const minutes = now.minutes - (h * 60 + m);
  return minutes >= 60
    ? `depuis ${Math.floor(minutes / 60)} h`
    : `depuis ${minutes} min`;
}

/** Quantité et désignation séparées, pour afficher la quantité en gras. */
export function lineParts(item: OrderItem) {
  if (item.kind === "libre") {
    const qty =
      item.unit === "piece"
        ? `${item.quantity} ×`
        : freeQuantity(item.quantity, item.unit);
    return { qty, name: item.name };
  }
  return {
    qty: `${item.quantity > 1 ? `${item.quantity} × ` : ""}${portionLabel(item.unit, item.grams)}`,
    name: item.name,
  };
}

export { itemLabel as itemLine };

/** Une demande (liste, PRO, commande du site) pas encore acceptée. */
export const isRequest = (o: Order) =>
  o.status === "Demande reçue" || o.status === "En attente de validation";

export function dayName(date: string) {
  const today = parisNow().date;
  if (date === today) return "Aujourd’hui";
  if (date === addDays(today, 1)) return "Demain";
  if (date === addDays(today, -1)) return "Hier";
  return longDate(date).replace(/^./, (c) => c.toUpperCase());
}

export const pickupKey = (o: Order) => `${o.date} ${o.time || "99:99"}`;
export const byPickup = (a: Order, b: Order) =>
  pickupKey(a).localeCompare(pickupKey(b));

export const active = (o: Order) =>
  o.status !== "Retirée" && o.status !== "Annulée";

/** Retrait dépassé : date passée, ou heure passée aujourd'hui. */
export function late(o: Order, now = parisNow()) {
  if (!active(o) || isRequest(o)) return false;
  if (o.date < now.date) return true;
  if (o.date > now.date || !o.time) return false;
  const [h, m] = o.time.split(":").map(Number);
  return h * 60 + m + 30 < now.minutes;
}

/** Badge d'origine : « Liste de courses », « PRO », téléphone… */
export function OriginBadge({ order }: { order: Order }) {
  if (order.customerType === "pro")
    return <span className="pill pro">PRO</span>;
  if (order.origin === "liste")
    return <span className="pill teal">Liste de courses</span>;
  if (order.origin === "catalogue") return null;
  return <span className="pill gray">{origins[order.origin]}</span>;
}


/** « Aujourd’hui », « Demain », « sam. 6 déc. » : le jour en un coup d'œil. */
export function shortDay(date: string) {
  const today = parisNow().date;
  if (date === today) return "Aujourd’hui";
  if (date === addDays(today, 1)) return "Demain";
  if (date === addDays(today, -1)) return "Hier";
  return new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" }).format(
    new Date(`${date}T12:00:00`),
  );
}

/** Bouton principal de la carte, selon l'étape. */
const primary: Partial<Record<OrderStatus, { label: string; aria: string; intent: OrderIntent }>> = {
  "Demande reçue": { label: "Accepter", aria: "Accepter la commande", intent: "advance" },
  "En attente de validation": { label: "Accepter", aria: "Accepter la commande", intent: "advance" },
  Acceptée: { label: "Commencer", aria: "Commencer la préparation", intent: "advance" },
  "En préparation": { label: "Marquer prête", aria: "Marquer comme prête", intent: "advance" },
  Prête: { label: "Remettre au client", aria: "Remettre au client", intent: "pickup" },
};

/** Un seul badge, et seulement s'il apprend quelque chose. */
function stateBadge(o: Order) {
  if (o.status === "Acceptée") return <span className="pill gray">À démarrer</span>;
  if (o.status === "En préparation") return <span className="pill indigo">En cours</span>;
  if (o.status === "Retirée") return <span className="pill gray">Retirée</span>;
  if (o.status === "Annulée") return <span className="pill red">Annulée</span>;
  return null;
}

/**
 * Carte d'une commande, lue comme un bon d'atelier : l'heure, le client, ce
 * qu'il faut préparer, et une seule action. Toute la carte ouvre la fiche.
 */
export function OrderCard({
  order,
  onAct,
  leaving = false,
  selecting = false,
  selected = false,
  onToggle,
}: {
  order: Order;
  /** Sans cette fonction (historique), la carte n'a pas de bouton. */
  onAct?: (order: Order, intent: OrderIntent) => void;
  /** L'action vient d'être lancée : la carte s'efface. */
  leaving?: boolean;
  /** Mode « Sélectionner » : un appui coche la carte au lieu de l'ouvrir. */
  selecting?: boolean;
  selected?: boolean;
  onToggle?: () => void;
}) {
  const title = customerName(order);
  const behind = overdue(order);
  const action = onAct && !selecting ? primary[order.status] : undefined;
  const prepared = order.items.filter((i) => i.prepared).length;
  const total = orderTotal(order.items) ?? order.total ?? null;
  const time = order.time ? formatTime(order.time) : "Heure libre";
  const label = `${title}, ${time} ${shortDay(order.date).toLowerCase()}, commande ${order.id}`;
  const shown = order.items.length > 4 ? order.items.slice(0, 3) : order.items;

  const body = (
    <>
      {selecting && (
        <span className={`select-mark ${selected ? "on" : ""}`} aria-hidden="true">
          {selected && <Check size={16} strokeWidth={3} />}
        </span>
      )}
      <div className="order-card-top">
        <span className="order-when">
          <strong className="order-hour">{time}</strong>
          <span className="order-day">{shortDay(order.date)}</span>
        </span>
        {behind ? (
          <span className="pill red">En retard {overdueLabel(order)}</span>
        ) : (
          stateBadge(order)
        )}
      </div>
      <h3 className="order-name">
        {title}
        {order.customerType === "pro" && <span className="pill pro">PRO</span>}
      </h3>
      {order.pro && order.pro.contactName && <p className="order-sub">{order.pro.contactName}</p>}
      <ul className="order-lines">
        {shown.map((item, n) => {
          const { qty, name } = lineParts(item);
          return (
            <li key={n}>
              <b>{qty}</b>
              <span>{name}</span>
            </li>
          );
        })}
        {shown.length < order.items.length && (
          <li className="more">
            + {order.items.length - shown.length} autres articles
          </li>
        )}
      </ul>
      {order.notes && <p className="order-note">« {order.notes} »</p>}
      {order.status === "En préparation" && (
        <div className="order-progress">
          <span className="order-progress-bar" aria-hidden="true">
            <span style={{ width: `${(prepared / Math.max(1, order.items.length)) * 100}%` }} />
          </span>
          <span>
            {prepared}/{order.items.length} prêt{order.items.length > 1 ? "s" : ""}
          </span>
        </div>
      )}
      {order.status === "Prête" && (
        <p className="order-due">
          À encaisser <strong>{total === null ? "après pesée" : amountLabel(total)}</strong>
        </p>
      )}
    </>
  );

  return (
    <article
      className={`order-card ${behind ? "late" : ""} ${leaving ? "leaving" : ""} ${selecting ? "selecting" : ""} ${selected ? "selected" : ""}`}
    >
      {selecting ? (
        <button
          type="button"
          className="order-card-link"
          aria-pressed={selected}
          aria-label={`Sélectionner la commande ${order.id} de ${title}`}
          onClick={onToggle}
        >
          {body}
        </button>
      ) : (
        <Link
          transitionTypes={PUSH}
          href={`/admin/commandes/${order.id}`}
          className="order-card-link"
          aria-label={`Ouvrir la commande de ${label}`}
        >
          {body}
        </Link>
      )}
      {action && (
        <div className="order-card-actions">
          {action.intent === "advance" && (order.status === "Demande reçue" || order.status === "En attente de validation") && (
            <button
              type="button"
              className="btn order-refuse"
              disabled={leaving}
              aria-label={`Refuser la commande : ${title}`}
              onClick={() => onAct!(order, "refuse")}
            >
              Refuser
            </button>
          )}
          <button
            type="button"
            className="btn filled order-primary"
            disabled={leaving}
            aria-label={`${action.aria} : ${title}`}
            onClick={() => onAct!(order, action.intent)}
          >
            {action.label}
          </button>
        </div>
      )}
    </article>
  );
}
