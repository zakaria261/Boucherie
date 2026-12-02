"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronRight, LogOut, Mail, RotateCcw } from "lucide-react";
import type { CatalogItem, OrderItem, OrderStatus } from "@/lib/types";
import { origins } from "@/lib/types";
import { formatTime, longDate } from "@/lib/shop";
import { amountLabel } from "@/lib/requests";
import { ORDERS_KEY } from "./checkout";
import { reorderable, useShop } from "./store";

type Summary = {
  token: string;
  id: string;
  status: OrderStatus;
  date: string;
  time: string;
  total: number | null;
  createdAt?: string;
  origin: keyof typeof origins;
  items: OrderItem[];
};

const CLIENT_KEY = "faubourg-client";

/** Étapes affichées sur chaque commande en cours. */
const stage: Partial<Record<OrderStatus, number>> = {
  "Demande reçue": 0,
  "En attente de validation": 0,
  Acceptée: 1,
  "En préparation": 2,
  Prête: 3,
};

async function post(body: Record<string, unknown>) {
  const response = await fetch("/api/compte", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Une erreur est survenue. Réessayez.");
  return result;
}

export function MyOrders() {
  const [device, setDevice] = useState<Summary[] | null>(null);
  const [account, setAccount] = useState<{ email: string | null; orders: Summary[] } | null>(null);

  useEffect(() => {
    let saved: { token: string }[] = [];
    try {
      saved = JSON.parse(localStorage.getItem(ORDERS_KEY) || "[]");
    } catch {}
    Promise.all(
      (Array.isArray(saved) ? saved : []).slice(0, 20).map(async ({ token }) => {
        const r = await fetch(`/api/orders/${token}`, { cache: "no-store" });
        return r.ok ? ({ ...(await r.json()), token } as Summary) : null;
      }),
    )
      .then((list) => setDevice(list.filter((o): o is Summary => !!o)))
      .catch(() => setDevice([]));
    fetch("/api/compte", { cache: "no-store" })
      .then((r) => r.json())
      .then(setAccount)
      .catch(() => setAccount({ email: null, orders: [] }));
  }, []);

  if (!device || !account) return <p className="muted">Chargement…</p>;

  // Commandes du compte et de cet appareil, sans doublon, les plus récentes d'abord.
  const merged = [...account.orders, ...device.filter((d) => !account.orders.some((a) => a.token === d.token))].sort(
    (a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date),
  );
  const current = merged.filter((o) => stage[o.status] !== undefined);
  const past = merged.filter((o) => stage[o.status] === undefined);

  return (
    <div className="account">
      {account.email ? (
        <div className="account-bar">
          <span>
            <Mail size={18} aria-hidden="true" />
            <span>
              Connecté avec <strong>{account.email}</strong>
            </span>
          </span>
          <button
            type="button"
            className="text-button"
            onClick={async () => {
              await post({ action: "deconnexion" }).catch(() => {});
              setAccount({ email: null, orders: [] });
            }}
          >
            <LogOut size={16} aria-hidden="true" /> Se déconnecter
          </button>
        </div>
      ) : (
        <SignIn onSignedIn={(email, orders) => setAccount({ email, orders })} />
      )}

      {merged.length === 0 ? (
        <div className="empty">
          <h2>{account.email ? "Aucune commande avec cette adresse." : "Aucune commande sur cet appareil."}</h2>
          <Link className="button primary" href="/boutique">
            Voir la boutique
          </Link>
        </div>
      ) : (
        <>
          {current.length > 0 && <OrderList title="En cours" orders={current} />}
          {past.length > 0 && <OrderList title="Historique" orders={past} />}
        </>
      )}
    </div>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: (email: string, orders: Summary[]) => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const codeInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    try {
      const client = JSON.parse(localStorage.getItem(CLIENT_KEY) || "null");
      if (client?.email) setEmail(String(client.email));
    } catch {}
  }, []);

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(e instanceof TypeError ? "Connexion impossible. Réessayez dans un instant." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-card" aria-labelledby="compte-titre">
      <h2 id="compte-titre">Retrouvez toutes vos commandes</h2>
      <p>
        Sur tous vos appareils, sans mot de passe : saisissez l’e-mail utilisé pour commander, nous vous envoyons un
        code.
      </p>
      {!sent ? (
        <form
          className="account-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await post({ action: "code", email });
              setSent(true);
              requestAnimationFrame(() => codeInput.current?.focus());
            });
          }}
        >
          <label className="sr-only" htmlFor="compte-email">
            Adresse e-mail
          </label>
          <input
            id="compte-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="vous@exemple.fr"
            required
            maxLength={150}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="button primary" disabled={busy} aria-busy={busy}>
            {busy ? "Envoi…" : "Recevoir mon code"}
          </button>
        </form>
      ) : (
        <form
          className="account-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const result = await post({ action: "connexion", email, code });
              onSignedIn(result.email, result.orders);
            });
          }}
        >
          <label htmlFor="compte-code" className="account-code-label">
            Code reçu à <strong>{email}</strong>
          </label>
          <input
            id="compte-code"
            ref={codeInput}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            placeholder="123456"
            required
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          />
          <button className="button primary" disabled={busy || code.length !== 6} aria-busy={busy}>
            {busy ? "Vérification…" : "Voir mes commandes"}
          </button>
          <p className="account-help">
            Rien reçu ? Vérifiez vos courriers indésirables, ou{" "}
            <button type="button" className="link-button" disabled={busy} onClick={() => void run(async () => void (await post({ action: "code", email })))}>
              renvoyez le code
            </button>{" "}
            ·{" "}
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setSent(false);
                setCode("");
                setError("");
              }}
            >
              changer d’adresse
            </button>
          </p>
        </form>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function OrderList({ title, orders }: { title: string; orders: Summary[] }) {
  const { products, add, openCart } = useShop();
  return (
    <section className="orders-block" aria-label={title}>
      <h2>{title}</h2>
      <ul className="my-orders">
        {orders.map((o) => {
          const again = o.items.filter((i): i is CatalogItem => i.kind !== "libre" && reorderable(products, i));
          const step = stage[o.status];
          return (
            <li key={o.token} className="card">
              <Link href={`/commande/suivi/${o.token}`} className="my-order-link">
                <span>
                  <strong>
                    {o.origin && o.origin !== "catalogue" ? `${origins[o.origin]} · ` : ""}
                    {o.id}
                  </strong>
                  <small>
                    Retrait {longDate(o.date)}
                    {o.time ? ` à ${formatTime(o.time)}` : ""} · {amountLabel(o.total)}
                  </small>
                </span>
                <span className={`tag soft status-${step ?? "done"}`}>{o.status}</span>
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
              {step !== undefined && (
                <ol className="order-steps" aria-label="Avancement">
                  {["Reçue", "Confirmée", "En préparation", "Prête"].map((label, i) => (
                    <li key={label} className={i <= step ? "done" : ""} aria-current={i === step ? "step" : undefined}>
                      {label}
                    </li>
                  ))}
                </ol>
              )}
              {again.length > 0 && (
                <button
                  className="text-button"
                  onClick={() => {
                    for (const i of again) add(products.find((p) => p.id === i.id)!, i.grams, i.quantity, i.options);
                    openCart();
                  }}
                >
                  <RotateCcw size={15} /> Commander à nouveau
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
