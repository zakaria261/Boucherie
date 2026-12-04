"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Award, ChevronRight, LogOut, Mail, RotateCcw, UserRound } from "lucide-react";
import type { CatalogItem, OrderItem, OrderStatus } from "@/lib/types";
import { origins } from "@/lib/types";
import { formatTime, longDate } from "@/lib/shop";
import { amountLabel, validPhone } from "@/lib/requests";
import { ORDERS_KEY } from "./checkout";
import { reorderable, useShop } from "./store";
import { forgetAccount } from "./use-account";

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
type Loyalty =
  | { enabled: false }
  | {
      enabled: true;
      balance: number;
      threshold: number;
      reward: string;
      pointsPerEuro: number;
      validityMonths: number;
      exclusions: string;
      history: { at: string; type: string; points: number; reason: string }[];
    };
type Profile = { firstName: string; lastName: string; phone: string; since: string } | null;
type Account = { email: string | null; profile: Profile; orders: Summary[]; loyalty: Loyalty; offers?: boolean };

const CLIENT_KEY = "faubourg-client";
const signedOut: Account = { email: null, profile: null, orders: [], loyalty: { enabled: false } };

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
  const [account, setAccount] = useState<Account | null>(null);
  const [notice, setNotice] = useState<"" | "bienvenue" | "expire">("");

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("bienvenue")) setNotice("bienvenue");
    if (params.get("lien")) setNotice("expire");
    if (params.size) history.replaceState(null, "", location.pathname);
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
      .catch(() => setAccount(signedOut));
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
      {notice === "bienvenue" && account.email && (
        <p className="account-notice" role="status">
          Vous êtes connecté à votre espace client.
        </p>
      )}
      {notice === "expire" && !account.email && (
        <p className="account-notice warn" role="status">
          Ce lien a expiré : recevez un code ci-dessous pour vous connecter.
        </p>
      )}
      {account.email ? (
        <header className="account-hello">
          <span className="account-avatar" aria-hidden="true">
            {(account.profile?.firstName || account.email).slice(0, 1).toUpperCase()}
          </span>
          <span className="account-hello-text">
            <strong>{account.profile?.firstName ? `Bonjour ${account.profile.firstName}` : "Bienvenue"}</strong>
            <small>
              <Mail size={14} aria-hidden="true" /> Connecté avec {account.email}
              {account.profile?.since &&
                ` · client depuis ${new Date(account.profile.since).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}`}
            </small>
          </span>
          <button
            type="button"
            className="text-button"
            onClick={async () => {
              await post({ action: "deconnexion" }).catch(() => {});
              forgetAccount();
              setAccount(signedOut);
            }}
          >
            <LogOut size={16} aria-hidden="true" /> Se déconnecter
          </button>
        </header>
      ) : (
        <SignIn onSignedIn={(next) => setAccount(next)} />
      )}

      {account.email && account.loyalty.enabled && <LoyaltyCard loyalty={account.loyalty} />}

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

      {account.email && account.profile && (
        <ProfileForm email={account.email} profile={account.profile} onSaved={setAccount} />
      )}
      {account.email && <OffersCard on={Boolean(account.offers)} onSaved={setAccount} />}
    </div>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: (account: Account) => void }) {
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
        Votre espace client se crée dès votre première commande. Sur tous vos appareils, sans mot de passe : saisissez
        l’e-mail utilisé pour commander, nous vous envoyons un code.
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
              forgetAccount();
              onSignedIn(result);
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

function LoyaltyCard({ loyalty }: { loyalty: Extract<Loyalty, { enabled: true }> }) {
  const progress = Math.min(100, Math.round((loyalty.balance / Math.max(1, loyalty.threshold)) * 100));
  const missing = Math.max(0, loyalty.threshold - loyalty.balance);
  return (
    <section className="loyalty-card" aria-labelledby="fidelite-titre">
      <div className="loyalty-head">
        <Award size={22} aria-hidden="true" />
        <h2 id="fidelite-titre">Ma fidélité</h2>
        <strong className="loyalty-points">
          {loyalty.balance} <small>point{loyalty.balance > 1 ? "s" : ""}</small>
        </strong>
      </div>
      <div className="loyalty-bar" role="progressbar" aria-valuemin={0} aria-valuemax={loyalty.threshold} aria-valuenow={loyalty.balance} aria-label="Progression vers la récompense">
        <span style={{ width: `${progress}%` }} />
      </div>
      <p>
        {missing
          ? `Plus que ${missing} point${missing > 1 ? "s" : ""} avant : ${loyalty.reward}.`
          : `Votre récompense vous attend en boutique : ${loyalty.reward}.`}
      </p>
      <p className="fine">
        {loyalty.pointsPerEuro} point{loyalty.pointsPerEuro > 1 ? "s" : ""} par euro payé au retrait
        {loyalty.validityMonths ? ` · valables ${loyalty.validityMonths} mois après votre dernier achat` : ""}
        {loyalty.exclusions ? ` · ${loyalty.exclusions}` : ""}
      </p>
      {loyalty.history.length > 0 && (
        <details className="loyalty-history">
          <summary>Historique des points</summary>
          <ul>
            {loyalty.history.map((h, i) => (
              <li key={`${h.at}-${i}`}>
                <span>
                  {h.reason}
                  <small>{new Date(h.at).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}</small>
                </span>
                <b className={h.points < 0 ? "minus" : ""}>
                  {h.points > 0 ? "+" : ""}
                  {h.points}
                </b>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** Offres par e-mail : un interrupteur, effet immédiat. */
function OffersCard({ on, onSaved }: { on: boolean; onSaved: (a: Account) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <section className="account-card" aria-labelledby="offres-titre">
      <h2 id="offres-titre">Offres par e-mail</h2>
      <label className="check-row">
        <input
          type="checkbox"
          role="switch"
          checked={on}
          disabled={busy}
          onChange={async (e) => {
            setError("");
            setBusy(true);
            try {
              onSaved(await post({ action: "offres", accept: e.target.checked }));
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
        Recevoir les offres et nouveautés de la boucherie
      </label>
      <p>Les e-mails de suivi de vos commandes ne sont pas concernés.</p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function ProfileForm({ email, profile, onSaved }: { email: string; profile: NonNullable<Profile>; onSaved: (a: Account) => void }) {
  const [form, setForm] = useState({ firstName: profile.firstName, lastName: profile.lastName, phone: profile.phone });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const dirty = form.firstName !== profile.firstName || form.lastName !== profile.lastName || form.phone !== profile.phone;
  return (
    <section className="account-card profile-card" aria-labelledby="infos-titre">
      <h2 id="infos-titre">
        <UserRound size={20} aria-hidden="true" /> Mes informations
      </h2>
      <p>Proposées automatiquement à vos prochaines commandes.</p>
      <form
        className="profile-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setMessage("");
          if (!form.firstName.trim() || !form.lastName.trim()) return setError("Indiquez votre prénom et votre nom.");
          if (!validPhone(form.phone.trim())) return setError("Vérifiez le numéro de téléphone.");
          setBusy(true);
          try {
            onSaved(await post({ action: "profil", ...form }));
            forgetAccount();
            setMessage("Vos informations sont enregistrées.");
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Prénom
          <input autoComplete="given-name" maxLength={60} value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
        </label>
        <label>
          Nom
          <input autoComplete="family-name" maxLength={60} value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
        </label>
        <label>
          Téléphone
          <input type="tel" inputMode="tel" autoComplete="tel" maxLength={25} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </label>
        <label>
          E-mail
          <input type="email" value={email} readOnly aria-readonly="true" />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="form-ok" role="status">
            {message}
          </p>
        )}
        <button className="button primary" disabled={busy || !dirty} aria-busy={busy}>
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
      </form>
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
