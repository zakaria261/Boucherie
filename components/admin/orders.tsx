"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  CalendarDays,
  Check,
  CircleAlert,
  CircleHelp,
  ClipboardCheck,
  History,
  Inbox,
  PackageCheck,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { addDays, parisNow } from "@/lib/shop";
import { origins, type Order, type OrderOrigin } from "@/lib/types";
import {
  Empty,
  NavHeader,
  PUSH,
  Sheet,
  Toggle,
  useHud,
  useScreenState,
} from "./ui";
import { api, haptic } from "./api";
import { useOrders } from "./shell";
import {
  byPickup,
  dayName,
  isRequest,
  OrderCard,
  overdue,
} from "./order-utils";

/**
 * Trois étapes de travail, un historique à part. La recherche traverse
 * toutes les étapes pour retrouver un client sans connaître son statut.
 */
type View = "demandes" | "a-preparer" | "pretes" | "terminees";
const views: Record<
  View,
  { label: string; hint: string; test: (o: Order) => boolean; empty: string }
> = {
  demandes: {
    label: "À valider",
    hint: "Vérifiez les articles et le retrait demandé, puis acceptez la commande.",
    test: isRequest,
    empty: "Les nouvelles demandes du site apparaîtront ici automatiquement.",
  },
  "a-preparer": {
    label: "À préparer",
    hint: "Cochez les articles dans la fiche. Une fois tout emballé, appuyez sur « C’est prêt ».",
    test: (o) => o.status === "Acceptée" || o.status === "En préparation",
    empty:
      "Les commandes que vous acceptez arrivent ici, avec celles saisies à la boutique.",
  },
  pretes: {
    label: "À retirer",
    hint: "Quand le client arrive, ouvrez sa commande pour confirmer le montant encaissé et le retrait.",
    test: (o) => o.status === "Prête",
    empty: "Les commandes emballées et marquées comme prêtes apparaîtront ici.",
  },
  terminees: {
    label: "Historique",
    hint: "Commandes retirées ou annulées, les plus récentes d’abord.",
    test: (o) => o.status === "Retirée" || o.status === "Annulée",
    empty: "Aucune commande terminée pour l’instant.",
  },
};
// Adresses des raccourcis (écran Aujourd'hui, anciennes versions).
const aliases: Record<string, View> = {
  nouvelles: "demandes",
  "en-cours": "a-preparer",
  toutes: "a-preparer",
};

type Filters = {
  day: string;
  kind: "" | "particulier" | "pro";
  origin: OrderOrigin | "";
  lateOnly: boolean;
};
const noFilters: Filters = { day: "", kind: "", origin: "", lateOnly: false };
const steps = [
  {
    value: "demandes",
    icon: ClipboardCheck,
    detail: "Je vérifie la demande",
    empty: "Aucune commande à valider",
  },
  {
    value: "a-preparer",
    icon: ShoppingBag,
    detail: "Je prépare les articles",
    empty: "Rien à préparer",
  },
  {
    value: "pretes",
    icon: PackageCheck,
    detail: "Je remets au client",
    empty: "Aucune commande à retirer",
  },
] as const;

export function OrdersScreen({ owner = false }: { owner?: boolean }) {
  const { orders, remove } = useOrders();
  const params = useSearchParams();
  const query = params.toString();
  const [storedView, setView] = useScreenState<View>("orders-tab", "demandes");
  const view: View = storedView in views ? storedView : "demandes";
  const [search, setSearch] = useScreenState("orders-search", "");
  const [filters, setFilters] = useScreenState<Filters>(
    "orders-filters",
    noFilters,
  );
  const [filtering, setFiltering] = useState(false);
  const [helping, setHelping] = useState(false);

  // Mode « Sélectionner » (propriétaire) : faire le ménage en quelques appuis.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const { hud, show } = useHud(4500);

  function changeView(next: View) {
    setView(next);
    setSearch("");
    setSelected([]);
    haptic();
  }

  useEffect(() => {
    const queryParams = new URLSearchParams(query);
    const v = queryParams.get("vue");
    const next = v ? aliases[v] || v : null;
    if (next && next in views) {
      setView(next as View);
      setSearch("");
      setFilters(noFilters);
    }
    const patch: Partial<Filters> = {};
    const o = queryParams.get("origine");
    if (o && o in origins) patch.origin = o as OrderOrigin;
    if (queryParams.get("retard") === "1") patch.lateOnly = true;
    const jour = queryParams.get("jour");
    if (jour && /^\d{4}-\d{2}-\d{2}$/.test(jour)) patch.day = jour;
    if (Object.keys(patch).length) setFilters({ ...noFilters, ...patch });
  }, [query, setView, setFilters, setSearch]);

  const today = parisNow().date;
  const q = search.trim().toLowerCase().replace(/^#/, "");
  const matches = (o: Order) =>
    (!filters.day || o.date === filters.day) &&
    (!filters.kind || o.customerType === filters.kind) &&
    (!filters.origin || o.origin === filters.origin) &&
    (!filters.lateOnly || overdue(o)) &&
    (!q ||
      o.id.toLowerCase().includes(q) ||
      o.name.toLowerCase().includes(q) ||
      (o.pro?.company || "").toLowerCase().includes(q) ||
      (q.replace(/\D/g, "").length >= 3 &&
        o.phone.replace(/\D/g, "").includes(q.replace(/\D/g, ""))));
  const count = (v: View) =>
    orders.filter(views[v].test).filter(matches).length;
  const list = orders.filter((o) => q || views[view].test(o)).filter(matches);
  const hasFilters = Object.values(filters).some(Boolean);
  const allSelected =
    list.length > 0 && list.every((o) => selected.includes(o.id));

  // Une sélection ne doit jamais survivre à un changement de recherche ou de filtre.
  useEffect(() => {
    setSelected([]);
  }, [search, filters]);

  // Sections : d'abord ce qui est en retard, puis aujourd'hui, demain, la suite.
  const sections = (() => {
    if (view === "terminees" && !q) {
      const done = [...list].sort((a, b) => -byPickup(a, b));
      const groups = new Map<string, Order[]>();
      for (const o of done)
        groups.set(o.date, [...(groups.get(o.date) || []), o]);
      return [...groups].map(([date, items]) => ({
        key: date,
        title: dayName(date),
        late: false,
        items,
      }));
    }
    const late = list.filter((o) => overdue(o)).sort(byPickup);
    const rest = list.filter((o) => !overdue(o)).sort(byPickup);
    const groups = new Map<string, Order[]>();
    for (const o of rest)
      groups.set(o.date, [...(groups.get(o.date) || []), o]);
    return [
      ...(late.length
        ? [{ key: "retard", title: "En retard", late: true, items: late }]
        : []),
      ...[...groups].map(([date, items]) => ({
        key: date,
        title: dayName(date),
        late: false,
        items,
      })),
    ];
  })();

  const active = (Object.keys(filters) as (keyof Filters)[]).filter(
    (k) => filters[k],
  );
  const extraFilters = [filters.kind, filters.origin, filters.lateOnly].filter(
    Boolean,
  ).length;
  const filterLabels = [
    filters.day && dayName(filters.day),
    filters.kind &&
      (filters.kind === "pro" ? "Professionnels" : "Particuliers"),
    filters.origin && origins[filters.origin],
    filters.lateOnly && "En retard",
  ].filter(Boolean) as string[];

  const toggle = (id: string) => {
    haptic();
    setSelected((s) =>
      s.includes(id) ? s.filter((x) => x !== id) : [...s, id],
    );
  };
  const stopSelecting = () => {
    setSelecting(false);
    setSelected([]);
  };
  async function destroy() {
    setDeleting(true);
    setDeleteError("");
    try {
      const { removed } = await api<{ removed: string[] }>(
        "/api/admin/orders/supprimer",
        "POST",
        { ids: selected },
      );
      remove(removed);
      setConfirming(false);
      stopSelecting();
      show(
        `${removed.length} commande${removed.length > 1 ? "s" : ""} supprimée${removed.length > 1 ? "s" : ""}`,
      );
    } catch (e) {
      setDeleteError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  const presentOrigins = [...new Set(orders.map((o) => o.origin))].filter(
    (o) => o !== "pro",
  );
  const upcomingDays = [
    ...new Set(orders.filter((o) => o.date >= today).map((o) => o.date)),
  ]
    .sort()
    .slice(0, 8);
  const step = steps.find((s) => s.value === view);
  const FocusIcon = q ? Search : step?.icon || History;
  const nextView = steps.find((s) => s.value !== view && count(s.value) > 0);
  const customDate =
    !!filters.day && filters.day !== today && filters.day !== addDays(today, 1);

  return (
    <>
      <NavHeader
        title="Commandes"
        subtitle="Accepter, préparer, remettre au client."
        actions={
          selecting ? (
            <button
              type="button"
              className="nav-text strong"
              onClick={stopSelecting}
            >
              Terminer
            </button>
          ) : (
            <button
              type="button"
              className="nav-text orders-help-button"
              onClick={() => setHelping(true)}
            >
              <CircleHelp size={18} aria-hidden="true" /> <span>Aide</span>
            </button>
          )
        }
      />
      <div className="content orders-workspace">
        <div className="orders-topline">
          <Link
            transitionTypes={PUSH}
            href="/admin/commandes/nouvelle"
            className="orders-add"
          >
            <Plus size={22} aria-hidden="true" />
            <span>
              <strong>Ajouter une commande</strong>
              <small>Téléphone, comptoir, WhatsApp…</small>
            </span>
          </Link>
          <div className="orders-utilities">
            <button
              type="button"
              className="orders-history"
              aria-pressed={view === "terminees" && !q}
              onClick={() => changeView("terminees")}
            >
              <History size={18} aria-hidden="true" /> Historique
            </button>
            {owner && !selecting && (
              <button
                type="button"
                className="orders-select"
                onClick={() => setSelecting(true)}
              >
                Sélectionner
              </button>
            )}
          </div>
        </div>

        <div
          className="orders-steps"
          role="tablist"
          aria-label="Étapes des commandes"
        >
          {steps.map(({ value, icon: Icon, detail }, index) => (
            <button
              key={value}
              id={`orders-tab-${value}`}
              type="button"
              role="tab"
              aria-selected={!q && view === value}
              aria-controls="orders-list"
              tabIndex={
                (!q && view === value) ||
                ((q || view === "terminees") && index === 0)
                  ? 0
                  : -1
              }
              className={`orders-step step-${value}`}
              onClick={() => changeView(value)}
              onKeyDown={(e) => {
                const next =
                  e.key === "ArrowRight"
                    ? (index + 1) % steps.length
                    : e.key === "ArrowLeft"
                      ? (index + steps.length - 1) % steps.length
                      : e.key === "Home"
                        ? 0
                        : e.key === "End"
                          ? steps.length - 1
                          : -1;
                if (next < 0) return;
                e.preventDefault();
                changeView(steps[next].value);
                document
                  .getElementById(`orders-tab-${steps[next].value}`)
                  ?.focus();
              }}
            >
              <span className="orders-step-top">
                <Icon size={21} aria-hidden="true" />
                <strong>{count(value)}</strong>
              </span>
              <span className="orders-step-label">{views[value].label}</span>
              <small>{detail}</small>
            </button>
          ))}
        </div>

        <div className="orders-controls">
          <div className="orders-search-row">
            <div className="search-bar">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                enterKeyHint="search"
                placeholder="Nom, n° de commande, téléphone…"
                aria-label="Rechercher une commande"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  aria-label="Effacer"
                  onClick={() => setSearch("")}
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <button
              type="button"
              className={`filter-button ${extraFilters ? "on" : ""}`}
              onClick={() => setFiltering(true)}
              aria-label={
                active.length
                  ? `Filtres : ${filterLabels.join(", ")}`
                  : "Filtrer"
              }
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              Filtres{extraFilters ? ` (${extraFilters})` : ""}
            </button>
          </div>
          <div
            className="orders-days"
            role="group"
            aria-label="Jour de retrait"
          >
            {[
              ["", "Tous les jours"],
              [today, "Aujourd’hui"],
              [addDays(today, 1), "Demain"],
            ].map(([day, label]) => (
              <button
                type="button"
                key={label}
                aria-pressed={filters.day === day}
                onClick={() => setFilters({ ...filters, day })}
              >
                <span className={day === "" ? "orders-all-days" : undefined}>
                  {label}
                </span>
                {day === "" && (
                  <span className="orders-all-short" aria-hidden="true">
                    Tous
                  </span>
                )}
              </button>
            ))}
            <label className={`orders-date ${customDate ? "on" : ""}`}>
              <CalendarDays size={17} aria-hidden="true" />
              <span>
                {customDate ? (
                  new Intl.DateTimeFormat("fr-FR", {
                    day: "numeric",
                    month: "short",
                  }).format(new Date(`${filters.day}T12:00:00`))
                ) : (
                  <>
                    <span className="orders-date-long">Choisir une date</span>
                    <span className="orders-date-short">Date</span>
                  </>
                )}
              </span>
              <input
                type="date"
                aria-label="Choisir un jour de retrait"
                value={filters.day}
                onChange={(e) =>
                  setFilters({ ...filters, day: e.target.value })
                }
              />
            </label>
          </div>
          {extraFilters > 0 && (
            <div className="filter-summary">
              <span>{filterLabels.join(" · ")}</span>
              <button
                type="button"
                className="link-text"
                onClick={() => setFilters(noFilters)}
              >
                Effacer les filtres
              </button>
            </div>
          )}
        </div>

        {selecting && (
          <p className="orders-selection-note" role="status">
            {selected.length
              ? `${selected.length} commande${selected.length > 1 ? "s" : ""} sélectionnée${selected.length > 1 ? "s" : ""}`
              : "Touchez les commandes à sélectionner."}{" "}
            La suppression est définitive.
          </p>
        )}

        <section
          id="orders-list"
          className="orders-results"
          role={step && !q ? "tabpanel" : "region"}
          aria-labelledby={
            step && !q ? `orders-tab-${view}` : "orders-view-title"
          }
        >
          <div className={`orders-focus ${q ? "is-search" : `focus-${view}`}`}>
            <span className="orders-focus-icon">
              <FocusIcon size={23} aria-hidden="true" />
            </span>
            <div>
              <h2 id="orders-view-title">
                {q
                  ? "Résultats de recherche"
                  : view === "terminees"
                    ? "Commandes terminées"
                    : views[view].label}
              </h2>
              <p>
                {q
                  ? "Toutes les étapes, y compris les commandes terminées. Les filtres de retrait restent appliqués."
                  : views[view].hint}
              </p>
            </div>
            <span className="orders-result-count" role="status">
              {list.length} commande{list.length > 1 ? "s" : ""}
            </span>
          </div>

          {sections.length ? (
            sections.map((section) => (
              <section
                key={section.key}
                className={`stack ${section.late ? "late-section" : ""}`}
                aria-label={section.title}
              >
                <h3 className="section-title">
                  {section.late && <CircleAlert size={20} aria-hidden="true" />}
                  {section.title} <span>{section.items.length}</span>
                </h3>
                {section.late && (
                  <p className="section-help">
                    {view === "demandes"
                      ? "Retrait déjà passé : acceptez la commande en accord avec le client, ou annulez-la."
                      : view === "pretes"
                        ? "Le retrait prévu est dépassé. Contactez le client pour faire le point."
                        : "Le retrait prévu est dépassé. Vérifiez la préparation et contactez le client."}
                  </p>
                )}
                <div className="order-grid">
                  {section.items.map((o) => (
                    <OrderCard
                      key={o.id}
                      order={o}
                      showDay={view === "terminees" || !!q}
                      workspace
                      onStatusChange={(next) =>
                        show(
                          next.status === "Acceptée"
                            ? "Commande acceptée · retrouvez-la dans À préparer"
                            : next.status === "Prête"
                              ? "Commande prête · retrouvez-la dans À retirer"
                              : "Préparation commencée",
                        )
                      }
                      selecting={selecting}
                      selected={selected.includes(o.id)}
                      onToggle={() => toggle(o.id)}
                    />
                  ))}
                </div>
              </section>
            ))
          ) : (
            <div className="orders-empty">
              <Empty
                icon={
                  view === "terminees" ? (
                    <History size={32} />
                  ) : (
                    <Inbox size={32} />
                  )
                }
                title={
                  q || hasFilters
                    ? "Aucune commande trouvée"
                    : step?.empty || "Aucune commande terminée"
                }
              >
                {q || hasFilters
                  ? "Essayez un autre nom, un numéro de commande ou élargissez les filtres."
                  : views[view].empty}
              </Empty>
              {q || hasFilters ? (
                <button
                  type="button"
                  className="btn tinted"
                  onClick={() => {
                    setSearch("");
                    setFilters(noFilters);
                  }}
                >
                  Afficher sans recherche ni filtre
                </button>
              ) : nextView ? (
                <button
                  type="button"
                  className="btn tinted"
                  onClick={() => changeView(nextView.value)}
                >
                  Voir les commandes{" "}
                  {nextView.value === "demandes"
                    ? "à valider"
                    : nextView.value === "a-preparer"
                      ? "à préparer"
                      : "à retirer"}{" "}
                  ({count(nextView.value)})
                </button>
              ) : (
                <p className="orders-empty-help">
                  Une commande reçue par téléphone ? Utilisez « Ajouter une
                  commande ».
                </p>
              )}
            </div>
          )}
        </section>
      </div>

      {selecting && (
        <div className="action-bar two">
          <button
            type="button"
            className="btn gray large"
            onClick={() =>
              setSelected(allSelected ? [] : list.map((o) => o.id))
            }
          >
            {allSelected ? "Tout désélectionner" : "Tout sélectionner"}
          </button>
          <button
            type="button"
            className="btn destructive large"
            disabled={!selected.length}
            onClick={() => setConfirming(true)}
          >
            Supprimer{selected.length ? ` (${selected.length})` : ""}
          </button>
        </div>
      )}

      <Sheet
        open={helping}
        onClose={() => setHelping(false)}
        title="Une commande, trois étapes"
      >
        <p className="sheet-text">
          Toutes vos commandes sont réunies ici : site internet, téléphone,
          comptoir ou WhatsApp.
        </p>
        <div className="orders-help-steps">
          <div>
            <ClipboardCheck size={24} aria-hidden="true" />
            <div>
              <h3>À valider : je vérifie</h3>
              <p>
                Le client a fait une demande. Vérifiez ce qu’il veut et quand il
                vient, puis appuyez sur « Accepter ». La commande passe dans « À
                préparer ».
              </p>
            </div>
          </div>
          <div>
            <ShoppingBag size={24} aria-hidden="true" />
            <div>
              <h3>À préparer : je m’en occupe</h3>
              <p>
                Ouvrez la fiche pour retrouver les consignes, cocher les
                articles et ajuster les poids ou les prix. Quand tout est
                emballé, appuyez sur « C’est prêt ».
              </p>
            </div>
          </div>
          <div>
            <PackageCheck size={24} aria-hidden="true" />
            <div>
              <h3>À retirer : le client arrive</h3>
              <p>
                Appuyez sur « Remettre au client ». Dans la fiche, confirmez le
                montant encaissé et le retrait. La commande rejoint
                l’historique.
              </p>
            </div>
          </div>
        </div>
        <p className="sheet-text">
          Pour une commande reçue à la boutique, utilisez « Ajouter une commande
          ». Elle est déjà acceptée et arrive directement dans « À préparer ».
        </p>
        <button
          type="button"
          className="btn filled large"
          onClick={() => setHelping(false)}
        >
          J’ai compris
        </button>
      </Sheet>

      <Sheet
        open={filtering}
        onClose={() => setFiltering(false)}
        title="Filtrer les commandes"
        actions={
          <button
            type="button"
            className="nav-text strong"
            onClick={() => setFiltering(false)}
          >
            OK
          </button>
        }
      >
        <div className="filter-group">
          <h3>Jour de retrait</h3>
          <div className="chip-wrap">
            <button
              type="button"
              className="chip"
              aria-pressed={!filters.day}
              onClick={() => setFilters({ ...filters, day: "" })}
            >
              Tous les jours
            </button>
            {[
              today,
              addDays(today, 1),
              ...upcomingDays.filter((d) => d > addDays(today, 1)),
            ]
              .slice(0, 7)
              .map((d) => (
                <button
                  type="button"
                  key={d}
                  className="chip"
                  aria-pressed={filters.day === d}
                  onClick={() => setFilters({ ...filters, day: d })}
                >
                  {dayName(d)}
                </button>
              ))}
            <label
              className={`date-chip ${filters.day && !upcomingDays.includes(filters.day) && filters.day !== today && filters.day !== addDays(today, 1) ? "on" : ""}`}
            >
              <CalendarDays size={16} aria-hidden="true" />
              Autre date
              <input
                type="date"
                aria-label="Choisir une autre date"
                value={filters.day}
                onChange={(e) =>
                  setFilters({ ...filters, day: e.target.value })
                }
              />
            </label>
          </div>
        </div>
        <div className="filter-group">
          <h3>Client</h3>
          <div className="chip-wrap">
            {(
              [
                ["", "Tous"],
                ["particulier", "Particuliers"],
                ["pro", "Professionnels"],
              ] as const
            ).map(([k, label]) => (
              <button
                type="button"
                key={label}
                className="chip"
                aria-pressed={filters.kind === k}
                onClick={() => setFilters({ ...filters, kind: k })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {presentOrigins.length > 1 && (
          <div className="filter-group">
            <h3>Provenance</h3>
            <div className="chip-wrap">
              <button
                type="button"
                className="chip"
                aria-pressed={!filters.origin}
                onClick={() => setFilters({ ...filters, origin: "" })}
              >
                Toutes
              </button>
              {presentOrigins.map((o) => (
                <button
                  type="button"
                  key={o}
                  className="chip"
                  aria-pressed={filters.origin === o}
                  onClick={() => setFilters({ ...filters, origin: o })}
                >
                  {origins[o]}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="group-body">
          <Toggle
            label="En retard uniquement"
            checked={filters.lateOnly}
            onChange={(v) => setFilters({ ...filters, lateOnly: v })}
          />
        </div>
        {active.length > 0 && (
          <button
            type="button"
            className="btn tinted large"
            onClick={() => setFilters(noFilters)}
          >
            <Check size={18} aria-hidden="true" /> Tout afficher
          </button>
        )}
      </Sheet>

      <Sheet
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Supprimer les commandes"
      >
        <p className="sheet-text">
          {selected.length} commande{selected.length > 1 ? "s" : ""} disparaîtr
          {selected.length > 1 ? "ont" : "a"} de l’application, sans prévenir
          les clients. À réserver aux commandes de test ou en double. Les
          quantités encore réservées reviennent en stock, et la suppression est
          notée dans le journal des actions.
        </p>
        {deleteError && (
          <p className="inline-error" role="alert">
            {deleteError}
          </p>
        )}
        <div className="sheet-buttons">
          <button
            type="button"
            className="btn destructive large"
            disabled={deleting}
            onClick={() => void destroy()}
          >
            {deleting
              ? "Suppression…"
              : `Supprimer définitivement (${selected.length})`}
          </button>
          <button
            type="button"
            className="btn tinted large"
            onClick={() => setConfirming(false)}
          >
            Annuler
          </button>
        </div>
      </Sheet>
      {hud}
    </>
  );
}
