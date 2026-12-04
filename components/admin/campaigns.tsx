"use client";
// Campagnes e-mail : liste et bilan, éditeur avec aperçu en direct, envoi
// par lots avec barre de progression. Règles, ciblage et gabarit :
// lib/campaigns.ts (partagés avec le serveur, l'aperçu est l'e-mail exact).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, ChevronRight, Mail, MousePointerClick, Plus, Send, ShoppingBag, Sparkles, Trash2, UserMinus, Users } from "lucide-react";
import {
  campaignChecks,
  destinations,
  renderCampaign,
  segmentKinds,
  segmentLabels,
  templates,
  type Campaign,
  type Segment,
  type SegmentKind,
} from "@/lib/campaigns";
import { longDate, money } from "@/lib/shop";
import { siteUrl } from "@/lib/site";
import { unitShort, type Product } from "@/lib/types";
import { ImageField } from "./image-field";
import { api, haptic } from "./api";
import { Empty, NavHeader, PUSH, Section, Sheet, Toggle, useHud } from "./ui";

type Counts = Record<Exclude<SegmentKind, "produit">, number>;
type Summary = { reachable: number; subscribed: number; unsubscribed: number; pending: number };
type Row = Campaign & { delivered: number; clicks: number };
export type Overview = { summary: Summary; counts: Counts; campaigns: Row[] };
export type Shop = { name: string; address: string; phone: string };
export type PromoOption = { id: string; productId: string; productName: string; price: number; unit: Product["unit"]; endsAt: string; image: string };
type Progress = { status: Campaign["status"]; total: number; sent: number; failed: number; remaining: number; pauseReason?: string };
export type Report = {
  campaign: Campaign;
  progress: Progress;
  clicks: number;
  unsubscribed: number;
  sales: { orders: number; revenue: number };
  counts: Counts;
};

const day = (iso: string) => longDate(iso.slice(0, 10)).replace(/^\w+ /, "");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const statusLabel: Record<Campaign["status"], string> = {
  brouillon: "Brouillon",
  envoi: "Envoi en cours",
  pause: "En pause",
  envoyée: "Envoyée",
};

/* ——— Liste ——— */
export function CampaignsScreen({ initial }: { initial: Overview }) {
  const { summary, campaigns } = initial;
  const sent = campaigns.filter((c) => c.status !== "brouillon");
  const drafts = campaigns.filter((c) => c.status === "brouillon");
  return (
    <>
      <NavHeader title="Campagnes e-mail" back={{ href: "/admin/publications", label: "Publications" }} />
      <div className="content campaigns-content">
        <section className="campaign-audience" aria-label="Vos destinataires">
          <span className="tile-label">Destinataires</span>
          <strong>{plural(summary.reachable, "client joignable", "clients joignables")}</strong>
          <span className="campaign-audience-sub">
            {plural(summary.subscribed, "inscrit")} · {plural(summary.unsubscribed, "désinscrit")}
            {summary.pending ? ` · ${summary.pending} en attente de confirmation` : ""}
          </span>
          <Link transitionTypes={PUSH} href="/admin/publications/emails/nouvelle" className="btn filled large action">
            <Plus size={20} aria-hidden="true" /> Nouvelle campagne
          </Link>
        </section>

        <Section
          title="Faire grandir la liste"
          footer="Vos anciens clients n’ont pas été prévenus à leur commande : invitez-les à s’inscrire eux-mêmes. Chaque nouvelle commande inscrit le client, sauf s’il refuse."
        >
          <a className="row" href="/offres" target="_blank" rel="noreferrer">
            <span className="row-icon tone-green">
              <Users size={17} />
            </span>
            <span className="row-text">
              <span className="row-label">Page d’inscription</span>
              <span className="row-detail">{siteUrl.replace(/^https?:\/\//, "")}/offres · à mettre en QR code au comptoir</span>
            </span>
            <ChevronRight className="row-chevron" size={18} />
          </a>
        </Section>

        {drafts.length > 0 && (
          <Section title="Brouillons">
            {drafts.map((c) => (
              <CampaignRow key={c.id} campaign={c} />
            ))}
          </Section>
        )}
        {sent.length > 0 ? (
          <Section title="Envoyées">
            {sent.map((c) => (
              <CampaignRow key={c.id} campaign={c} />
            ))}
          </Section>
        ) : (
          !drafts.length && (
            <Empty icon={<Mail size={28} />} title="Aucune campagne pour l’instant">
              Une offre, un arrivage, les fêtes : prévenez vos clients en quelques minutes.
            </Empty>
          )
        )}
      </div>
    </>
  );
}

function CampaignRow({ campaign: c }: { campaign: Row }) {
  return (
    <Link transitionTypes={PUSH} href={`/admin/publications/emails/${c.id}`} className="row campaign-row">
      <span className="row-text">
        <span className="row-label">{c.subject || "Sans objet"}</span>
        <span className="row-detail">
          {c.status === "brouillon"
            ? `Modifié le ${day(c.updatedAt)}`
            : `${statusLabel[c.status]} · ${c.sentAt ? day(c.sentAt) : ""} · ${plural(c.delivered, "envoi")} · ${plural(c.clicks, "clic")}`}
        </span>
      </span>
      {c.status === "pause" && <span className="pill orange">Pause</span>}
      <ChevronRight className="row-chevron" size={18} />
    </Link>
  );
}

/* ——— Éditeur ——— */
type Draft = Pick<Campaign, "subject" | "preheader" | "title" | "body" | "image" | "button" | "segment">;
const blank: Draft = {
  subject: "",
  preheader: "",
  title: "",
  body: "",
  image: "",
  button: { label: "Voir la boutique", href: "/boutique" },
  segment: { kind: "tous" },
};

export function CampaignEditor({
  initial,
  counts,
  products,
  promotions,
  shop,
}: {
  initial: Campaign | null;
  counts: Counts;
  products: Pick<Product, "id" | "name" | "image" | "description" | "price" | "unit">[];
  promotions: PromoOption[];
  shop: Shop;
}) {
  const router = useRouter();
  const [id, setId] = useState(initial?.id || "");
  const [draft, setDraft] = useState<Draft>(initial ? pick(initial) : blank);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [sending, setSending] = useState<Progress | null>(null);
  const [productCount, setProductCount] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const { hud, show } = useHud();
  const started = useRef(Boolean(initial));

  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };
  const recipients = draft.segment.kind === "produit" ? productCount ?? 0 : counts[draft.segment.kind];
  const checks = campaignChecks(draft);

  // Ciblage « a acheté ce produit » : compté par le serveur.
  const product = draft.segment.product;
  useEffect(() => {
    if (draft.segment.kind !== "produit" || !product) return;
    let live = true;
    api<{ count: number }>("/api/admin/campagnes", "POST", { action: "audience", product })
      .then((r) => live && setProductCount(r.count))
      .catch(() => live && setProductCount(null));
    return () => {
      live = false;
    };
  }, [draft.segment.kind, product]);

  async function save(): Promise<string> {
    if (id) {
      await api(`/api/admin/campagnes/${id}`, "PUT", draft);
      setDirty(false);
      return id;
    }
    const { campaign } = await api<{ campaign: Campaign }>("/api/admin/campagnes", "POST", { action: "brouillon", ...draft });
    setId(campaign.id);
    setDirty(false);
    window.history.replaceState(null, "", `/admin/publications/emails/${campaign.id}`);
    return campaign.id;
  }
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError((e as Error).message);
      haptic("warning");
    } finally {
      setBusy(false);
    }
  }

  function start(template: (typeof templates)[number]) {
    started.current = true;
    set({ subject: template.subject, preheader: template.preheader, title: template.title, body: template.body, button: template.button });
  }
  function fromPromotion(p: PromoOption) {
    started.current = true;
    const until = longDate(p.endsAt.slice(0, 10));
    set({
      subject: `${p.productName} en promotion`,
      preheader: `${money(p.price)} ${unitShort[p.unit]}, jusqu’au ${until}.`,
      title: `${p.productName} à ${money(p.price)} ${unitShort[p.unit]}`,
      body: `Jusqu’au ${until}, profitez de notre promotion sur ${p.productName.toLowerCase()}.\n\nCommandez en ligne : nous préparons votre commande et elle vous attend au comptoir.`,
      image: p.image,
      button: { label: "Profiter de l’offre", href: "/promotions" },
    });
  }
  function fromProduct(p: (typeof products)[number]) {
    started.current = true;
    set({
      subject: p.name,
      preheader: `${money(p.price)} ${unitShort[p.unit]}, à commander en ligne.`,
      title: p.name,
      body: `${p.description?.trim() || `Découvrez ${p.name.toLowerCase()} chez votre boucher.`}\n\nCommandez en ligne et retirez au comptoir.`,
      image: p.image,
      button: { label: "Commander", href: `/boutique/${encodeURIComponent(p.id)}` },
    });
  }

  async function send() {
    setConfirming(false);
    await run(async () => {
      const campaignId = await save();
      let progress = await api<Progress>(`/api/admin/campagnes/${campaignId}`, "POST", { content: draft, first: true });
      setSending(progress);
      while (progress.status === "envoi" && progress.remaining > 0) {
        progress = await api<Progress>(`/api/admin/campagnes/${campaignId}`, "POST", {});
        setSending(progress);
      }
      if (progress.status === "envoyée") {
        haptic("success");
        router.replace(`/admin/publications/emails/${campaignId}`);
        router.refresh();
      }
    });
  }

  const options = destinations;
  // Lien vers une fiche produit (campagne partie d'un produit) : gardé dans la liste.
  const custom = draft.button && !options.some((d) => d.href === draft.button!.href);

  return (
    <>
      <NavHeader
        title="Campagne"
        large={false}
        back={{ href: "/admin/publications/emails", label: "Campagnes" }}
        actions={
          <button type="button" className="nav-text" disabled={busy || uploading || !dirty} onClick={() => run(async () => { await save(); show("Brouillon enregistré"); })}>
            Enregistrer
          </button>
        }
      />
      <div className="content campaign-editor">
        {!started.current && (
          <section className="campaign-start" aria-label="Point de départ">
            <h2 className="group-title">Point de départ</h2>
            <div className="campaign-templates">
              {templates.map((t) => (
                <button key={t.id} type="button" className="campaign-template" onClick={() => start(t)}>
                  <Sparkles size={18} aria-hidden="true" />
                  {t.label}
                </button>
              ))}
            </div>
            {promotions.length > 0 && (
              <label className="field">
                <span>Depuis une promotion en cours</span>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const p = promotions.find((x) => x.id === e.target.value);
                    if (p) fromPromotion(p);
                  }}
                >
                  <option value="" disabled>
                    Choisir une promotion
                  </option>
                  {promotions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.productName} · {money(p.price)} {unitShort[p.unit]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              <span>Depuis un produit</span>
              <select
                defaultValue=""
                onChange={(e) => {
                  const p = products.find((x) => x.id === e.target.value);
                  if (p) fromProduct(p);
                }}
              >
                <option value="" disabled>
                  Choisir un produit
                </option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </section>
        )}

        <Section title="Destinataires">
          {segmentKinds.map((kind) => (
            <label key={kind} className="row campaign-segment">
              <input
                type="radio"
                name="segment"
                checked={draft.segment.kind === kind}
                onChange={() => set({ segment: kind === "produit" ? { kind, product: draft.segment.product } : { kind } })}
              />
              <span className="row-text">
                <span className="row-label">{segmentLabels[kind].label}</span>
                <span className="row-detail">{segmentLabels[kind].detail}</span>
              </span>
              {kind !== "produit" && <span className="row-value">{counts[kind]}</span>}
            </label>
          ))}
          {draft.segment.kind === "produit" && (
            <label className="row field-row">
              <span className="row-label">Produit</span>
              <select
                value={draft.segment.product?.id || ""}
                onChange={(e) => {
                  const p = products.find((x) => x.id === e.target.value);
                  set({ segment: { kind: "produit", product: p ? { id: p.id, name: p.name } : undefined } as Segment });
                }}
              >
                <option value="">Choisir</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </Section>

        <Section title="Dans la boîte de réception">
          <label className="field">
            <span>
              Objet <small className={`counter ${draft.subject.length > 60 ? "over" : ""}`}>{draft.subject.length}/60</small>
            </span>
            <input maxLength={120} value={draft.subject} placeholder="Ex. Ce week-end chez votre boucher" onChange={(e) => set({ subject: e.target.value })} />
          </label>
          <label className="field">
            <span>Texte d’aperçu</span>
            <input maxLength={150} value={draft.preheader} placeholder="Affiché après l’objet, dans la liste des e-mails" onChange={(e) => set({ preheader: e.target.value })} />
          </label>
        </Section>

        <Section title="Contenu">
          <div className="pad">
            <ImageField label="Photo (facultative)" value={draft.image} onChange={(v) => set({ image: v })} onBusy={setUploading} />
            {draft.image && (
              <button type="button" className="btn plain destructive-text" onClick={() => set({ image: "" })}>
                Retirer la photo
              </button>
            )}
          </div>
          <label className="field">
            <span>Titre</span>
            <input maxLength={120} value={draft.title} placeholder="Ex. Préparez votre week-end" onChange={(e) => set({ title: e.target.value })} />
          </label>
          <label className="field">
            <span>Message</span>
            <textarea
              rows={7}
              maxLength={5000}
              value={draft.body}
              placeholder="Quelques lignes, comme vous le diriez au comptoir. Une ligne vide pour changer de paragraphe."
              onChange={(e) => set({ body: e.target.value })}
            />
          </label>
          <Toggle
            label="Bouton vers le site"
            checked={Boolean(draft.button)}
            onChange={(on) => set({ button: on ? { label: "Voir la boutique", href: "/boutique" } : null })}
          />
          {draft.button && (
            <>
              <label className="row field-row">
                <span className="row-label">Texte</span>
                <input maxLength={40} value={draft.button.label} onChange={(e) => set({ button: { ...draft.button!, label: e.target.value } })} />
              </label>
              <label className="row field-row">
                <span className="row-label">Mène à</span>
                <select value={draft.button.href} onChange={(e) => set({ button: { ...draft.button!, href: e.target.value } })}>
                  {custom && <option value={draft.button.href}>{draft.button.href.startsWith("/boutique/") ? "La fiche du produit" : draft.button.href}</option>}
                  {options.map((d) => (
                    <option key={d.href} value={d.href}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </Section>

        {(checks.errors.length > 0 || checks.tips.length > 0) && (
          <ul className="campaign-checks" aria-label="Avant l’envoi">
            {checks.errors.map((e) => (
              <li key={e} className="error">
                <AlertTriangle size={16} aria-hidden="true" /> {e}
              </li>
            ))}
            {checks.tips.map((t) => (
              <li key={t}>
                <Sparkles size={16} aria-hidden="true" /> {t}
              </li>
            ))}
          </ul>
        )}

        <Preview draft={draft} shop={shop} />

        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="campaign-actions">
          <button
            type="button"
            className="btn tinted large"
            disabled={busy || uploading || checks.errors.length > 0}
            onClick={() =>
              run(async () => {
                const { to } = await api<{ to: string }>("/api/admin/campagnes", "POST", { action: "test", id, ...draft });
                show(`Test envoyé à ${to}`);
              })
            }
          >
            <Mail size={18} aria-hidden="true" /> M’envoyer un test
          </button>
          <button
            type="button"
            className="btn filled large action"
            disabled={busy || uploading || checks.errors.length > 0 || !recipients}
            onClick={() => {
              haptic();
              setConfirming(true);
            }}
          >
            <Send size={18} aria-hidden="true" /> {recipients ? `Envoyer à ${plural(recipients, "client")}` : "Aucun destinataire"}
          </button>
          {id && (
            <button type="button" className="btn plain destructive-text" onClick={() => setDeleting(true)}>
              <Trash2 size={17} aria-hidden="true" /> Supprimer le brouillon
            </button>
          )}
        </div>
      </div>

      <Sheet open={confirming} onClose={() => setConfirming(false)} title="Envoyer la campagne ?">
        <div className="sheet-text">
          <p>
            <strong>« {draft.subject} »</strong> part à <strong>{plural(recipients, "client")}</strong> ({segmentLabels[draft.segment.kind].label.toLowerCase()}).
          </p>
          <p>Un envoi ne peut pas être annulé. Chaque e-mail contient un lien de désinscription.</p>
        </div>
        <button type="button" className="btn filled large action" onClick={send}>
          <Send size={18} aria-hidden="true" /> Envoyer maintenant
        </button>
        <button type="button" className="btn plain large" onClick={() => setConfirming(false)}>
          Pas maintenant
        </button>
      </Sheet>

      <Sheet open={Boolean(sending)} onClose={() => !busy && setSending(null)} title="Envoi en cours">
        {sending && <SendProgress progress={sending} />}
        {sending?.status === "pause" && (
          <button type="button" className="btn filled large action" disabled={busy} onClick={send}>
            Reprendre l’envoi
          </button>
        )}
      </Sheet>

      <Sheet open={deleting} onClose={() => setDeleting(false)} title="Supprimer le brouillon ?">
        <button
          type="button"
          className="btn destructive large"
          onClick={() =>
            run(async () => {
              await api(`/api/admin/campagnes/${id}`, "DELETE");
              router.replace("/admin/publications/emails");
              router.refresh();
            })
          }
        >
          Supprimer
        </button>
        <button type="button" className="btn plain large" onClick={() => setDeleting(false)}>
          Garder
        </button>
      </Sheet>
      {hud}
    </>
  );
}

const pick = (c: Campaign): Draft => ({
  subject: c.subject,
  preheader: c.preheader,
  title: c.title,
  body: c.body,
  image: c.image,
  button: c.button,
  segment: c.segment,
});

/** L'e-mail exact, tel que le client le recevra (sur un téléphone). */
function Preview({ draft, shop }: { draft: Draft; shop: Shop }) {
  const html = useMemo(
    () =>
      renderCampaign(draft, {
        siteUrl,
        shop,
        firstName: "Léa",
        unsubscribeUrl: "#",
        link: () => "#",
      }).html,
    [draft, shop],
  );
  return (
    <section className="campaign-preview" aria-label="Aperçu de l’e-mail">
      <h2 className="group-title">Aperçu</h2>
      <div className="campaign-inbox" aria-hidden="true">
        <span className="campaign-inbox-from">{shop.name}</span>
        <strong>{draft.subject || "Objet de l’e-mail"}</strong>
        <span>{draft.preheader || "Texte d’aperçu"}</span>
      </div>
      <iframe title="Aperçu de l’e-mail" srcDoc={html} sandbox="" className="campaign-frame" />
    </section>
  );
}

function SendProgress({ progress }: { progress: Progress }) {
  const done = progress.sent + progress.failed;
  const pct = progress.total ? Math.round((done / progress.total) * 100) : 0;
  return (
    <div className="send-progress" role="status" aria-live="polite">
      <strong>
        {progress.status === "envoyée" ? (
          <>
            <Check size={20} aria-hidden="true" /> Campagne envoyée
          </>
        ) : progress.status === "pause" ? (
          "Envoi en pause"
        ) : (
          "Envoi en cours…"
        )}
      </strong>
      <span className="send-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
      <span className="send-count">
        {progress.sent} / {progress.total} envoyés{progress.failed ? ` · ${progress.failed} échecs` : ""}
      </span>
      {progress.pauseReason && <p className="send-pause">{progress.pauseReason}</p>}
      {progress.status === "envoi" && <p className="send-hint">Gardez l’app ouverte jusqu’à la fin de l’envoi.</p>}
    </div>
  );
}

/* ——— Bilan d'une campagne envoyée ——— */
export function CampaignReport({ initial, shop }: { initial: Report; shop: Shop }) {
  const router = useRouter();
  const [report, setReport] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { campaign: c, progress, clicks, unsubscribed, sales } = report;
  const rate = progress.sent ? Math.round((clicks / progress.sent) * 1000) / 10 : 0;

  async function resume() {
    setBusy(true);
    setError("");
    try {
      let p = await api<Progress>(`/api/admin/campagnes/${c.id}`, "POST", {});
      setReport((r) => ({ ...r, progress: p }));
      while (p.status === "envoi" && p.remaining > 0) {
        p = await api<Progress>(`/api/admin/campagnes/${c.id}`, "POST", {});
        setReport((r) => ({ ...r, progress: p }));
      }
      setReport(await api<Report>(`/api/admin/campagnes/${c.id}`));
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <NavHeader title="Bilan" large={false} back={{ href: "/admin/publications/emails", label: "Campagnes" }} />
      <div className="content campaign-report">
        <header className="campaign-report-head">
          <span className={`pill ${c.status === "envoyée" ? "green" : "orange"}`}>{statusLabel[c.status]}</span>
          <h2>{c.subject}</h2>
          <p className="detail-sub">
            {c.sentAt ? `Envoyée le ${day(c.sentAt)}` : ""} · {segmentLabels[c.segment.kind].label}
            {c.segment.product ? ` (${c.segment.product.name})` : ""}
          </p>
        </header>
        {(c.status === "envoi" || c.status === "pause") && (
          <section className="campaign-card">
            <SendProgress progress={progress} />
            <button type="button" className="btn filled large action" disabled={busy} onClick={resume}>
              {busy ? "Envoi…" : "Reprendre l’envoi"}
            </button>
            {error && (
              <p className="inline-error" role="alert">
                {error}
              </p>
            )}
          </section>
        )}
        <div className="campaign-metrics">
          <Metric icon={<Send size={18} />} label="Envoyés" value={String(progress.sent)} sub={progress.failed ? `${progress.failed} échecs` : `sur ${progress.total}`} />
          <Metric icon={<MousePointerClick size={18} />} label="Clics" value={String(clicks)} sub={`${String(rate).replace(".", ",")} % des destinataires`} />
          <Metric icon={<ShoppingBag size={18} />} label="Commandes" value={String(sales.orders)} sub="dans les 7 jours" />
          <Metric icon={<Sparkles size={18} />} label="Chiffre d’affaires" value={money(sales.revenue)} sub="commandes des destinataires" />
          <Metric icon={<UserMinus size={18} />} label="Désinscriptions" value={String(unsubscribed)} sub="depuis cette campagne" />
        </div>
        <p className="group-footer">
          Les ouvertures ne sont pas mesurées : il faudrait un traceur dans l’e-mail, soumis au consentement de chaque
          client. Les clics et les commandes sont des chiffres fiables.
        </p>
        <Preview draft={c} shop={shop} />
      </div>
    </>
  );
}

function Metric({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub: string }) {
  return (
    <div className="tile campaign-metric">
      <span className="tile-label">
        {label} <span aria-hidden="true">{icon}</span>
      </span>
      <strong className="tile-money">{value}</strong>
      <span className="tile-sub">{sub}</span>
    </div>
  );
}
