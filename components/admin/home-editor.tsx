"use client";
// Accueil du site : grandes photos, spécialités, encarts et questions. Chaque
// élément s'ouvre dans une feuille avec son aperçu et s'enregistre d'un geste.
import { useEffect, useRef, useState } from "react";
import { ChevronRight, ExternalLink, Images, Plus, Trash2 } from "lucide-react";
import { Photo } from "@/components/site/photo";
import {
  automatic,
  blockDefs,
  LIMITS,
  pausedReason,
  placeAt,
  sitePages,
  type BlockDef,
  type Focus,
  type HomeBlock,
  type HomeCard,
  type HomeContent,
  type Question,
  type ShopState,
} from "@/lib/home-content";
import { api, haptic } from "./api";
import { ImageField } from "./image-field";
import { NavHeader, Section, Segmented, Sheet, Stepper, Toggle, useHud, useScreenState } from "./ui";

type Tab = "slides" | "specialties" | "reste";
type CardList = "slides" | "specialties";
type Library = { image: string; name: string }[];
type Editing =
  | { type: "card"; list: CardList; card: HomeCard; position: number; isNew: boolean }
  | { type: "block"; def: BlockDef; block: HomeBlock }
  | { type: "question"; index: number; question: Question };

const groups = ["Accueil", "Bas de l’accueil", "Autres pages"] as const;

export function HomeEditor({ initial, shop, photos }: { initial: HomeContent; shop: ShopState; photos: Library }) {
  const [home, setHome] = useState(initial);
  const [tab, setTab] = useScreenState<Tab>("accueil-tab", "slides");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const { hud, show } = useHud();
  const top = useRef<HTMLSpanElement>(null);
  // Chaque élément s'ouvre en haut de la feuille, sur sa photo.
  useEffect(() => {
    if (open) top.current?.parentElement?.scrollTo(0, 0);
  }, [open]);

  const start = (next: Editing) => {
    setEditing(next);
    setDirty(false);
    setError("");
    setOpen(true);
  };
  const change = (next: Editing) => {
    setEditing(next);
    setDirty(true);
  };

  async function persist(next: HomeContent, message: string) {
    setBusy(true);
    setError("");
    try {
      const { home: saved } = await api<{ home: HomeContent }>("/api/admin/accueil", "PUT", next);
      setHome(saved);
      setDirty(false);
      setOpen(false);
      haptic("success");
      show(message);
    } catch (e) {
      setError((e as Error).message);
      haptic("warning");
    } finally {
      setBusy(false);
    }
  }

  function save() {
    if (!editing) return;
    const next = { ...home };
    if (editing.type === "card") next[editing.list] = placeAt(home[editing.list], editing.card, editing.position);
    if (editing.type === "block") next.blocks = home.blocks.map((b) => (b.id === editing.block.id ? editing.block : b));
    if (editing.type === "question") {
      next.faq = [...home.faq];
      next.faq[editing.index] = editing.question;
    }
    void persist(next, "En ligne");
  }
  function remove() {
    if (editing?.type === "card")
      void persist({ ...home, [editing.list]: home[editing.list].filter((c) => c.id !== editing.card.id) }, "Supprimé");
    if (editing?.type === "question")
      void persist({ ...home, faq: home.faq.filter((_, i) => i !== editing.index) }, "Supprimé");
  }
  const addCard = (list: CardList) =>
    start({
      type: "card",
      list,
      isNew: true,
      position: home[list].length,
      card: {
        id: `carte-${Date.now().toString(36)}`,
        kind: "libre",
        visible: true,
        image: "",
        focus: [50, 50],
        kicker: "",
        title: "",
        text: "",
        cta: "Découvrir",
        href: "/boutique",
      },
    });

  const library = [
    ...new Map(
      [
        ...[...home.slides, ...home.specialties, ...home.blocks].map((x) => ({ image: x.image, name: x.title || "Photo du site" })),
        ...photos,
      ]
        .filter((x) => x.image)
        .map((x) => [x.image, x]),
    ).values(),
  ];

  return (
    <>
      <NavHeader
        title="Accueil du site"
        back={{ href: "/admin/publications", label: "Publications" }}
        actions={
          <a className="nav-text" href="/" target="_blank" rel="noreferrer" aria-label="Voir le site">
            <ExternalLink size={19} aria-hidden="true" />
          </a>
        }
      />
      <div className="content">
        <Segmented
          label="Partie du site"
          value={tab}
          onChange={setTab}
          options={[
            { value: "slides", label: "Grandes photos" },
            { value: "specialties", label: "Spécialités" },
            { value: "reste", label: "Le reste" },
          ]}
        />
        {tab !== "reste" && (
          <>
            <Section
              footer={
                tab === "slides"
                  ? "Les photos qui défilent en haut de l’accueil. Touchez-en une pour changer la photo, le texte ou l’ordre."
                  : "Les grandes cartes au milieu de l’accueil. Touchez-en une pour changer la photo, le texte ou l’ordre."
              }
            >
              {home[tab].map((c, position) => (
                <CardRow key={c.id} card={c} shop={shop} onOpen={() => start({ type: "card", list: tab, card: c, position, isNew: false })} />
              ))}
            </Section>
            {home[tab].length < LIMITS[tab] && (
              <button type="button" className="btn tinted large" onClick={() => addCard(tab)}>
                <Plus size={18} /> {tab === "slides" ? "Ajouter une grande photo" : "Ajouter une spécialité"}
              </button>
            )}
          </>
        )}
        {tab === "reste" && (
          <>
            {groups.map((group) => (
              <Section key={group} title={group}>
                {blockDefs
                  .filter((d) => d.group === group)
                  .map((def) => {
                    const b = home.blocks.find((x) => x.id === def.id)!;
                    return (
                      <button key={def.id} type="button" className="row product-row" onClick={() => start({ type: "block", def, block: b })}>
                        {b.image ? <Photo src={b.image} focus={b.focus} sizes="64px" /> : <span className="row-icon tone-gray"><Images size={17} /></span>}
                        <span className="row-text">
                          <span className="row-label">{def.label}</span>
                          <span className="row-detail home-clip">{b.title}</span>
                        </span>
                        <ChevronRight className="row-chevron" size={18} />
                      </button>
                    );
                  })}
              </Section>
            ))}
            <Section title="Questions fréquentes" footer="Affichées sur l’accueil et sur la page Contact.">
              {home.faq.map((q, index) => (
                <button key={`${index}-${q.question}`} type="button" className="row" onClick={() => start({ type: "question", index, question: q })}>
                  <span className="row-text">
                    <span className="row-label">{q.question}</span>
                  </span>
                  <ChevronRight className="row-chevron" size={18} />
                </button>
              ))}
              {home.faq.length < LIMITS.faq && (
                <button type="button" className="row add-row" onClick={() => start({ type: "question", index: home.faq.length, question: { question: "", answer: "" } })}>
                  <Plus size={17} /> Ajouter une question
                </button>
              )}
            </Section>
          </>
        )}
      </div>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        dirty={dirty}
        title={
          editing?.type === "card"
            ? editing.isNew
              ? "Nouvelle carte"
              : "Modifier"
            : editing?.type === "block"
              ? editing.def.label
              : "Question"
        }
        footer={
          <div className="home-publish">
            {error && <p className="inline-error" role="alert">{error}</p>}
            <button type="button" className="btn filled large action" disabled={busy || uploading || !dirty} onClick={save}>
              {busy ? "Enregistrement…" : uploading ? "Envoi de la photo…" : "Mettre en ligne"}
            </button>
          </div>
        }
      >
        <span ref={top} />
        {editing?.type === "card" && (
          <CardFields
            key={editing.card.id + editing.list}
            editing={editing}
            count={home[editing.list].length + (editing.isNew ? 1 : 0)}
            shop={shop}
            library={library}
            onChange={change}
            onBusy={setUploading}
            onRemove={editing.card.kind === "libre" && !editing.isNew ? remove : undefined}
          />
        )}
        {editing?.type === "block" && (
          <BlockFields key={editing.def.id} def={editing.def} block={editing.block} library={library} onBusy={setUploading} onChange={(b) => change({ ...editing, block: b })} />
        )}
        {editing?.type === "question" && (
          <div className="group-body">
            <label className="field">
              <span>Question</span>
              <input maxLength={150} value={editing.question.question} onChange={(e) => change({ ...editing, question: { ...editing.question, question: e.target.value } })} />
            </label>
            <label className="field">
              <span>Réponse</span>
              <textarea rows={5} maxLength={1000} value={editing.question.answer} onChange={(e) => change({ ...editing, question: { ...editing.question, answer: e.target.value } })} />
            </label>
            {editing.index < home.faq.length && <RemoveRow label="Supprimer cette question" onRemove={remove} />}
          </div>
        )}
      </Sheet>
      {hud}
    </>
  );
}

function CardRow({ card, shop, onOpen }: { card: HomeCard; shop: ShopState; onOpen: () => void }) {
  const auto = automatic(card.kind, shop);
  const paused = pausedReason(card.kind, shop);
  const image = card.image || auto.image;
  return (
    <button type="button" className="row product-row" onClick={onOpen}>
      {image ? <Photo src={image} focus={card.focus} sizes="64px" /> : <span className="row-icon tone-gray"><Images size={17} /></span>}
      <span className="row-text">
        <span className="row-label">{card.title || auto.title}</span>
        <span className="row-detail home-clip">{card.visible && paused ? paused : card.kicker}</span>
      </span>
      {!card.visible ? <span className="pill gray">Masquée</span> : paused ? <span className="pill orange">En pause</span> : <span className="pill green">En ligne</span>}
      <ChevronRight className="row-chevron" size={18} />
    </button>
  );
}

function CardFields({
  editing,
  count,
  shop,
  library,
  onChange,
  onBusy,
  onRemove,
}: {
  editing: Extract<Editing, { type: "card" }>;
  count: number;
  shop: ShopState;
  library: Library;
  onChange: (next: Editing) => void;
  onBusy: (busy: boolean) => void;
  onRemove?: () => void;
}) {
  const { card } = editing;
  const set = (patch: Partial<HomeCard>) => onChange({ ...editing, card: { ...card, ...patch } });
  const auto = automatic(card.kind, shop);
  const paused = pausedReason(card.kind, shop);
  const known = sitePages.some((p) => p.href === card.href);
  return (
    <div className="home-sheet">
      <PhotoEditor
        image={card.image || auto.image}
        focus={card.focus}
        shape={editing.list === "slides" ? "slide" : "special"}
        library={library}
        onBusy={onBusy}
        onChange={(patch) => set(patch)}
        onReset={auto.image && card.image ? () => set({ image: "", focus: [50, 50] }) : undefined}
        caption={{ kicker: card.kicker, title: card.title || auto.title, text: card.text || auto.text, cta: card.cta }}
      />
      <div className="group-body">
        <label className="field">
          <span>Petit texte au-dessus</span>
          <input maxLength={LIMITS.kicker} value={card.kicker} onChange={(e) => set({ kicker: e.target.value })} />
        </label>
        <label className="field">
          <span>Titre</span>
          <input maxLength={LIMITS.title} value={card.title} placeholder={auto.title ? `Automatique : ${auto.title}` : "Ex. Nos plateaux raclette"} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label className="field">
          <span>Texte</span>
          <textarea rows={3} maxLength={LIMITS.text} value={card.text} placeholder={auto.text ? `Automatique : ${auto.text}` : "Une ou deux phrases"} onChange={(e) => set({ text: e.target.value })} />
        </label>
        <label className="field">
          <span>Texte du bouton</span>
          <input maxLength={LIMITS.cta} value={card.cta} onChange={(e) => set({ cta: e.target.value })} />
        </label>
        <label className="field">
          <span>Le bouton ouvre</span>
          <select value={card.href} onChange={(e) => set({ href: e.target.value })}>
            {!known && <option value={card.href}>{card.href}</option>}
            {sitePages.map((p) => (
              <option key={p.href} value={p.href}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {auto.title && (
        <p className="group-footer">Titre vide : il suit automatiquement {card.kind === "lots" ? "le prix de votre lot le moins cher" : "vos promotions en cours"}.</p>
      )}
      <div className="group-body">
        <Toggle label="Visible sur le site" detail={paused ? `En pause : ${paused.toLowerCase()}` : undefined} checked={card.visible} onChange={(visible) => set({ visible })} />
        {count > 1 && (
          <div className="row home-position">
            <span className="row-label">Place</span>
            <Stepper
              label="Place"
              value={editing.position + 1}
              min={1}
              max={count}
              format={(v) => `${v} sur ${count}`}
              onChange={(v) => onChange({ ...editing, position: Math.min(count, Math.max(1, v)) - 1 })}
            />
          </div>
        )}
        {onRemove && <RemoveRow label="Supprimer cette carte" onRemove={onRemove} />}
      </div>
    </div>
  );
}

function BlockFields({
  def,
  block,
  library,
  onChange,
  onBusy,
}: {
  def: BlockDef;
  block: HomeBlock;
  library: Library;
  onChange: (block: HomeBlock) => void;
  onBusy: (busy: boolean) => void;
}) {
  return (
    <div className="home-sheet">
      {def.photo && (
        <PhotoEditor image={block.image} focus={block.focus} shape={def.id.startsWith("metier") ? "pill" : "block"} library={library} onBusy={onBusy} onChange={(patch) => onChange({ ...block, ...patch })} onReset={!def.initial.image && block.image ? () => onChange({ ...block, image: "", focus: [50, 50] }) : undefined} />
      )}
      <div className="group-body">
        {def.fields.map((f) => (
          <label className="field" key={f.key}>
            <span>{f.label}</span>
            {f.rows ? (
              <textarea rows={f.rows} maxLength={LIMITS[f.key]} value={block[f.key]} onChange={(e) => onChange({ ...block, [f.key]: e.target.value })} />
            ) : (
              <input maxLength={LIMITS[f.key]} value={block[f.key]} onChange={(e) => onChange({ ...block, [f.key]: e.target.value })} />
            )}
          </label>
        ))}
      </div>
      {def.hint && <p className="group-footer">{def.hint}</p>}
    </div>
  );
}

/** Suppression en deux touches, pour éviter l'erreur. */
function RemoveRow({ label, onRemove }: { label: string; onRemove: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <button type="button" className="row add-row destructive-text" onClick={() => (sure ? onRemove() : setSure(true))}>
      <Trash2 size={17} /> {sure ? "Toucher encore pour supprimer" : label}
    </button>
  );
}

/** Aperçu de la photo telle que sur le site : on la fait glisser pour la cadrer. */
function PhotoEditor({
  image,
  focus,
  shape,
  library,
  caption,
  onChange,
  onBusy,
  onReset,
}: {
  image: string;
  focus: Focus;
  shape: "slide" | "special" | "block" | "pill";
  library: Library;
  caption?: { kicker: string; title: string; text: string; cta: string };
  onChange: (patch: { image?: string; focus?: Focus }) => void;
  onBusy: (busy: boolean) => void;
  /** Photo facultative : retour à la photo automatique. */
  onReset?: () => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: Focus } | null>(null);

  // La feuille se ferme en glissant vers le bas : pas depuis la photo.
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const stop = (e: TouchEvent) => e.stopPropagation();
    el.addEventListener("touchstart", stop, { passive: true });
    return () => el.removeEventListener("touchstart", stop);
  }, []);

  const clamp = (n: number) => Math.min(100, Math.max(0, n));
  function move(e: React.PointerEvent) {
    const img = frame.current?.querySelector("img");
    if (!drag.current || !img?.naturalWidth) return;
    // Partie de la photo cachée par le cadre, dans chaque sens.
    const scale = Math.max(img.clientWidth / img.naturalWidth, img.clientHeight / img.naturalHeight);
    const hiddenX = img.naturalWidth * scale - img.clientWidth;
    const hiddenY = img.naturalHeight * scale - img.clientHeight;
    const [x, y] = drag.current.from;
    onChange({
      focus: [
        hiddenX > 1 ? clamp(x - ((e.clientX - drag.current.x) / hiddenX) * 100) : x,
        hiddenY > 1 ? clamp(y - ((e.clientY - drag.current.y) / hiddenY) * 100) : y,
      ],
    });
  }
  function key(e: React.KeyboardEvent) {
    const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key];
    if (!step) return;
    e.preventDefault();
    onChange({ focus: [clamp(focus[0] + step[0]), clamp(focus[1] + step[1])] });
  }
  const choose = (next: string) => {
    onChange({ image: next, focus: [50, 50] });
    setChoosing(false);
  };

  return (
    <div className="home-photo">
      <div className={`home-card is-${shape}`}>
        <div
          ref={frame}
          className={`home-frame ${image ? "" : "empty"}`}
          role="group"
          tabIndex={image ? 0 : -1}
          aria-label="Cadrage de la photo : glissez, ou utilisez les flèches"
          onKeyDown={key}
          onPointerDown={(e) => {
            if (!image) return;
            drag.current = { x: e.clientX, y: e.clientY, from: focus };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={move}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        >
          {/* Photo d'origine, sans optimisation : sa vraie taille sert au cadrage. */}
          {image ? <img src={image} alt="" draggable={false} style={{ objectPosition: `${focus[0]}% ${focus[1]}%` }} /> : <Images size={34} />}
        </div>
        {caption && (
          <div className="home-caption" aria-hidden="true">
            {caption.kicker && <small>{caption.kicker}</small>}
            <strong>{caption.title || "Votre titre"}</strong>
            {caption.text && <p>{caption.text}</p>}
            <span>{caption.cta || "Bouton"}</span>
          </div>
        )}
      </div>
      {image && <p className="home-tip">Faites glisser la photo pour la cadrer</p>}
      <ImageField value={image} label="Photo" preview={false} onBusy={onBusy} onChange={choose} />
      <button type="button" className="btn tinted" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
        <Images size={18} /> Prendre parmi mes photos
      </button>
      {onReset && (
        <button type="button" className="btn plain" onClick={onReset}>
          Revenir à la photo automatique
        </button>
      )}
      {choosing && (
        <div className="home-library" role="group" aria-label="Photos de la boutique">
          {library.map((p) => (
            <button key={p.image} type="button" aria-label={p.name} aria-pressed={p.image === image} onClick={() => choose(p.image)}>
              <Photo src={p.image} sizes="110px" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
