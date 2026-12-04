"use client";
// Actions rapides sur les commandes (listes Commandes et Aujourd'hui).
//
// Chaque changement de statut prévient le client par e-mail. Pour qu'un appui
// par erreur (mains mouillées, gants) puisse être annulé sans envoyer de faux
// e-mail, l'enregistrement est différé de 4 secondes : la carte change d'étape
// tout de suite, un bandeau « Annuler » s'affiche, puis la modification part.
// Si l'app se ferme ou qu'on change d'écran entre-temps, elle part aussitôt.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, RotateCcw } from "lucide-react";
import { amountLabel, orderTotal } from "@/lib/requests";
import type { Order, OrderStatus } from "@/lib/types";
import { api, haptic } from "./api";
import { useOrders } from "./shell";
import { PUSH, Sheet } from "./ui";

export const UNDO_DELAY = 4000;
/** Durée de l'animation de sortie d'une carte avant qu'elle change d'étape. */
const LEAVE_DELAY = 220;

export type OrderIntent = "advance" | "refuse" | "pickup";

/** Étape suivante d'une commande, telle que proposée par le bouton principal. */
export const nextStatus: Partial<Record<OrderStatus, OrderStatus>> = {
  "Demande reçue": "Acceptée",
  "En attente de validation": "Acceptée",
  Acceptée: "En préparation",
  "En préparation": "Prête",
  Prête: "Retirée",
};

const doneLabel: Partial<Record<OrderStatus, string>> = {
  Acceptée: "Commande acceptée",
  "En préparation": "Préparation commencée",
  Prête: "Commande prête",
  Retirée: "Commande remise",
  Annulée: "Commande refusée",
};

export const customerName = (o: Order) => o.pro?.company || o.name;

/** « 24,50 » → 2450 ; vide → undefined ; saisie invalide → NaN. */
export function parseAmount(text: string) {
  const clean = text.replace(/\s|€/g, "").replace(",", ".");
  if (!clean) return undefined;
  const value = Math.round(Number(clean) * 100);
  return Number.isFinite(value) && value >= 0 ? value : NaN;
}

type Pending = {
  order: Order;
  status: OrderStatus;
  paid?: number;
  /** « leaving » : la carte s'efface ; « moved » : elle est dans sa nouvelle étape. */
  phase: "leaving" | "moved";
};
type Toast =
  | { kind: "undo"; id: string; text: string; name: string; key: number }
  | { kind: "info" | "error"; text: string; key: number };

export function useOrderActions() {
  const { replace } = useOrders();
  const router = useRouter();
  // Source de vérité hors du rendu : une action ne peut partir qu'une fois.
  const live = useRef(new Map<string, Pending>());
  const [pending, setPending] = useState<Record<string, Pending>>({});
  const sync = () => setPending(Object.fromEntries(live.current));
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>[]>());
  const [toast, setToast] = useState<Toast | null>(null);
  const [refusing, setRefusing] = useState<Order | null>(null);
  const [handing, setHanding] = useState<Order | null>(null);

  const clearTimers = (id: string) => {
    timers.current.get(id)?.forEach(clearTimeout);
    timers.current.delete(id);
  };

  /** Envoie la modification au serveur (et donc l'e-mail au client). */
  const commit = useCallback(
    async (id: string): Promise<Order | null> => {
      const p = live.current.get(id);
      if (!p) return null;
      clearTimers(id);
      live.current.delete(id);
      try {
        const { order } = await api<{ order: Order }>(
          `/api/admin/orders/${id}`,
          "PATCH",
          { status: p.status, updatedAt: p.order.updatedAt, paidAmount: p.paid },
          { keepalive: true },
        );
        replace(order);
        router.refresh();
        return order;
      } catch (e) {
        haptic("warning");
        setToast({
          kind: "error",
          text: `${customerName(p.order)} : ${(e as Error).message}`,
          key: Date.now(),
        });
        return null;
      } finally {
        sync();
        setToast((t) => (t?.kind === "undo" && t.id === id ? null : t));
      }
    },
    [replace, router],
  );

  const schedule = useCallback(
    (order: Order, status: OrderStatus, paid?: number) => {
      const id = order.id;
      haptic("success");
      live.current.set(id, { order, status, paid, phase: "leaving" });
      sync();
      setToast({
        kind: "undo",
        id,
        text: doneLabel[status] || status,
        name: customerName(order),
        key: Date.now(),
      });
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      timers.current.set(id, [
        setTimeout(() => {
          const p = live.current.get(id);
          if (!p) return;
          live.current.set(id, { ...p, phase: "moved" });
          sync();
        }, reduce ? 0 : LEAVE_DELAY),
        setTimeout(() => void commit(id), UNDO_DELAY),
      ]);
    },
    [commit],
  );

  const undo = useCallback((id: string) => {
    clearTimers(id);
    if (!live.current.delete(id)) return;
    sync();
    haptic();
    setToast({ kind: "info", text: "Action annulée", key: Date.now() });
  }, []);

  /** Bouton principal ou secondaire d'une carte. */
  const act = useCallback(
    async (order: Order, intent: OrderIntent) => {
      // Une action déjà en attente sur cette commande part d'abord.
      let current = order;
      if (live.current.has(order.id)) {
        const saved = await commit(order.id);
        if (!saved) return;
        current = saved;
      }
      if (intent === "refuse") return setRefusing(current);
      if (intent === "pickup") return setHanding(current);
      const status = nextStatus[current.status];
      if (status) schedule(current, status);
    },
    [commit, schedule],
  );

  // App fermée, mise en arrière-plan ou écran quitté : tout part immédiatement.
  useEffect(() => {
    const flush = () => [...live.current.keys()].forEach((id) => void commit(id));
    const onHide = () => document.visibilityState === "hidden" && flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
      flush();
    };
  }, [commit]);

  // Bandeaux d'information et d'erreur : disparition automatique.
  useEffect(() => {
    if (!toast || toast.kind === "undo") return;
    const timer = setTimeout(() => setToast(null), toast.kind === "error" ? 6000 : 1600);
    return () => clearTimeout(timer);
  }, [toast]);

  /** Les commandes telles qu'elles seront une fois les actions en attente enregistrées. */
  const effective = useCallback(
    (orders: Order[]) =>
      orders.map((o) => {
        const p = pending[o.id];
        return p && p.phase === "moved"
          ? { ...o, status: p.status, ...(p.paid !== undefined ? { paidAmount: p.paid } : {}) }
          : o;
      }),
    [pending],
  );
  const leaving = (id: string) => pending[id]?.phase === "leaving";

  const ui = (
    <>
      <OrderToast toast={toast} onUndo={undo} />
      <RefuseSheet
        order={refusing}
        onClose={() => setRefusing(null)}
        onConfirm={(o) => {
          setRefusing(null);
          schedule(o, "Annulée");
        }}
      />
      <PickupSheet
        order={handing}
        title="Remettre au client"
        onClose={() => setHanding(null)}
        onConfirm={(paid) => {
          if (handing) schedule(handing, "Retirée", paid);
          setHanding(null);
        }}
      />
    </>
  );

  return { act, effective, leaving, ui };
}

/** Bandeau du bas : confirmation, compte à rebours et « Annuler ». */
function OrderToast({ toast, onUndo }: { toast: Toast | null; onUndo: (id: string) => void }) {
  return (
    <div className="order-toast-area" aria-live="polite">
      {toast && (
        <div
          key={toast.key}
          className={`order-toast ${toast.kind}`}
          role={toast.kind === "error" ? "alert" : "status"}
        >
          {toast.kind === "error" && <CircleAlert size={20} aria-hidden="true" />}
          <span className="order-toast-text">
            <strong>{toast.text}</strong>
            {toast.kind === "undo" && <small>{toast.name}</small>}
          </span>
          {toast.kind === "undo" && (
            <>
              <button type="button" className="order-toast-undo" onClick={() => onUndo(toast.id)}>
                <RotateCcw size={16} aria-hidden="true" /> Annuler
              </button>
              <span
                className="order-toast-timer"
                style={{ animationDuration: `${UNDO_DELAY}ms` }}
                aria-hidden="true"
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function RefuseSheet({
  order,
  onClose,
  onConfirm,
}: {
  order: Order | null;
  onClose: () => void;
  onConfirm: (order: Order) => void;
}) {
  // Garde le contenu pendant l'animation de fermeture.
  const last = useRef(order);
  if (order) last.current = order;
  const o = order || last.current;
  return (
    <Sheet open={!!order} onClose={onClose} title="Refuser la commande">
      {o && (
        <>
          <p className="sheet-text">
            La commande de <strong>{customerName(o)}</strong> sera annulée.{" "}
            {o.email
              ? "Le client est prévenu automatiquement par e-mail."
              : "Pensez à prévenir le client par téléphone."}
          </p>
          <div className="sheet-buttons">
            <button type="button" className="btn destructive large" onClick={() => onConfirm(o)}>
              Refuser la commande
            </button>
            <button type="button" className="btn tinted large" onClick={onClose}>
              Garder la commande
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}

/** Remise au client : montant à encaisser et montant réellement payé (fidélité). */
export function PickupSheet({
  order,
  title,
  onClose,
  onConfirm,
  busy = false,
  error = "",
}: {
  order: Order | null;
  title: string;
  onClose: () => void;
  onConfirm: (paid: number | undefined) => void;
  busy?: boolean;
  error?: string;
}) {
  const last = useRef(order);
  if (order) last.current = order;
  const o = order || last.current;
  const [paid, setPaid] = useState("");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (order) {
      setPaid("");
      setInvalid(false);
    }
  }, [order]);
  const total = o ? (orderTotal(o.items) ?? o.total ?? null) : null;
  return (
    <Sheet open={!!order} onClose={onClose} title={title}>
      {o && (
        <form
          className="sheet-form"
          onSubmit={(e) => {
            e.preventDefault();
            const value = parseAmount(paid);
            if (Number.isNaN(value)) {
              setInvalid(true);
              haptic("warning");
              return;
            }
            onConfirm(value);
          }}
        >
          <div className="pickup-summary">
            <span>
              <strong>{customerName(o)}</strong>
              <small>
                {o.items.length} article{o.items.length > 1 ? "s" : ""}
              </small>
            </span>
            <span className="pickup-total">
              <small>À encaisser</small>
              <strong>{total === null ? "Après pesée" : amountLabel(total)}</strong>
            </span>
          </div>
          {total === null && (
            <p className="sheet-text">
              Le prix dépend du poids préparé.{" "}
              <Link transitionTypes={PUSH} href={`/admin/commandes/${o.id}`} onClick={onClose}>
                Saisir les poids dans la fiche
              </Link>
            </p>
          )}
          <label className="field">
            <span>Montant encaissé (facultatif)</span>
            <input
              inputMode="decimal"
              placeholder={total === null ? "0,00" : (total / 100).toFixed(2).replace(".", ",")}
              value={paid}
              onChange={(e) => {
                setPaid(e.target.value);
                setInvalid(false);
              }}
            />
            <small>Sert de base à la fidélité : seuls les montants réellement payés comptent.</small>
          </label>
          {(invalid || error) && (
            <p className="inline-error" role="alert">
              {invalid ? "Montant invalide." : error}
            </p>
          )}
          <button className="btn filled large action" disabled={busy}>
            Confirmer le retrait
          </button>
        </form>
      )}
    </Sheet>
  );
}
