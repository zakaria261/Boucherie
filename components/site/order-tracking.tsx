"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Printer, RefreshCw, RotateCcw, XCircle } from "lucide-react";
import type { CatalogItem, OrderItem } from "@/lib/types";
import { reorderable, useShop } from "./store";

/** Actualise le suivi (au retour sur la page et toutes les 30 s) et permet de recommander. */
export function TrackingActions({
  items,
  printable = true,
  token,
  cancellable = false,
}: {
  items: OrderItem[];
  printable?: boolean;
  token?: string;
  /** La demande n'est pas encore acceptée : le client peut l'annuler. */
  cancellable?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function cancel() {
    if (!token || busy) return;
    if (!confirm("Annuler votre demande ? La boucherie en sera prévenue.")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/orders/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "annuler" }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "L’annulation n’a pas abouti. Réessayez.");
      router.refresh();
    } catch (e) {
      setError(e instanceof TypeError ? "Connexion impossible. Réessayez dans un instant." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const { products, add, openCart } = useShop();
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  const again = items.filter((i): i is CatalogItem => i.kind !== "libre" && reorderable(products, i));
  return (
    <div className="row-actions center">
      <button className="button outline small" onClick={() => router.refresh()}>
        <RefreshCw size={16} /> Actualiser
      </button>
      {again.length > 0 && (
        <button
          className="button outline small"
          onClick={() => {
            for (const i of again)
              add(products.find((p) => p.id === i.id)!, i.grams, i.quantity, i.options);
            openCart();
          }}
        >
          <RotateCcw size={16} /> Commander à nouveau
        </button>
      )}
      {printable && (
        <button className="button outline small" onClick={() => window.print()}>
          <Printer size={16} /> Imprimer
        </button>
      )}
      {cancellable && token && (
        <button className="button outline small danger" disabled={busy} aria-busy={busy} onClick={() => void cancel()}>
          <XCircle size={16} /> {busy ? "Annulation…" : "Annuler ma demande"}
        </button>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
