"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  CalendarDays,
  Check,
  CircleAlert,
  CircleHelp,
  ClipboardCheck,
  Ellipsis,
  History,
  Inbox,
  ListChecks,
  PackageCheck,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { addDays, parisNow } from "@/lib/shop";
import { origins, type Order, type OrderOrigin } from "@/lib/types";
import { Empty, PUSH, Row, Sheet, Toggle, useHud, useScreenState } from "./ui";
import { api, haptic } from "./api";
import { useOrders } from "./shell";
import { byPickup, dayName, isRequest, OrderCard, overdue, shortDay } from "./order-utils";
import { useOrderActions } from "./order-actions";

/** Trois étapes de travail, et l'historique à part (menu « ⋯ »). */
type Step = "demandes" | "a-preparer" | "pretes";
type View = Step | "terminees";
const tests: Record<View, (o: Order) => boolean> = {
  demandes: isRequest,
  "a-preparer": (o) => o.status === "Acceptée" || o.status === "En préparation",
  pretes: (o) => o.status === "Prête",
  terminees: (o) => o.status === "Retirée" || o.status === "Annulée",
};
const steps: { value: Step; label: string; empty: string; hint: string }[] = [
  {
    value: "demandes",
    label: "À valider",
    empty: "Aucune commande à valider",
    hint: "Les nouvelles commandes du site arrivent ici.",
  },
  {
    value: "a-preparer",
    label: "À préparer",
    empty: "Rien à préparer",
    hint: "Les commandes acceptées arrivent ici.",
  },
  {
    value: "pretes",
    label: "À retirer",
    empty: "Aucune commande à retirer",
    hint: "Les commandes prêtes attendent ici leur client.",
  },
];
// Adresses des raccourcis (écran Aujourd'hui, anciennes versions).
const aliases: Record<string, View> = { nouvelles: "demandes", "en-cours": "a-preparer", toutes: "a-preparer" };

type Filters = { day: string; kind: "" | "particulier" | "pro"; origin: OrderOrigin | ""; lateOnly: boolean };
const noFilters: Filters = { day: "", kind: "", origin: "", lateOnly: false };

export function OrdersScreen({ owner = false }: { owner?: boolean }) {
  const { orders: saved, remove } = useOrders();
  const actions = useOrderActions();
  const orders = actions.effective(saved);
  const params = useSearchParams();
  const query = params.toString();
  const [storedView, setView] = useScreenState<View>("orders-tab", "demandes");
  const view: View = storedView in tests ? storedView : "demandes";
  const [search, setSearch] = useScreenState("orders-search", "");
  const [searching, setSearching] = useState(!!search);
  const [filters, setFilters] = useScreenState<Filters>("orders-filters", noFilters);
  const [sheet, setSheet] = useState<"" | "menu" | "help" | "filters" | "delete">("");

  // Mode « Sélectionner » (propriétaire) : faire le ménage en quelques appuis.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const { hud, show } = useHud(2400);
  const listTop = useRef<HTMLDivElement>(null);

  function changeView(next: View) {
    setView(next);
    setSelected([]);
    // Nouvelle étape : on repart du haut de la liste, sous la barre.
    const top = listTop.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) window.scrollBy({ top: top - 140 });
  }

  // Liens profonds : ?vue=…&jour=…&origine=…&retard=1
  useEffect(() => {
    const p = new URLSearchParams(query);
    const v = p.get("vue");
    const next = v ? aliases[v] || v : null;
    if (next && next in tests) {
      setView(next as View);
      setSearch("");
      setSearching(false);
      setFilters(noFilters);
    }
    const patch: Partial<Filters> = {};
    const o = p.get("origine");
    if (o && o in origins) patch.origin = o as OrderOrigin;
    if (p.get("retard") === "1") patch.lateOnly = true;
    const jour = p.get("jour");
    if (jour && /^\d{4}-\d{2}-\d{2}$/.test(jour)) patch.day = jour;
    if (Object.keys(patch).length) setFilters({ ...noFilters, ...patch });
  }, [query, setView, setFilters, setSearch]);

  const today = parisNow().date;
  const q = search.trim().toLowerCase().replace(/^#/, "");
  const digits = q.replace(/\D/g, "");
  const matches = (o: Order) =>
    (!filters.day || o.date === filters.day) &&
    (!filters.kind || o.customerType === filters.kind) &&
    (!filters.origin || o.origin === filters.origin) &&
    (!filters.lateOnly || overdue(o)) &&
    (!q ||
      o.id.toLowerCase().includes(q) ||
      o.name.toLowerCase().includes(q) ||
      (o.pro?.company || "").toLowerCase().includes(q) ||
      (digits.length >= 3 && o.phone.replace(/\D/g, "").includes(digits)));
  const count = (v: View) => orders.filter(tests[v]).filter(matches).length;
  // La recherche traverse toutes les étapes, historique compris.
  const list = orders.filter((o) => q || tests[view](o)).filter(matches);
  const extraFilters = [filters.kind, filters.origin, filters.lateOnly].filter(Boolean).length;
  const filtered = !!q || Object.values(filters).some(Boolean);
  const allSelected = list.length > 0 && list.every((o) => selected.includes(o.id));

  useEffect(() => setSelected([]), [search, filters]);

  // En retard d'abord, puis jour par jour ; l'historique du plus récent au plus ancien.
  const sections = (() => {
    if (view === "terminees" && !q) {
      const groups = new Map<string, Order[]>();
      for (const o of [...list].sort((a, b) => -byPickup(a, b))) groups.set(o.date, [...(groups.get(o.date) || []), o]);
      return [...groups].map(([date, items]) => ({ key: date, title: dayName(date), late: false, items }));
    }
    const late = list.filter((o) => overdue(o)).sort(byPickup);
    const groups = new Map<string, Order[]>();
    for (const o of list.filter((o) => !overdue(o)).sort(byPickup))
      groups.set(o.date, [...(groups.get(o.date) || []), o]);
    return [
      ...(late.length ? [{ key: "retard", title: "En retard", late: true, items: late }] : []),
      ...[...groups].map(([date, items]) => ({ key: date, title: dayName(date), late: false, items })),
    ];
  })();

  const filterLabels = [
    filters.kind && (filters.kind === "pro" ? "Professionnels" : "Particuliers"),
    filters.origin && origins[filters.origin],
    filters.lateOnly && "En retard",
  ].filter(Boolean) as string[];
  const presentOrigins = [...new Set(saved.map((o) => o.origin))].filter((o) => o !== "pro");
  const upcomingDays = [...new Set(saved.filter((o) => o.date >= today).map((o) => o.date))].sort().slice(0, 8);
  const customDate = !!filters.day && filters.day !== today && filters.day !== addDays(today, 1);
  const step = steps.find((s) => s.value === view);
  const nextStep = steps.find((s) => s.value !== view && count(s.value) > 0);

  const toggle = (id: string) => {
    haptic();
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };
  const stopSelecting = () => {
    setSelecting(false);
    setSelected([]);
  };
  const closeSearch = () => {
    setSearch("");
    setSearching(false);
  };
  async function destroy() {
    setDeleting(true);
    setDeleteError("");
    try {
      const { removed } = await api<{ removed: string[] }>("/api/admin/orders/supprimer", "POST", { ids: selected });
      remove(removed);
      setSheet("");
      stopSelecting();
      show(`${removed.length} commande${removed.length > 1 ? "s" : ""} supprimée${removed.length > 1 ? "s" : ""}`);
    } catch (e) {
      setDeleteError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  // Onglets au clavier : flèches, début, fin.
  function onTabKey(e: KeyboardEvent, index: number) {
    const keys: Record<string, number> = {
      ArrowRight: (index + 1) % steps.length,
      ArrowLeft: (index + steps.length - 1) % steps.length,
      Home: 0,
      End: steps.length - 1,
    };
    if (!(e.key in keys)) return;
    e.preventDefault();
    const next = steps[keys[e.key]].value;
    changeView(next);
    document.getElementById(`orders-tab-${next}`)?.focus();
  }
  const tabbed = !q && view !== "terminees";

  return (
    <>
      <header className="orders-head">
        <h1>Commandes</h1>
        <div className="orders-head-actions">
          {selecting ? (
            <button type="button" className="nav-text strong" onClick={stopSelecting}>
              Terminer
            </button>
          ) : (
            <>
              <button
                type="button"
                className="nav-icon orders-more"
                aria-label={extraFilters ? `Plus d’options · filtres : ${filterLabels.join(", ")}` : "Plus d’options"}
                onClick={() => setSheet("menu")}
              >
                <Ellipsis size={22} aria-hidden="true" />
                {extraFilters > 0 && <span className="orders-dot" aria-hidden="true" />}
              </button>
              <Link transitionTypes={PUSH} href="/admin/commandes/nouvelle" className="orders-new">
                <Plus size={20} strokeWidth={2.4} aria-hidden="true" />
                <span className="orders-new-text">Nouvelle</span>
              </Link>
            </>
          )}
        </div>
      </header>

      <div className="orders-bar">
        <div className="orders-tabs" role="tablist" aria-label="Étapes des commandes">
          {steps.map(({ value, label }, index) => {
            const n = count(value);
            const on = tabbed && view === value;
            return (
              <button
                key={value}
                id={`orders-tab-${value}`}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls="orders-list"
                tabIndex={on || (!tabbed && index === 0) ? 0 : -1}
                onClick={() => {
                  if (q) closeSearch();
                  if (!on) haptic();
                  changeView(value);
                }}
                onKeyDown={(e) => onTabKey(e, index)}
              >
                {label}
                <span className={`orders-tab-count ${n ? "" : "zero"}`}>{n}</span>
              </button>
            );
          })}
        </div>

        {searching ? (
          <div className="orders-line">
            <div className="search-bar orders-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                enterKeyHint="search"
                autoFocus
                placeholder="Nom, téléphone, n° de commande"
                aria-label="Rechercher une commande"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button type="button" aria-label="Effacer la recherche" onClick={() => setSearch("")}>
                  <X size={15} />
                </button>
              )}
            </div>
            <button type="button" className="orders-cancel" onClick={closeSearch}>
              Annuler
            </button>
          </div>
        ) : (
          <div className="orders-line">
            <button
              type="button"
              className="orders-round"
              aria-label="Rechercher"
              onClick={() => setSearching(true)}
            >
              <Search size={18} aria-hidden="true" />
            </button>
            <div className="orders-days" role="group" aria-label="Jour de retrait">
              {[
                ["", "Tout"],
                [today, "Aujourd’hui"],
                [addDays(today, 1), "Demain"],
              ].map(([day, label]) => (
                <button
                  type="button"
                  key={label}
                  aria-pressed={filters.day === day}
                  onClick={() => {
                    haptic();
                    setFilters({ ...filters, day });
                  }}
                >
                  {label}
                </button>
              ))}
              <label className={`orders-date ${customDate ? "on" : ""}`}>
                <CalendarDays size={17} aria-hidden="true" />
                {customDate && <span>{shortDay(filters.day)}</span>}
                <input
                  type="date"
                  aria-label="Choisir un jour de retrait"
                  value={filters.day}
                  onChange={(e) => setFilters({ ...filters, day: e.target.value })}
                />
              </label>
            </div>
          </div>
        )}
      </div>

      <div className="content orders-content" ref={listTop}>
        {extraFilters > 0 && (
          <p className="orders-note-line">
            <span>{filterLabels.join(" · ")}</span>
            <button type="button" className="link-text" onClick={() => setFilters({ ...filters, kind: "", origin: "", lateOnly: false })}>
              Effacer
            </button>
          </p>
        )}
        {selecting && (
          <p className="orders-note-line" role="status">
            <span>
              {selected.length
                ? `${selected.length} sélectionnée${selected.length > 1 ? "s" : ""} · suppression définitive`
                : "Touchez les commandes à supprimer."}
            </span>
          </p>
        )}
        {(q || view === "terminees") && (
          <div className="orders-heading">
            <h2 id="orders-view-title">{q ? "Résultats de recherche" : "Historique"}</h2>
            <span>
              {list.length} commande{list.length > 1 ? "s" : ""}
            </span>
            {!q && (
              <button type="button" className="link-text" onClick={() => changeView("demandes")}>
                Fermer
              </button>
            )}
          </div>
        )}

        <section
          id="orders-list"
          key={q ? "recherche" : view}
          className="orders-list"
          role={tabbed ? "tabpanel" : "region"}
          aria-labelledby={tabbed ? `orders-tab-${view}` : "orders-view-title"}
        >
          {sections.length ? (
            sections.map((section) => (
              <section
                key={section.key}
                className={`orders-section ${section.late ? "late" : ""}`}
                aria-label={section.title}
              >
                <h3 className="orders-day-title">
                  {section.late && <CircleAlert size={16} aria-hidden="true" />}
                  {section.title}
                  <span>{section.items.length}</span>
                </h3>
                <div className="order-grid">
                  {section.items.map((o) => (
                    <OrderCard
                      key={o.id}
                      order={o}
                      onAct={actions.act}
                      leaving={actions.leaving(o.id)}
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
                icon={view === "terminees" && !q ? <History size={30} /> : <Inbox size={30} />}
                title={filtered ? "Aucune commande trouvée" : step?.empty || "Aucune commande terminée"}
              >
                {filtered
                  ? "Essayez un autre nom ou un autre jour."
                  : step?.hint || "Les commandes retirées ou annulées s’affichent ici."}
              </Empty>
              {filtered ? (
                <button
                  type="button"
                  className="btn tinted"
                  onClick={() => {
                    closeSearch();
                    setFilters(noFilters);
                  }}
                >
                  Tout afficher
                </button>
              ) : (
                nextStep && (
                  <button type="button" className="btn tinted" onClick={() => changeView(nextStep.value)}>
                    Voir « {nextStep.label} » ({count(nextStep.value)})
                  </button>
                )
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
            onClick={() => setSelected(allSelected ? [] : list.map((o) => o.id))}
          >
            {allSelected ? "Tout désélectionner" : "Tout sélectionner"}
          </button>
          <button
            type="button"
            className="btn destructive large"
            disabled={!selected.length}
            onClick={() => setSheet("delete")}
          >
            Supprimer{selected.length ? ` (${selected.length})` : ""}
          </button>
        </div>
      )}

      <Sheet open={sheet === "menu"} onClose={() => setSheet("")} title="Commandes">
        <div className="group-body">
          <Row
            icon={<History size={18} />}
            label="Historique"
            detail="Commandes retirées ou annulées"
            value={count("terminees")}
            onClick={() => {
              setSheet("");
              closeSearch();
              changeView("terminees");
            }}
          />
          <Row
            icon={<SlidersHorizontal size={18} />}
            label="Filtres"
            detail={filterLabels.length ? filterLabels.join(" · ") : "Particuliers, pros, provenance, retards"}
            onClick={() => setSheet("filters")}
          />
          {owner && (
            <Row
              icon={<ListChecks size={18} />}
              label="Sélectionner des commandes"
              detail="Supprimer les commandes de test"
              onClick={() => {
                setSheet("");
                setSelecting(true);
              }}
            />
          )}
          <Row icon={<CircleHelp size={18} />} label="Comment ça marche" onClick={() => setSheet("help")} />
        </div>
      </Sheet>

      <Sheet open={sheet === "help"} onClose={() => setSheet("")} title="Une commande, trois étapes">
        <div className="orders-help-steps">
          <div>
            <ClipboardCheck size={24} aria-hidden="true" />
            <div>
              <h3>À valider</h3>
              <p>Vérifiez la demande, puis « Accepter ». Le client reçoit un e-mail.</p>
            </div>
          </div>
          <div>
            <ShoppingBag size={24} aria-hidden="true" />
            <div>
              <h3>À préparer</h3>
              <p>
                « Commencer », cochez les articles dans la fiche (touchez la carte), puis « Marquer prête ».
              </p>
            </div>
          </div>
          <div>
            <PackageCheck size={24} aria-hidden="true" />
            <div>
              <h3>À retirer</h3>
              <p>Le client arrive : « Remettre au client », puis confirmez le montant encaissé.</p>
            </div>
          </div>
        </div>
        <p className="sheet-text">
          Un appui par erreur ? Touchez « Annuler » dans le bandeau du bas : rien n’est envoyé au client pendant 4
          secondes.
        </p>
        <button type="button" className="btn filled large" onClick={() => setSheet("")}>
          J’ai compris
        </button>
      </Sheet>

      <Sheet
        open={sheet === "filters"}
        onClose={() => setSheet("")}
        title="Filtrer les commandes"
        actions={
          <button type="button" className="nav-text strong" onClick={() => setSheet("")}>
            OK
          </button>
        }
      >
        <div className="filter-group">
          <h3>Jour de retrait</h3>
          <div className="chip-wrap">
            <button type="button" className="chip" aria-pressed={!filters.day} onClick={() => setFilters({ ...filters, day: "" })}>
              Tous les jours
            </button>
            {[today, addDays(today, 1), ...upcomingDays.filter((d) => d > addDays(today, 1))].slice(0, 7).map((d) => (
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
              <button type="button" className="chip" aria-pressed={!filters.origin} onClick={() => setFilters({ ...filters, origin: "" })}>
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
          <Toggle label="En retard uniquement" checked={filters.lateOnly} onChange={(v) => setFilters({ ...filters, lateOnly: v })} />
        </div>
        {Object.values(filters).some(Boolean) && (
          <button type="button" className="btn tinted large" onClick={() => setFilters(noFilters)}>
            <Check size={18} aria-hidden="true" /> Tout afficher
          </button>
        )}
      </Sheet>

      <Sheet open={sheet === "delete"} onClose={() => setSheet("")} title="Supprimer les commandes">
        <p className="sheet-text">
          {selected.length} commande{selected.length > 1 ? "s" : ""} disparaîtr{selected.length > 1 ? "ont" : "a"} de
          l’application, sans prévenir les clients. À réserver aux commandes de test ou en double. Les quantités encore
          réservées reviennent en stock, et la suppression est notée dans le journal des actions.
        </p>
        {deleteError && (
          <p className="inline-error" role="alert">
            {deleteError}
          </p>
        )}
        <div className="sheet-buttons">
          <button type="button" className="btn destructive large" disabled={deleting} onClick={() => void destroy()}>
            {deleting ? "Suppression…" : `Supprimer définitivement (${selected.length})`}
          </button>
          <button type="button" className="btn tinted large" onClick={() => setSheet("")}>
            Annuler
          </button>
        </div>
      </Sheet>
      {actions.ui}
      {hud}
    </>
  );
}

/** Écran de chargement aux formes de la liste. */
export function OrdersSkeleton() {
  return (
    <div className="orders-skeleton" aria-hidden="true">
      <span className="skeleton skeleton-title" />
      <span className="skeleton orders-skeleton-tabs" />
      <span className="skeleton orders-skeleton-line" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="orders-skeleton-card">
          <span className="skeleton short" />
          <span className="skeleton" />
          <span className="skeleton" />
          <span className="skeleton orders-skeleton-button" />
        </div>
      ))}
    </div>
  );
}
