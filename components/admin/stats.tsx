"use client";
// Écran « Statistiques » : la boutique et le site en chiffres simples, comme
// sur les apps de commerçant (Wix Owner, Shopify). Les quatre périodes sont
// calculées par le serveur (lib/analytics.ts) : changer de période est instantané.
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import {
  contactKinds,
  contactLabels,
  periods,
  type Live,
  type Period,
  type Potential,
  type Range,
  type SiteSummary,
  type Statistics,
} from "@/lib/analytics";
import { formatWeight, money } from "@/lib/shop";
import { NavHeader, PUSH } from "./ui";
import { api, haptic } from "./api";

/* ——— Formats ——— */
const number = new Intl.NumberFormat("fr-FR");
const decimal = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dayMonth = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const dayMonthLong = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
const asDate = (day: string) => new Date(`${day}T12:00:00Z`);
const span = (a: string, b: string) => (a === b ? dayMonth.format(asDate(a)) : `${dayMonth.format(asDate(a))} – ${dayMonth.format(asDate(b))}`);
export const percent = (value: number) => `${decimal.format(value)} %`;
const plural = (n: number, one: string, many = `${one}s`) => `${number.format(n)} ${n > 1 ? many : one}`;

function caption(range: Range) {
  if (range.cutoff !== null) {
    const h = Math.floor(range.cutoff / 60);
    const m = String(range.cutoff % 60).padStart(2, "0");
    return `Jusqu’à ${h}h${m} · comparé à hier à la même heure`;
  }
  return `${span(range.start, range.end)} · comparé au ${span(range.prevStart, range.prevEnd)}`;
}

/* ——— Petites pièces ——— */
/** Badge d'évolution : vert si c'est une bonne nouvelle, rouge doux sinon. */
export function Delta({ change, unit = "%", invert = false }: { change: number | null; unit?: "%" | "pt"; invert?: boolean }) {
  if (change === null) return null;
  const good = invert ? change < 0 : change > 0;
  const tone = change === 0 ? "flat" : good ? "up" : "down";
  const text = `${change > 0 ? "+" : change < 0 ? "−" : ""}${unit === "pt" ? decimal.format(Math.abs(change)) : number.format(Math.abs(change))} ${unit}`;
  return (
    <span className={`delta ${tone}`} aria-label={`${change >= 0 ? "En hausse" : "En baisse"} de ${text.replace(/^[+−]/, "")} par rapport à la période précédente`}>
      {text}
    </span>
  );
}

/** Mini-courbe de tendance (décorative : le chiffre est écrit à côté). */
export function Spark({ values }: { values: number[] }) {
  const points = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
  const max = Math.max(...points, 1);
  const step = 100 / (points.length - 1);
  const coords = points.map((v, i) => `${(i * step).toFixed(2)},${(30 - (v / max) * 26).toFixed(2)}`);
  const empty = points.every((v) => v === 0);
  return (
    <svg className={`spark ${empty ? "empty" : ""}`} viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      {!empty && <polygon points={`0,32 ${coords.join(" ")} 100,32`} />}
      <polyline points={coords.join(" ")} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function StatRow({
  label,
  value,
  delta,
  sub,
  series,
}: {
  label: string;
  value: ReactNode;
  delta?: ReactNode;
  sub?: ReactNode;
  series?: number[];
}) {
  return (
    <li className="stat-row">
      <div className="stat-text">
        <span className="stat-label">{label}</span>
        <span className="stat-value">
          <strong>{value}</strong>
          {delta}
        </span>
        {sub && <span className="stat-sub">{sub}</span>}
      </div>
      {series && <Spark values={series} />}
    </li>
  );
}

function StatGroup({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="stat-group" aria-label={title}>
      <h2 className="group-title">{title}</h2>
      <ul className="stat-list">{children}</ul>
      {footer && <p className="group-footer">{footer}</p>}
    </section>
  );
}

/** Le direct, rafraîchi toutes les 30 secondes tant que l'écran est affiché. */
export function useLive<T extends { live: Live }>(initial: T, onUpdate?: (summary: SiteSummary) => void) {
  const [live, setLive] = useState(initial.live);
  useEffect(() => {
    let stop = false;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      api<SiteSummary>("/api/admin/statistiques")
        .then((summary) => {
          if (stop) return;
          setLive(summary.live);
          onUpdate?.(summary);
        })
        .catch(() => {});
    };
    const timer = setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stop = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
    // onUpdate est stable pour l'appelant (setState).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return live;
}

export function LiveDot({ on }: { on: boolean }) {
  return <span className={`live-dot ${on ? "on" : ""}`} aria-hidden="true" />;
}

/* ——— Écran ——— */
export function StatsScreen({ initial }: { initial: Statistics }) {
  const [period, setPeriod] = useState<Period>("7j");
  const live = useLive(initial);
  const report = initial.reports[period];
  const measured = initial.measuredSince !== null;

  const choose = (p: Period) => {
    if (p === period) return;
    haptic();
    setPeriod(p);
  };

  return (
    <>
      <NavHeader title="Statistiques" back={{ href: "/admin", label: "Aujourd’hui" }} />
      <div className="content stats-content">
        <LiveCard live={live} />
        <PotentialCard potential={initial.potential} live={live} />

        <div className="stats-bar">
          <div className="stats-periods" role="group" aria-label="Période">
            {periods.map((p) => (
              <button key={p.id} type="button" aria-pressed={p.id === period} onClick={() => choose(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
          <p className="stats-caption" suppressHydrationWarning>
            {caption(report.range)}
          </p>
        </div>

        <StatGroup title="Ventes">
          <StatRow
            label="Commandes passées"
            value={number.format(report.orders.value)}
            delta={<Delta change={report.orders.change} />}
            sub={report.orders.value ? `par ${plural(report.orders.customers, "client")}` : "Aucune commande sur la période"}
            series={report.orders.series}
          />
          <StatRow
            label="Panier moyen"
            value={report.basket.priced ? money(report.basket.value) : "—"}
            delta={<Delta change={report.basket.change} />}
            sub={
              report.basket.priced
                ? `sur ${plural(report.basket.priced, "commande chiffrée", "commandes chiffrées")}`
                : "Aucune commande chiffrée"
            }
            series={report.basket.series}
          />
          {report.top.length > 0 && (
            <li className="stat-row stat-top">
              <div className="stat-text">
                <span className="stat-label">Les plus commandés</span>
                <ol>
                  {report.top.map((t) => (
                    <li key={t.name}>
                      <strong>{t.name}</strong>
                      <span>
                        {plural(t.orders, "commande")}
                        {t.grams > 0 && ` · ${formatWeight(t.grams)}`}
                        {t.grams === 0 && t.pieces > 0 && ` · ${plural(t.pieces, "pièce")}`}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            </li>
          )}
        </StatGroup>

        <StatGroup
          title="Site"
          footer={
            measured
              ? `Visites comptées depuis le ${dayMonthLong.format(asDate(initial.measuredSince!))}, de façon anonyme. Ni l’équipe ni les robots ne sont comptés.`
              : undefined
          }
        >
          {measured ? (
            <>
              <StatRow
                label="Visiteurs"
                value={number.format(report.visitors.value)}
                delta={<Delta change={report.visitors.change} />}
                sub="Une personne compte une fois par jour"
                series={report.visitors.series}
              />
              <StatRow
                label="Taux de conversion"
                value={report.conversion.value === null ? "—" : percent(report.conversion.value)}
                delta={<Delta change={report.conversion.change} unit="pt" />}
                sub="Visiteurs qui passent commande sur le site"
                series={report.conversion.series}
              />
              <StatRow
                label="Paniers abandonnés"
                value={number.format(report.abandoned.count)}
                sub={
                  report.abandoned.count
                    ? `${money(report.abandoned.value)} laissés dans les paniers, sans commande`
                    : "Aucun panier laissé sans commande"
                }
              />
            </>
          ) : (
            <li className="stat-row stat-empty">
              <p>
                La mesure des visites vient de démarrer. Les premiers chiffres apparaîtront ici dès les premières
                visites sur le site.
              </p>
            </li>
          )}
        </StatGroup>

        {measured && (
          <StatGroup title="Contacts depuis le site">
            <StatRow
              label="Clics de contact"
              value={number.format(report.contacts.value)}
              delta={<Delta change={report.contacts.change} />}
              sub={
                report.contacts.value
                  ? contactKinds
                      .filter((k) => report.contacts.byKind[k])
                      .map((k) => `${contactLabels[k]} ${report.contacts.byKind[k]}`)
                      .join(" · ")
                  : "Appels, itinéraires, WhatsApp, e-mails et réseaux"
              }
              series={report.contacts.series}
            />
          </StatGroup>
        )}

        {measured && report.sources.length > 0 && (
          <StatGroup title="D’où viennent les visiteurs">
            {report.sources.slice(0, 6).map((s) => {
              const share = Math.round((s.count / report.visitors.value) * 100);
              return (
                <li key={s.source} className="stat-row stat-source">
                  <span className="stat-source-name">{s.source}</span>
                  <span className="stat-source-bar" aria-hidden="true">
                    <span style={{ width: `${Math.max(4, share)}%` }} />
                  </span>
                  <span className="stat-source-value">
                    {number.format(s.count)} <small>{share} %</small>
                  </span>
                </li>
              );
            })}
          </StatGroup>
        )}

        <StatGroup title="Clients">
          <StatRow
            label="Nouveaux clients"
            value={number.format(report.customers.value)}
            delta={<Delta change={report.customers.change} />}
            sub={`${plural(report.customers.total, "client")} au total · fiche créée à la première commande`}
            series={report.customers.series}
          />
        </StatGroup>
        <Link transitionTypes={PUSH} href="/admin/fiches-clients" className="stats-more">
          Voir les fiches clients <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </>
  );
}

function LiveCard({ live }: { live: Live }) {
  return (
    <section className="live-card" aria-label="En direct">
      <span className="live-eyebrow">
        <LiveDot on={live.online > 0} /> En direct
      </span>
      <strong className="live-count">
        {live.online ? `${plural(live.online, "personne")} sur le site` : "Personne sur le site en ce moment"}
      </strong>
      <span className="live-sub">
        {live.carts
          ? `${plural(live.carts, "panier")} en cours · ${money(live.cartValue)}`
          : "Aucun panier en cours"}
      </span>
    </section>
  );
}

function PotentialCard({ potential, live }: { potential: Potential; live: Live }) {
  return (
    <section className="potential-card" aria-label="CA potentiel">
      <span className="tile-label">CA potentiel</span>
      <strong className="potential-total">{money(potential.total)}</strong>
      <span className="potential-sub">Commandes pas encore remises ni encaissées</span>
      <dl className="potential-split">
        <div>
          <dt>À valider</dt>
          <dd>{money(potential.requests)}</dd>
        </div>
        <div>
          <dt>Acceptées</dt>
          <dd>{money(potential.accepted)}</dd>
        </div>
      </dl>
      {(potential.unpriced > 0 || live.carts > 0) && (
        <p className="potential-note">
          {potential.unpriced > 0 && `+ ${plural(potential.unpriced, "commande")} au poids, prix après pesée`}
          {potential.unpriced > 0 && live.carts > 0 && <br />}
          {live.carts > 0 &&
            `+ ${money(live.cartValue)} dans ${plural(live.carts, "panier")} en cours sur le site (non compté)`}
        </p>
      )}
    </section>
  );
}

export function StatsSkeleton() {
  return (
    <>
      <NavHeader title="Statistiques" back={{ href: "/admin", label: "Aujourd’hui" }} />
      <div className="content stats-content" aria-busy="true" aria-label="Chargement des statistiques">
        <span className="skeleton stats-skeleton" style={{ height: 96 }} />
        <span className="skeleton stats-skeleton" style={{ height: 170 }} />
        <span className="skeleton stats-skeleton" style={{ height: 40 }} />
        <span className="skeleton stats-skeleton" style={{ height: 280 }} />
      </div>
    </>
  );
}
