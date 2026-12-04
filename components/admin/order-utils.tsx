"use client";
import Link from "next/link";
import { useState } from "react";
import { Check, ChevronRight, Clock3 } from "lucide-react";
import type { Order, OrderItem, OrderStatus } from "@/lib/types";
import { origins } from "@/lib/types";
import { amountLabel, freeQuantity, itemLabel } from "@/lib/requests";
import {
  formatTime,
  longDate,
  parisNow,
  addDays,
  portionLabel,
} from "@/lib/shop";
import { PUSH, StatusPill } from "./ui";
import { useOrders } from "./shell";
import { haptic } from "./api";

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
/** Bouton de la carte : ce qui se passe quand on appuie, en un mot. */
export const shortAction: Partial<Record<OrderStatus, string>> = {
  "Demande reçue": "Accepter",
  "En attente de validation": "Accepter",
  Acceptée: "Commencer",
  "En préparation": "C’est prêt",
  Prête: "Retirée",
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

/** Carte d'une commande : l'heure, le client, ce qu'il faut préparer, et un seul bouton. */
export function OrderCard({
  order,
  showDay = false,
  selecting = false,
  selected = false,
  onToggle,
  workspace = false,
  onStatusChange,
}: {
  order: Order;
  showDay?: boolean;
  /** Mode « Sélectionner » : un appui coche la carte au lieu de l'ouvrir. */
  selecting?: boolean;
  selected?: boolean;
  onToggle?: () => void;
  workspace?: boolean;
  onStatusChange?: (order: Order) => void;
}) {
  const { setStatus } = useOrders();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const action = nextAction[order.status];
  const urgent = isRequest(order);
  const behind = overdue(order);
  const title = order.pro?.company || order.name;
  // « Retirée » demande le montant encaissé : on passe par la fiche.
  const quick = !selecting && !!action && order.status !== "Prête";
  const body = (
    <>
      {selecting && (
        <span
          className={`select-mark ${selected ? "on" : ""}`}
          aria-hidden="true"
        >
          {selected && <Check size={16} strokeWidth={3} />}
        </span>
      )}
      <div className="order-card-top">
        <span className="order-time">
          <Clock3 size={16} strokeWidth={2.2} aria-hidden="true" />
          {showDay || behind ? `${dayName(order.date)} · ` : ""}
          {order.time ? formatTime(order.time) : "Heure à convenir"}
        </span>
        <StatusPill status={order.status} />
      </div>
      {behind && <p className="late-line">En retard {overdueLabel(order)}</p>}
      <h3>
        {title}{" "}
        <span className="order-id">#{order.id.replace(/^[A-Z]+-/, "")}</span>
      </h3>
      {order.pro && <p className="order-sub">{order.pro.contactName}</p>}
      {(order.customerType === "pro" ||
        order.origin !== "catalogue" ||
        order.pro?.slotMode === "flexible") && (
        <div className="badges">
          <OriginBadge order={order} />
          {order.pro?.slotMode === "flexible" && (
            <span className="pill gray">Créneau flexible</span>
          )}
        </div>
      )}
      <ul className="order-lines">
        {order.items.slice(0, 3).map((i, n) => {
          const { qty, name } = lineParts(i);
          return (
            <li key={n}>
              <b>{qty}</b> {name}
            </li>
          );
        })}
        {order.items.length > 3 && (
          <li className="more">
            + {order.items.length - 3} autre
            {order.items.length - 3 > 1 ? "s" : ""} article
            {order.items.length - 3 > 1 ? "s" : ""}
          </li>
        )}
      </ul>
      {order.notes && <p className="order-note">« {order.notes} »</p>}
      {workspace && order.status === "En préparation" && (
        <p className="order-prep-summary">
          <Check size={16} aria-hidden="true" />
          {order.items.filter((i) => i.prepared).length} / {order.items.length}{" "}
          article{order.items.length > 1 ? "s" : ""} coché
          {order.items.length > 1 ? "s" : ""} dans la fiche
        </p>
      )}
      <div className="order-card-foot">
        <span>
          {order.items.length} article{order.items.length > 1 ? "s" : ""} ·{" "}
          <strong>{amountLabel(order.total)}</strong>
        </span>
        {!quick && !selecting && (
          <ChevronRight className="row-chevron" size={18} aria-hidden="true" />
        )}
      </div>
    </>
  );
  return (
    <article
      className={`order-card ${urgent ? "urgent" : ""} ${behind ? "late" : ""} ${quick ? "has-action" : ""} ${selecting ? "selecting" : ""} ${selected ? "selected" : ""}`}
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
        >
          {body}
        </Link>
      )}
      {workspace && !selecting && (
        <div className="order-card-actions">
          <Link
            transitionTypes={PUSH}
            href={`/admin/commandes/${order.id}`}
            className={
              order.status === "Prête"
                ? "btn filled order-pickup"
                : "order-open"
            }
          >
            {order.status === "Prête" ? "Remettre au client" : "Voir la fiche"}
            {order.status !== "Prête" && (
              <ChevronRight size={17} aria-hidden="true" />
            )}
          </Link>
          {quick && action && renderQuickAction()}
        </div>
      )}
      {!workspace && quick && action && renderQuickAction()}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
    </article>
  );

  function renderQuickAction() {
    if (!action) return null;
    return (
      <button
        type="button"
        className={`btn filled small order-quick ${urgent ? "accept" : ""}`}
        disabled={busy}
        aria-label={`${action.label} : ${title}`}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const next = await setStatus(order, action.status);
            haptic("success");
            onStatusChange?.(next);
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Enregistrement…" : shortAction[order.status]}
      </button>
    );
  }
}
