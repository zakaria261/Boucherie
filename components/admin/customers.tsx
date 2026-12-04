"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Award, ChevronRight, Mail, MessageCircle, Phone, Search, ShoppingBag, UserRound, X } from "lucide-react";
import { amountLabel } from "@/lib/requests";
import { formatTime, longDate, money } from "@/lib/shop";
import { origins } from "@/lib/types";
import { whatsappLink } from "@/lib/whatsapp";
import type { CustomerFile, CustomerRow } from "@/lib/server/customer-admin";
import { api, haptic } from "./api";
import { Empty, NavHeader, PUSH, Section, Segmented, Sheet, StatusPill, Toggle, useHud, useScreenState } from "./ui";
import { reachable } from "@/lib/campaigns";

const day = (iso: string) =>
  iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "—";
const DAY = 24 * 60 * 60 * 1000;
/** Plus de deux mois sans commande : client à relancer. */
const dormant = (c: CustomerRow) => !!c.lastOrderAt && Date.now() - Date.parse(c.lastOrderAt) > 60 * DAY;

/** Liste des fiches clients : recherche et trois classements utiles au comptoir. */
export function CustomersScreen({ initial }: { initial: CustomerRow[] }) {
  const [search, setSearch] = useScreenState("customers-search", "");
  const [view, setView] = useScreenState<"recents" | "meilleurs" | "relancer">("customers-view", "recents");
  const q = search.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const list = initial
    .filter((c) => view !== "relancer" || dormant(c))
    .filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.email.includes(q) ||
        (digits.length >= 3 && c.phone.replace(/\D/g, "").includes(digits)),
    )
    .sort((a, b) =>
      view === "meilleurs"
        ? b.spent - a.spent || b.orders - a.orders
        : (b.lastOrderAt || b.createdAt).localeCompare(a.lastOrderAt || a.createdAt),
    );
  return (
    <>
      <NavHeader title="Clients" back={{ href: "/admin/plus", label: "Plus" }} subtitle={`${initial.length} fiche${initial.length > 1 ? "s" : ""}`} />
      <div className="content">
        <div className="search-bar">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            placeholder="Nom, e-mail, téléphone"
            aria-label="Rechercher un client"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button type="button" aria-label="Effacer" onClick={() => setSearch("")}>
              <X size={15} />
            </button>
          )}
        </div>
        <Segmented
          label="Classement"
          value={view}
          onChange={setView}
          options={[
            { value: "recents", label: "Récents" },
            { value: "meilleurs", label: "Meilleurs" },
            { value: "relancer", label: "À relancer", badge: initial.filter(dormant).length },
          ]}
        />
        {list.length ? (
          <div className="group-body">
            {list.map((c) => (
              <Link transitionTypes={PUSH} key={c.id} href={`/admin/fiches-clients/${c.id}`} className="row customer-row">
                <span className="customer-initial" aria-hidden="true">
                  {c.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="row-text">
                  <span className="row-label">{c.name}</span>
                  <span className="row-detail">
                    {c.orders} commande{c.orders > 1 ? "s" : ""}
                    {c.spent ? ` · ${money(c.spent)}` : ""} · dernière le {day(c.lastOrderAt)}
                  </span>
                  {(c.upcoming > 0 || (c.points !== null && c.points > 0)) && (
                    <span className="badges">
                      {c.upcoming > 0 && <span className="pill blue">{c.upcoming} en cours</span>}
                      {c.points !== null && c.points > 0 && <span className="pill yellow">{c.points} pts</span>}
                    </span>
                  )}
                </span>
                <ChevronRight className="row-chevron" size={18} />
              </Link>
            ))}
          </div>
        ) : (
          <Empty icon={<UserRound size={34} />} title={q || view === "relancer" ? "Aucun client trouvé" : "Aucune fiche client"}>
            {q || view === "relancer"
              ? "Essayez une autre recherche ou un autre classement."
              : "Chaque commande passée avec une adresse e-mail crée la fiche du client automatiquement."}
          </Empty>
        )}
      </div>
    </>
  );
}

/** Fiche d'un client : contact, chiffres, commandes, fidélité, notes. */
export function CustomerFileScreen({ initial, owner = false }: { initial: CustomerFile; owner?: boolean }) {
  const router = useRouter();
  const [file, setFile] = useState(initial);
  const [sheet, setSheet] = useState<"" | "edit" | "adjust" | "delete">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [edit, setEdit] = useState({ firstName: file.customer.firstName, lastName: file.customer.lastName, phone: file.customer.phone });
  const [adjust, setAdjust] = useState({ phone: "", points: "", reason: "" });
  const { hud, show } = useHud();
  const { customer, stats, orders, loyalty } = file;
  const name = `${customer.firstName} ${customer.lastName}`.trim() || customer.email;
  const wa = customer.phone ? whatsappLink(customer.phone, `Bonjour ${customer.firstName || ""}, c’est la Boucherie du Faubourg.`) : null;

  async function run(task: () => Promise<void>, done?: string) {
    setBusy(true);
    setError("");
    try {
      await task();
      if (done) show(done);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const reload = async () => setFile(await api<CustomerFile>(`/api/admin/fiches-clients/${customer.id}`));

  return (
    <>
      <NavHeader
        title={name}
        large={false}
        back={{ href: "/admin/fiches-clients", label: "Clients" }}
        actions={
          <button type="button" className="nav-text" onClick={() => setSheet("edit")}>
            Modifier
          </button>
        }
      />
      <div className="content">
        <div className="customer-head">
          <span className="customer-initial large" aria-hidden="true">
            {name.slice(0, 1).toUpperCase()}
          </span>
          <h2>{name}</h2>
          <p className="detail-sub">
            Client depuis {day(customer.createdAt)}
            {customer.lastLoginAt ? ` · espace client utilisé le ${day(customer.lastLoginAt)}` : ""}
          </p>
        </div>

        <div className="contact-actions">
          {customer.phone && (
            <a className="contact-action" href={`tel:${customer.phone.replace(/[^+\d]/g, "")}`}>
              <Phone size={22} />
              Appeler
            </a>
          )}
          <a className="contact-action" href={`mailto:${customer.email}`}>
            <Mail size={22} />
            E-mail
          </a>
          {wa && (
            <a className="contact-action" href={wa} target="_blank" rel="noreferrer">
              <MessageCircle size={22} />
              WhatsApp
            </a>
          )}
        </div>

        <div className="stats">
          <div className="stat">
            <strong>{stats.orders}</strong>
            <span>Commande{stats.orders > 1 ? "s" : ""}</span>
          </div>
          <div className="stat">
            <strong>{stats.spent ? money(stats.spent) : "—"}</strong>
            <span>Encaissé</span>
          </div>
          <div className="stat">
            <strong>{stats.average ? money(stats.average) : "—"}</strong>
            <span>Panier moyen</span>
          </div>
          <div className="stat">
            <strong>{stats.upcoming}</strong>
            <span>En cours</span>
          </div>
        </div>

        <Section title="Coordonnées">
          <div className="row">
            <span className="row-text">
              <span className="row-label">E-mail</span>
              <span className="row-detail">{customer.email}</span>
            </span>
          </div>
          <div className="row">
            <span className="row-text">
              <span className="row-label">Téléphone</span>
              <span className="row-detail">{customer.phone || "Non renseigné"}</span>
            </span>
          </div>
        </Section>

        {owner && (
          <Section
            title="Offres par e-mail"
            footer={
              file.offers.status
                ? `${file.offers.status === "inscrit" ? "Inscrit" : file.offers.status === "désinscrit" ? "Désinscrit" : "Confirmation en attente"} depuis le ${day(file.offers.at!)} (${file.offers.source}).`
                : file.offers.pro
                  ? "Professionnel : reçoit les campagnes tant qu’il ne refuse pas."
                  : "Client antérieur aux offres : il pourra s’inscrire lors de sa prochaine commande ou sur le site."
            }
          >
            <Toggle
              label="Reçoit les campagnes"
              detail="N’activez qu’avec l’accord du client."
              checked={reachable(file.offers.status ? { status: file.offers.status } : undefined, file.offers.pro)}
              disabled={busy}
              onChange={(on) =>
                run(async () => {
                  await api("/api/admin/campagnes", "POST", { action: "consentement", email: customer.email, status: on ? "inscrit" : "désinscrit" });
                  await reload();
                }, on ? "Inscrit aux offres" : "Désinscrit")
              }
            />
          </Section>
        )}

        {loyalty.enabled && (
          <Section title="Fidélité" footer={`Récompense : ${loyalty.reward} (${loyalty.threshold} points).`}>
            {loyalty.accounts.length ? (
              loyalty.accounts.map((a) => (
                <div key={a.phone} className="loyalty-row">
                  <div className="row">
                    <span className="row-icon tone-yellow">
                      <Award size={17} />
                    </span>
                    <span className="row-text">
                      <span className="row-label">{a.balance} points</span>
                      <span className="row-detail">Compte du {a.phone}</span>
                    </span>
                  </div>
                  <div className="loyalty-actions">
                    <button
                      type="button"
                      className="btn tinted small"
                      disabled={busy || a.balance < loyalty.threshold}
                      onClick={() =>
                        void run(async () => {
                          await api(`/api/admin/fidelite/${a.phone}`, "POST", { type: "utilisation" });
                          await reload();
                          haptic("success");
                        }, "Récompense utilisée")
                      }
                    >
                      Utiliser la récompense
                    </button>
                    <button
                      type="button"
                      className="btn gray small"
                      disabled={busy}
                      onClick={() => {
                        setAdjust({ phone: a.phone, points: "", reason: "" });
                        setSheet("adjust");
                      }}
                    >
                      Ajuster
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="row">
                <span className="row-text">
                  <span className="row-detail">Pas encore de points : ils sont crédités au retrait d’une commande.</span>
                </span>
              </div>
            )}
          </Section>
        )}

        {stats.favorites.length > 0 && (
          <Section title="Produits préférés">
            {stats.favorites.map((f) => (
              <div className="row" key={f.name}>
                <span className="row-text">
                  <span className="row-label">{f.name}</span>
                </span>
                <span className="row-value">
                  {f.times} fois
                </span>
              </div>
            ))}
          </Section>
        )}

        <Section title={`Commandes (${orders.length})`}>
          {orders.length ? (
            orders.map((o) => (
              <Link transitionTypes={PUSH} key={o.id} href={`/admin/commandes/${o.id}`} className="row">
                <span className="row-icon tone-blue">
                  <ShoppingBag size={16} />
                </span>
                <span className="row-text">
                  <span className="row-label">
                    {o.id}
                    {o.origin !== "catalogue" ? ` · ${origins[o.origin]}` : ""}
                  </span>
                  <span className="row-detail">
                    {longDate(o.date)}
                    {o.time ? ` à ${formatTime(o.time)}` : ""} · {amountLabel(o.paidAmount ?? o.total)}
                  </span>
                </span>
                <StatusPill status={o.status} />
                <ChevronRight className="row-chevron" size={18} />
              </Link>
            ))
          ) : (
            <div className="row">
              <span className="row-detail">Aucune commande avec cette adresse.</span>
            </div>
          )}
        </Section>

        <Section title="Notes internes" footer="Visibles uniquement par l’équipe, jamais par le client.">
          {customer.notes.map((n) => (
            <div className="row note-row" key={n.id}>
              <span className="row-text">
                <span className="row-label">{n.text}</span>
                <span className="row-detail">
                  {n.by} · {day(n.at)}
                </span>
              </span>
            </div>
          ))}
          <form
            className="note-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) return;
              void run(async () => {
                setFile(await api<CustomerFile>(`/api/admin/fiches-clients/${customer.id}/notes`, "POST", { text: note }));
                setNote("");
              }, "Note ajoutée");
            }}
          >
            <textarea rows={2} maxLength={2000} aria-label="Nouvelle note interne" placeholder="Préférences, allergies, habitudes…" value={note} onChange={(e) => setNote(e.target.value)} />
            <button type="submit" className="btn tinted" disabled={busy || !note.trim()}>
              Ajouter la note
            </button>
          </form>
        </Section>

        {owner && (
          <button type="button" className="btn plain destructive-text delete-order" onClick={() => setSheet("delete")}>
            Supprimer la fiche…
          </button>
        )}
        {error && !sheet && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
      </div>

      <Sheet
        open={sheet === "edit"}
        onClose={() => setSheet("")}
        title="Modifier la fiche"
        dirty={edit.firstName !== customer.firstName || edit.lastName !== customer.lastName || edit.phone !== customer.phone}
        actions={
          <button
            type="button"
            className="nav-text strong"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                setFile(await api<CustomerFile>(`/api/admin/fiches-clients/${customer.id}`, "PATCH", edit));
                setSheet("");
              }, "Fiche enregistrée")
            }
          >
            OK
          </button>
        }
      >
        <div className="group-body">
          <label className="field">
            <span>Prénom</span>
            <input value={edit.firstName} maxLength={60} onChange={(e) => setEdit({ ...edit, firstName: e.target.value })} />
          </label>
          <label className="field">
            <span>Nom</span>
            <input value={edit.lastName} maxLength={60} onChange={(e) => setEdit({ ...edit, lastName: e.target.value })} />
          </label>
          <label className="field">
            <span>Téléphone</span>
            <input type="tel" inputMode="tel" value={edit.phone} maxLength={25} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
          </label>
        </div>
        <p className="sheet-text">L’e-mail identifie l’espace client : il ne se modifie pas.</p>
        {error && <p className="inline-error" role="alert">{error}</p>}
      </Sheet>

      <Sheet open={sheet === "adjust"} onClose={() => setSheet("")} title="Ajuster les points">
        <div className="group-body">
          <label className="field">
            <span>Points (négatif pour retirer)</span>
            <input inputMode="numeric" value={adjust.points} onChange={(e) => setAdjust({ ...adjust, points: e.target.value.replace(/[^\d-]/g, "") })} />
          </label>
          <label className="field">
            <span>Motif</span>
            <input maxLength={200} value={adjust.reason} placeholder="Geste commercial, correction…" onChange={(e) => setAdjust({ ...adjust, reason: e.target.value })} />
          </label>
        </div>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="sheet-buttons">
          <button
            type="button"
            className="btn filled large"
            disabled={busy || !Number(adjust.points) || adjust.reason.trim().length < 3}
            onClick={() =>
              void run(async () => {
                await api(`/api/admin/fidelite/${adjust.phone}`, "POST", { type: "ajustement", points: Number(adjust.points), reason: adjust.reason });
                await reload();
                setSheet("");
              }, "Points ajustés")
            }
          >
            Enregistrer
          </button>
        </div>
      </Sheet>

      <Sheet open={sheet === "delete"} onClose={() => setSheet("")} title="Supprimer la fiche">
        <p className="sheet-text">
          La fiche de {name} sera supprimée (par exemple à la demande du client). Ses commandes restent dans l’historique
          de la boutique. Une nouvelle fiche se créera s’il commande à nouveau.
        </p>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="sheet-buttons">
          <button
            type="button"
            className="btn destructive large"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api(`/api/admin/fiches-clients/${customer.id}`, "DELETE");
                router.replace("/admin/fiches-clients");
                router.refresh();
              })
            }
          >
            Supprimer la fiche
          </button>
          <button type="button" className="btn tinted large" onClick={() => setSheet("")}>
            Garder la fiche
          </button>
        </div>
      </Sheet>
      {hud}
    </>
  );
}
