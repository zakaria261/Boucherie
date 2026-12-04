"use client";
// Écran « Aujourd'hui » : le cockpit du boucher. En un coup d'œil, ce qui
// compte maintenant, la charge de la journée, l'argent et ce qu'il faut sortir
// de la chambre froide. Les calculs sont dans lib/today.ts (testés).
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Bell,
  CalendarX,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  Package,
  PackageCheck,
  PackageOpen,
  Phone,
  Plus,
  Tag,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import type { Order, PickupSettings, Product } from "@/lib/types";
import { potential, type SiteSummary } from "@/lib/analytics";
import { addDays, formatStock, formatTime, formatWeight, longDate, money, parisNow } from "@/lib/shop";
import { dayStats, focus, greeting, pickList, rush, trend, isRequest, type Focus, type PickLine } from "@/lib/today";
import { openStatus } from "@/components/site/hours";
import { PUSH } from "./ui";
import { haptic } from "./api";
import { useOrders } from "./shell";
import { lineParts, shortDay } from "./order-utils";
import { customerName, useOrderActions, type OrderIntent } from "./order-actions";
import { Delta, LiveDot, percent, useLive } from "./stats";

/** Rafraîchit l'écran toutes les 30 secondes : comptes à rebours, rush, état de la boutique. */
function useClock(ms = 30000) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return parisNow();
}

const duration = (minutes: number) => {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}`;
};
const capital = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

export function Today({
  lowStock,
  checklist,
  pushReady,
  quotesPending,
  pickup,
  site,
}: {
  lowStock: Product[];
  checklist: { label: string; href: string }[];
  pushReady: boolean;
  quotesPending: number;
  pickup: PickupSettings;
  /** Résumé du site et de la boutique (propriétaire uniquement). */
  site: SiteSummary | null;
}) {
  const { orders: saved } = useOrders();
  const actions = useOrderActions();
  const orders = actions.effective(saved);
  const now = useClock();
  const today = now.date;
  const requests = orders.filter((o) => isRequest(o) && o.status !== "Annulée").sort((a, b) =>
    `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`),
  );
  const closedConflicts = orders.filter(
    (o) => o.status !== "Retirée" && o.status !== "Annulée" && pickup.closed.includes(o.date),
  );
  const shop = openStatus(pickup);
  const peak = rush(orders, now);
  const amounts = useAmounts();

  return (
    <>
      <header className="today-head">
        <div>
          <p className="today-date" suppressHydrationWarning>
            {capital(longDate(today))}
          </p>
          <h1 suppressHydrationWarning>{greeting(now)}</h1>
          <p className="today-status" suppressHydrationWarning>
            <span className={`today-dot ${shop.open ? "open" : ""}`} aria-hidden="true" />
            {shop.label}
            {peak && (
              <span className="today-rush">
                {" "}
                · Rush {peak.hour}h–{peak.hour + 1}h ({peak.count} retraits)
              </span>
            )}
          </p>
        </div>
        <Link transitionTypes={PUSH} href="/admin/commandes/nouvelle" className="orders-new" aria-label="Nouvelle commande">
          <Plus size={22} strokeWidth={2.4} aria-hidden="true" />
        </Link>
      </header>

      <div className="content today-content">
        <NowCard focus={focus(orders, now)} orders={orders} today={today} actions={actions} />
        {requests.length > 0 && <Requests requests={requests} actions={actions} />}
        <Bento orders={orders} today={today} amounts={amounts} />
        <PickList orders={orders} today={today} />
        {site && <SiteCard initial={site} orders={orders} amounts={amounts} />}
        <QuickActions lowStock={lowStock.length} quotes={quotesPending} />
        <Fixes conflicts={closedConflicts} lowStock={lowStock} checklist={checklist} pushReady={pushReady} />
      </div>
      {actions.ui}
    </>
  );
}

type Actions = ReturnType<typeof useOrderActions>;

/* ——— Maintenant ——— */
const intentOf = (o: Order): { label: string; aria: string; intent: OrderIntent } | null =>
  o.status === "Acceptée"
    ? { label: "Commencer", aria: "Commencer la préparation", intent: "advance" }
    : o.status === "En préparation"
      ? { label: "Marquer prête", aria: "Marquer comme prête", intent: "advance" }
      : o.status === "Prête"
        ? { label: "Remettre au client", aria: "Remettre au client", intent: "pickup" }
        : null;

function NowCard({ focus: f, orders, today, actions }: { focus: Focus; orders: Order[]; today: string; actions: Actions }) {
  if (!f) {
    const tomorrow = orders.filter((o) => o.date === addDays(today, 1) && o.status !== "Annulée").length;
    return (
      <section className="now-card calm" aria-label="Maintenant">
        <span className="now-eyebrow">Maintenant</span>
        <p className="now-calm-title">Rien d’urgent</p>
        <p className="now-calm-text">
          {tomorrow
            ? `Demain : ${tomorrow} commande${tomorrow > 1 ? "s" : ""} à préparer.`
            : "Aucun retrait à venir pour l’instant."}
        </p>
      </section>
    );
  }
  const o = f.order;
  const action = intentOf(o);
  const leaving = actions.leaving(o.id);
  const label =
    f.kind === "late"
      ? `En retard de ${duration(f.minutes)}`
      : f.kind === "soon"
        ? `À préparer · dans ${duration(f.minutes)}`
        : f.kind === "waiting"
          ? `Client en retard de ${duration(f.minutes)}`
          : f.kind === "arriving"
            ? f.minutes <= 0
              ? "Client attendu maintenant"
              : `Client attendu dans ${duration(f.minutes)}`
            : f.minutes === null
              ? "Prochain retrait"
              : `Prochain retrait · dans ${duration(f.minutes)}`;
  const urgent = f.kind === "late" || f.kind === "waiting";
  // Anneau : temps restant sur l'heure qui vient.
  const ring = (f.kind === "soon" || f.kind === "arriving") && f.minutes > 0 ? Math.min(1, f.minutes / 60) : null;
  const lines = o.items.slice(0, 3).map(lineParts);
  return (
    <section className={`now-card ${urgent ? "urgent" : ""} ${leaving ? "leaving" : ""}`} aria-label="Maintenant">
      <Link transitionTypes={PUSH} href={`/admin/commandes/${o.id}`} className="now-link" aria-label={`Ouvrir la commande de ${customerName(o)}`}>
        <span className="now-eyebrow" suppressHydrationWarning>
          {label}
        </span>
        <span className="now-top">
          <span className="now-hour">{o.time ? formatTime(o.time) : "Heure libre"}</span>
          {o.date !== today && <span className="now-day">{shortDay(o.date)}</span>}
          {ring !== null && (
            <svg className="now-ring" viewBox="0 0 40 40" aria-hidden="true">
              <circle cx="20" cy="20" r="16" />
              <circle cx="20" cy="20" r="16" style={{ strokeDasharray: `${ring * 100.5} 100.5` }} />
            </svg>
          )}
        </span>
        <span className="now-name">{customerName(o)}</span>
        <span className="now-lines">
          {lines.map((l, i) => (
            <span key={i}>
              <b>{l.qty}</b> {l.name}
            </span>
          ))}
          {o.items.length > 3 && <span className="now-more">+ {o.items.length - 3} autres</span>}
        </span>
      </Link>
      <div className="now-actions">
        {(f.kind === "waiting" || f.kind === "late") && o.phone && (
          <a className="btn now-call" href={`tel:${o.phone.replace(/\s/g, "")}`} aria-label={`Appeler ${customerName(o)}`}>
            <Phone size={18} aria-hidden="true" /> Appeler
          </a>
        )}
        {action && (
          <button
            type="button"
            className="btn filled order-primary"
            disabled={leaving}
            aria-label={`${action.aria} : ${customerName(o)}`}
            onClick={() => void actions.act(o, action.intent)}
          >
            {action.label}
          </button>
        )}
      </div>
    </section>
  );
}

/* ——— Demandes à valider, traitées sans quitter l'accueil ——— */
function Requests({ requests, actions }: { requests: Order[]; actions: Actions }) {
  return (
    <section className="today-requests" aria-label="Demandes à valider">
      <Link href="/admin/commandes?vue=demandes" className="today-requests-head">
        <span className="today-requests-count">{requests.length}</span>
        <strong>
          {requests.length > 1 ? "Demandes à valider" : "Demande à valider"}
        </strong>
        <span className="today-requests-all">
          Tout voir <ChevronRight size={16} aria-hidden="true" />
        </span>
      </Link>
      {requests.slice(0, 2).map((o) => (
        <div key={o.id} className={`today-request ${actions.leaving(o.id) ? "leaving" : ""}`}>
          <Link transitionTypes={PUSH} href={`/admin/commandes/${o.id}`} className="today-request-text">
            <strong>{customerName(o)}</strong>
            <small>
              {shortDay(o.date)}
              {o.time ? ` · ${formatTime(o.time)}` : ""} ·{" "}
              {o.items
                .slice(0, 2)
                .map((i) => {
                  const l = lineParts(i);
                  return `${l.qty} ${l.name}`;
                })
                .join(", ")}
              {o.items.length > 2 ? "…" : ""}
            </small>
          </Link>
          <div className="today-request-actions">
            <button
              type="button"
              className="btn order-refuse"
              aria-label={`Refuser la commande : ${customerName(o)}`}
              onClick={() => void actions.act(o, "refuse")}
            >
              Refuser
            </button>
            <button
              type="button"
              className="btn filled order-primary"
              aria-label={`Accepter la commande : ${customerName(o)}`}
              onClick={() => void actions.act(o, "advance")}
            >
              Accepter
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

/* ——— Chiffres du jour ——— */
const AMOUNTS_KEY = "faubourg-montants-visibles";

/** Montants masqués par défaut (discrétion au comptoir), choix gardé sur l'appareil. */
function useAmounts() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try {
      setVisible(localStorage.getItem(AMOUNTS_KEY) === "1");
    } catch {}
  }, []);
  const toggle = () => {
    haptic();
    setVisible((v) => {
      try {
        localStorage.setItem(AMOUNTS_KEY, v ? "0" : "1");
      } catch {}
      return !v;
    });
  };
  return { visible, toggle };
}
type Amounts = ReturnType<typeof useAmounts>;

function Bento({ orders, today, amounts }: { orders: Order[]; today: string; amounts: Amounts }) {
  const stats = dayStats(orders, today);
  const change = trend(orders, today);
  const ready = orders.filter((o) => o.status === "Prête").length;
  const { visible, toggle } = amounts;
  const pct = (n: number) => (stats.total ? `${(n / stats.total) * 100}%` : "0%");
  const lastWeek = new Intl.DateTimeFormat("fr-FR", { weekday: "long" }).format(new Date(`${addDays(today, -7)}T12:00:00`));

  return (
    <div className="bento">
      <Link href={`/admin/commandes?vue=a-preparer&jour=${today}`} className="tile tile-tall" aria-label="Retraits du jour">
        <span className="tile-label">Retraits du jour</span>
        <span className="tile-big">
          {stats.prepared}
          <small>/{stats.total}</small>
        </span>
        <span className="tile-sub">prêtes</span>
        <span className="tile-bar" aria-hidden="true">
          <span className="handed" style={{ width: pct(stats.handed) }} />
          <span className="prepared" style={{ width: pct(stats.prepared - stats.handed) }} />
        </span>
        <span className="tile-foot">
          {stats.handed} remise{stats.handed > 1 ? "s" : ""}
          {stats.grams > 0 && ` · ${formatWeight(stats.grams)}`}
        </span>
      </Link>

      <div className="tile">
        <span className="tile-label">
          Commandes
          <button
            type="button"
            className="tile-eye"
            aria-pressed={visible}
            aria-label={visible ? "Masquer les montants" : "Afficher les montants"}
            onClick={toggle}
          >
            {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
          </button>
        </span>
        {/* Rien de chiffré (tout est au poids, pas encore pesé) : pas de « 0,00 € » trompeur. */}
        <span className="tile-money">
          {!visible ? "••• €" : stats.estimate > 0 || !stats.unpriced ? money(stats.estimate) : "—"}
        </span>
        <span className="tile-sub">
          {visible && stats.received > 0
            ? `${money(stats.received)} encaissés`
            : stats.estimate > 0 || !stats.unpriced
              ? "estimé ce jour"
              : "prix après pesée"}
        </span>
        {(change !== null || stats.unpriced > 0) && (
          <span className="tile-foot">
            {change !== null && visible && (
              <span className={`tile-trend ${change >= 0 ? "up" : "down"}`}>
                {change >= 0 ? <TrendingUp size={14} aria-hidden="true" /> : <TrendingDown size={14} aria-hidden="true" />}
                {change >= 0 ? "+" : ""}
                {change} % vs {lastWeek} dernier
              </span>
            )}
            {stats.unpriced > 0 && (
              <span>
                {stats.unpriced} à peser
              </span>
            )}
          </span>
        )}
      </div>

      <Link href="/admin/commandes?vue=pretes" className={`tile ${ready ? "ready" : ""}`} aria-label="Commandes à retirer">
        <span className="tile-label">À retirer</span>
        <span className="tile-big">{ready}</span>
        <span className="tile-sub">
          {ready ? `paquet${ready > 1 ? "s" : ""} prêt${ready > 1 ? "s" : ""}` : "rien en attente"}
        </span>
      </Link>
    </div>
  );
}

/* ——— Site & boutique ——— */
/** Le direct et la semaine en quatre chiffres ; le détail est dans Statistiques. */
function SiteCard({ initial, orders, amounts }: { initial: SiteSummary; orders: Order[]; amounts: Amounts }) {
  const [week, setWeek] = useState(initial);
  const live = useLive(initial, setWeek);
  // Le CA potentiel suit les commandes de l'écran (acceptations, annulations en direct).
  const pot = potential(orders);
  return (
    <Link transitionTypes={PUSH} href="/admin/statistiques" className="site-card" aria-label="Statistiques : site et boutique">
      <span className="site-card-head">
        <span className="site-card-title">Site &amp; boutique</span>
        <span className="site-card-more">
          Voir tout <ChevronRight size={16} aria-hidden="true" />
        </span>
      </span>
      <span className="site-card-grid">
        <span className="site-cell">
          <span className="site-cell-label">En ligne</span>
          <span className="site-cell-value">
            <LiveDot on={live.online > 0} />
            {live.online}
          </span>
          <span className="site-cell-sub">{live.online > 1 ? "personnes sur le site" : "personne sur le site"}</span>
        </span>
        <span className="site-cell">
          <span className="site-cell-label">CA potentiel</span>
          <span className="site-cell-value">{amounts.visible ? money(pot.total) : "••• €"}</span>
          <span className="site-cell-sub">{pot.unpriced ? `+ ${pot.unpriced} à peser` : "à encaisser"}</span>
        </span>
        <span className="site-cell">
          <span className="site-cell-label">Commandes · 7 j</span>
          <span className="site-cell-value">
            {week.orders.value}
            <Delta change={week.orders.change} />
          </span>
          <span className="site-cell-sub">vs 7 jours d’avant</span>
        </span>
        <span className="site-cell">
          <span className="site-cell-label">Conversion · 7 j</span>
          <span className="site-cell-value">
            {week.conversion.value === null ? "—" : percent(week.conversion.value)}
          </span>
          <span className="site-cell-sub">
            {week.measuredSince ? `${week.visitors.value} visiteur${week.visitors.value > 1 ? "s" : ""}` : "mesure en cours"}
          </span>
        </span>
      </span>
    </Link>
  );
}

/* ——— À sortir de la chambre froide ——— */
function quantity(l: PickLine) {
  const parts = [l.grams ? formatWeight(l.grams) : "", l.pieces ? `${l.pieces} ×` : ""].filter(Boolean);
  return parts.join(" + ");
}

function PickList({ orders, today }: { orders: Order[]; today: string }) {
  const [day, setDay] = useState<"today" | "tomorrow">("today");
  const [all, setAll] = useState(false);
  const date = day === "today" ? today : addDays(today, 1);
  const { lines, pending } = pickList(orders, date);
  const shown = all ? lines : lines.slice(0, 4);
  return (
    <section className="pick" aria-labelledby="pick-title">
      <div className="pick-head">
        <h2 id="pick-title">À sortir</h2>
        <div className="pick-switch" role="group" aria-label="Jour à préparer">
          {(
            [
              ["today", "Aujourd’hui"],
              ["tomorrow", "Demain"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={day === value}
              onClick={() => {
                haptic();
                setDay(value);
                setAll(false);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {lines.length ? (
        <ul className="pick-list">
          {shown.map((l) => {
            const done = l.done === l.orders;
            return (
              <li key={l.key} className={done ? "done" : ""}>
                <b>{quantity(l)}</b>
                <span className="pick-name">{l.name}</span>
                <span className="pick-progress" aria-label={`${l.done} sur ${l.orders} commande${l.orders > 1 ? "s" : ""} prête${l.done > 1 ? "s" : ""}`}>
                  {done ? (
                    <Check size={18} strokeWidth={2.6} aria-hidden="true" />
                  ) : (
                    <>
                      <span className="pick-bar" aria-hidden="true">
                        <span style={{ width: `${(l.done / l.orders) * 100}%` }} />
                      </span>
                      {l.done}/{l.orders}
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="pick-empty">{day === "today" ? "Rien à sortir aujourd’hui." : "Rien de prévu pour demain."}</p>
      )}
      {(lines.length > 4 || pending > 0) && (
        <div className="pick-foot">
          {pending > 0 && (
            <span>
              + {pending} demande{pending > 1 ? "s" : ""} à valider, non comptée{pending > 1 ? "s" : ""}
            </span>
          )}
          {lines.length > 4 && (
            <button type="button" className="link-text" onClick={() => setAll(!all)}>
              {all ? "Réduire" : `Voir tout (${lines.length})`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/* ——— Raccourcis ——— */
function QuickActions({ lowStock, quotes }: { lowStock: number; quotes: number }) {
  const items: { href: string; label: string; icon: ReactNode; badge?: number }[] = [
    { href: "/admin/commandes/nouvelle", label: "Commande téléphone", icon: <Phone size={22} /> },
    { href: "/admin/publications/offres", label: "Offre du jour", icon: <Tag size={22} /> },
    { href: "/admin/stock", label: "Stock", icon: <Package size={22} />, badge: lowStock },
    quotes > 0
      ? { href: "/admin/devis", label: "Devis", icon: <FileText size={22} />, badge: quotes }
      : { href: "/admin/fiches-clients", label: "Clients", icon: <Users size={22} /> },
  ];
  return (
    <nav className="quick" aria-label="Raccourcis">
      {items.map((i) => (
        <Link key={i.href} transitionTypes={PUSH} href={i.href} className="quick-item">
          <span className="quick-icon" aria-hidden="true">
            {i.icon}
            {!!i.badge && <span className="quick-badge">{i.badge}</span>}
          </span>
          <span>{i.label}</span>
        </Link>
      ))}
    </nav>
  );
}

/* ——— À régler (seulement s'il y a quelque chose) ——— */
function Fixes({
  conflicts,
  lowStock,
  checklist,
  pushReady,
}: {
  conflicts: Order[];
  lowStock: Product[];
  checklist: { label: string; href: string }[];
  pushReady: boolean;
}) {
  const rows: ReactNode[] = [];
  if (conflicts.length)
    rows.push(
      <FixRow
        key="fermeture"
        href="/admin/plus/retraits"
        tone="red"
        icon={<CalendarX size={17} />}
        label={`${conflicts.length} commande${conflicts.length > 1 ? "s" : ""} un jour de fermeture`}
        detail="Prévenez les clients ou rouvrez ce jour"
      />,
    );
  for (const p of lowStock.slice(0, 3))
    rows.push(
      <FixRow
        key={p.id}
        href="/admin/stock"
        tone="orange"
        icon={<PackageOpen size={17} />}
        label={p.name}
        detail={p.stock ? `Reste ${formatStock(p.unit, p.stock)}` : "Épuisé"}
      />,
    );
  if (lowStock.length > 3)
    rows.push(
      <FixRow key="stock" href="/admin/stock" tone="orange" icon={<PackageCheck size={17} />} label={`${lowStock.length - 3} autres produits à surveiller`} />,
    );
  for (const c of checklist)
    rows.push(<FixRow key={c.label} href={c.href} tone="yellow" icon={<AlertTriangle size={17} />} label={c.label} />);
  if (!pushReady)
    rows.push(
      <FixRow
        key="push"
        href="/admin/plus/notifications"
        tone="blue"
        icon={<Bell size={17} />}
        label="Activer les notifications"
        detail="Être prévenu à chaque nouvelle commande"
      />,
    );
  if (!rows.length) return null;
  return (
    <section className="stack" aria-labelledby="fixes-title">
      <h2 id="fixes-title" className="section-title">
        À régler
      </h2>
      <div className="group-body">{rows}</div>
    </section>
  );
}

function FixRow({ href, tone, icon, label, detail }: { href: string; tone: string; icon: ReactNode; label: string; detail?: string }) {
  return (
    <Link transitionTypes={PUSH} href={href} className="row">
      <span className={`row-icon tone-${tone}`}>{icon}</span>
      <span className="row-text">
        <span className="row-label">{label}</span>
        {detail && <span className="row-detail">{detail}</span>}
      </span>
      <ChevronRight className="row-chevron" size={18} aria-hidden="true" />
    </Link>
  );
}

/** Chargement : la forme de l'écran, sans sauter. */
export function TodaySkeleton() {
  return (
    <div className="today-skeleton" aria-hidden="true">
      <span className="skeleton short" />
      <span className="skeleton skeleton-title" />
      <span className="skeleton today-skeleton-now" />
      <div className="today-skeleton-bento">
        <span className="skeleton" />
        <span className="skeleton" />
        <span className="skeleton" />
      </div>
      <span className="skeleton today-skeleton-pick" />
    </div>
  );
}
