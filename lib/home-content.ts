// Accueil du site, modifiable depuis l'app (Publications → Accueil du site) :
// grandes photos, spécialités, autres encarts et questions fréquentes.
// Ce fichier donne le contenu de départ et les règles d'affichage (fonctions
// pures, partagées par le site, le serveur et l'app).
import { faq as defaultFaq } from "./faq.ts";
import { plateaux as defaultPlateaux, type Plateau } from "./plateaux.ts";
import { money } from "./shop.ts";

/** Point de la photo gardé au centre du cadre, en % (gauche → droite, haut → bas). */
export type Focus = [number, number];
/**
 * « libre » : carte ajoutée depuis l'app. Les autres suivent la boutique :
 * masquées sans promotion, sans lot ou hors période de fêtes.
 */
export const cardKinds = ["libre", "fetes", "plateaux", "promotions", "lots", "liste"] as const;
export type CardKind = (typeof cardKinds)[number];
export type HomeCard = {
  id: string;
  kind: CardKind;
  visible: boolean;
  image: string;
  focus: Focus;
  kicker: string;
  title: string;
  text: string;
  cta: string;
  href: string;
};
export type HomeBlock = Pick<HomeCard, "id" | "image" | "focus" | "kicker" | "title" | "text">;
export type Question = { question: string; answer: string };
export type HomeContent = {
  version: number;
  slides: HomeCard[];
  specialties: HomeCard[];
  blocks: HomeBlock[];
  faq: Question[];
};

export const LIMITS = { kicker: 60, title: 80, text: 600, cta: 40, slides: 10, specialties: 12, faq: 12 } as const;
const center: Focus = [50, 50];
const card = (kind: CardKind, c: Omit<HomeCard, "id" | "kind" | "visible" | "focus">): HomeCard => ({
  id: kind,
  kind,
  visible: true,
  focus: center,
  ...c,
});

export type BlockField = { key: "kicker" | "title" | "text"; label: string; rows?: number; required?: boolean };
export type BlockDef = {
  id: string;
  /** Regroupement dans l'app. */
  group: "Accueil" | "Bas de l’accueil" | "Autres pages";
  label: string;
  photo: boolean;
  fields: BlockField[];
  /** Ce qui s'affiche quand un champ ou la photo reste vide. */
  hint?: string;
  initial: Omit<HomeBlock, "id" | "focus">;
};
const none = { image: "", kicker: "", title: "", text: "" };
const title = (label = "Titre"): BlockField => ({ key: "title", label, required: true });
const text = (label = "Texte", rows = 3): BlockField => ({ key: "text", label, rows, required: true });

export const blockDefs: BlockDef[] = [
  { id: "metier-1", group: "Accueil", label: "Notre métier, 1re partie", photo: true, fields: [title("Début de la phrase")], initial: { ...none, image: "/images/hero.jpg", title: "Le goût du métier," } },
  { id: "metier-2", group: "Accueil", label: "Notre métier, 2e partie", photo: true, fields: [title("Suite de la phrase")], initial: { ...none, image: "/images/cote-a-l-os-mature.jpg", title: "la découpe sur mesure" } },
  { id: "metier-3", group: "Accueil", label: "Notre métier, 3e partie", photo: true, fields: [title("Fin de la phrase")], initial: { ...none, image: "/images/merguez-maison.jpg", title: "et le plaisir d’être bien conseillé." } },
  { id: "specialites", group: "Accueil", label: "Titre des spécialités", photo: false, fields: [title()], initial: { ...none, title: "Nos spécialités" } },
  {
    id: "guide",
    group: "Accueil",
    label: "Guide des morceaux",
    photo: true,
    fields: [{ key: "kicker", label: "Petit texte au-dessus" }, title(), text("Texte", 4)],
    initial: {
      image: "/images/paleron.jpg",
      kicker: "Guide des morceaux",
      title: "Quel morceau pour quelle recette ?",
      text: "Où se trouve la bavette ? À quoi sert le paleron ? Explorez les morceaux du bœuf, de l’agneau et du veau, avec nos conseils de cuisson et les produits de la vitrine.",
    },
  },
  {
    id: "recettes",
    group: "Bas de l’accueil",
    label: "Recettes et conseils",
    photo: true,
    fields: [title(), { key: "text", label: "Texte", rows: 2 }],
    hint: "Photo ou texte vide : ceux de votre dernière recette.",
    initial: { ...none, title: "Recettes et conseils" },
  },
  {
    id: "retrait",
    group: "Bas de l’accueil",
    label: "Retrait en boutique",
    photo: true,
    fields: [title(), { key: "text", label: "Texte", rows: 2 }],
    hint: "Texte vide : l’adresse de la boutique.",
    initial: { ...none, image: "/images/artisan.jpg", title: "Retrait en boutique" },
  },
  {
    id: "professionnels",
    group: "Bas de l’accueil",
    label: "Professionnels",
    photo: true,
    fields: [title(), text("Texte", 2)],
    initial: {
      ...none,
      image: "/images/plateaux/charcuterie.jpg",
      title: "Professionnels",
      text: "Restaurants, traiteurs, associations : devis et commandes régulières.",
    },
  },
  {
    id: "barbecue",
    group: "Autres pages",
    label: "Page Barbecue",
    photo: true,
    fields: [{ key: "kicker", label: "Petit texte au-dessus" }, title(), text()],
    initial: {
      image: "/images/brochette-filet-de-rumsteck.jpg",
      kicker: "La sélection barbecue",
      title: "Barbecue",
      text: "Brochettes, merguez maison, saucisses et marinades préparées au comptoir. Dites-nous combien vous êtes, on vous conseille les quantités.",
    },
  },
  ...defaultPlateaux.map(
    (p): BlockDef => ({
      id: p.id,
      group: "Autres pages",
      label: `Plateau : ${p.name}`,
      photo: true,
      fields: [title("Nom du plateau"), text("Description", 5)],
      initial: { ...none, image: p.image, title: p.name, text: p.description },
    }),
  ),
];

export const defaultHome: HomeContent = {
  version: 1,
  slides: [
    card("fetes", {
      kicker: "Fêtes de fin d’année 2026",
      title: "Les fêtes se préparent au Faubourg",
      text: "Foies gras, volailles fermières, pièces d’exception : feuilletez notre catalogue et commandez à l’avance.",
      cta: "Feuilleter le catalogue",
      href: "/catalogue-des-fetes",
      image: "/images/cote-a-l-os-mature.jpg",
    }),
    card("plateaux", {
      kicker: "Commandez la veille pour le lendemain",
      title: "Plateaux à partager",
      text: "Fondue bourguignonne, pierrade et plancha nature ou marinée, plateau charcuterie : indiquez le nombre de personnes ou votre budget.",
      cta: "Composer mon plateau",
      href: "/plateaux-a-partager",
      image: "/images/plateaux/pierrade.jpg",
    }),
    card("promotions", {
      kicker: "Promotions du boucher",
      title: "",
      text: "Une sélection de nos morceaux à prix doux, dans la limite des quantités préparées.",
      cta: "Découvrir les offres",
      href: "/promotions",
      image: "",
    }),
    card("lots", {
      kicker: "Lots et marinades",
      title: "",
      text: "Des colis pour toute la famille et nos marinades maison, à retirer le lendemain en boutique.",
      cta: "Voir les lots",
      href: "/lots-et-marinades",
      image: "/images/lots-viandes.jpg",
    }),
  ],
  specialties: [
    card("plateaux", {
      kicker: "Commande la veille",
      title: "Plateaux à partager",
      text: "Fondue, pierrade et plancha, charcuterie : nous composons le plateau pour vos convives.",
      cta: "Composer mon plateau",
      href: "/plateaux-a-partager",
      image: "/images/plateaux/fondue.jpg",
    }),
    card("lots", {
      kicker: "Pour toute la famille",
      title: "Lots et marinades",
      text: "",
      cta: "Voir les lots",
      href: "/lots-et-marinades",
      image: "/images/emince-de-poulet-tandoori-masala.jpg",
    }),
    card("fetes", {
      kicker: "Catalogue 2026",
      title: "Fêtes de fin d’année",
      text: "Foies gras, volailles fermières, rôtis farcis : le catalogue se feuillette en ligne.",
      cta: "Feuilleter le catalogue",
      href: "/catalogue-des-fetes",
      image: "/images/cote-a-l-os-mature.jpg",
    }),
    card("liste", {
      kicker: "Comme au comptoir",
      title: "Ma liste de courses",
      text: "Écrivez votre liste librement : nous préparons tout et vous confirmons le prix.",
      cta: "Écrire ma liste",
      href: "/liste-de-courses",
      image: "/images/bifteck.jpg",
    }),
  ],
  blocks: blockDefs.map((d) => ({ id: d.id, focus: center, ...d.initial })),
  faq: defaultFaq,
};

/** Complète un contenu enregistré avec les encarts ajoutés depuis. */
export function mergeHome(saved: Partial<HomeContent>): HomeContent {
  return {
    version: saved.version || 1,
    slides: Array.isArray(saved.slides) ? saved.slides : defaultHome.slides,
    specialties: Array.isArray(saved.specialties) ? saved.specialties : defaultHome.specialties,
    blocks: defaultHome.blocks.map((b) => saved.blocks?.find((s) => s.id === b.id) || b),
    faq: Array.isArray(saved.faq) ? saved.faq : defaultHome.faq,
  };
}

/** État réel de la boutique, dont dépendent certaines cartes. */
export type ShopState = { festive: boolean; promoImage: string; promoCount: number; bestDiscount: number; lotPrice: number };

/** Pourquoi une carte visible ne s'affiche pas en ce moment (vide : elle s'affiche). */
export function pausedReason(kind: CardKind, shop: ShopState) {
  if (kind === "fetes" && !shop.festive) return "Catalogue des fêtes masqué";
  if (kind === "promotions" && !shop.promoCount) return "Aucune promotion en cours";
  if (kind === "lots" && !shop.lotPrice) return "Aucun lot visible";
  return "";
}

/** Titre, texte et photo calculés quand le champ est laissé vide. */
export function automatic(kind: CardKind, shop: ShopState): { title: string; text: string; image: string } {
  if (kind === "promotions")
    return {
      title: shop.bestDiscount >= 5 ? `Jusqu’à −${shop.bestDiscount} % cette semaine` : "Les promotions de la semaine",
      text: "",
      image: shop.promoImage || "/images/hero.jpg",
    };
  if (kind === "lots") {
    const price = money(shop.lotPrice).replace(",00", "");
    return {
      title: shop.lotPrice ? `Nos lots dès ${price}` : "Nos lots",
      text: shop.lotPrice
        ? `Des colis prêts à emporter dès ${price}, et nos viandes marinées maison.`
        : "Des colis prêts à emporter et nos viandes marinées maison.",
      image: "",
    };
  }
  return { title: "", text: "", image: "" };
}

/** Cartes réellement affichées sur le site, dans l'ordre. */
export function siteCards(cards: HomeCard[], shop: ShopState): HomeCard[] {
  return cards
    .filter((c) => c.visible && !pausedReason(c.kind, shop))
    .map((c) => {
      const auto = automatic(c.kind, shop);
      return { ...c, title: c.title || auto.title, text: c.text || auto.text, image: c.image || auto.image };
    });
}

export const block = (home: HomeContent, id: string) => home.blocks.find((b) => b.id === id)!;

export type SitePlateau = Plateau & { focus: Focus };
/** Plateaux avec le nom, la description et la photo choisis dans l'app. */
export const sitePlateaux = (home: HomeContent): SitePlateau[] =>
  defaultPlateaux.map((p) => {
    const b = block(home, p.id);
    return { ...p, name: b.title || p.name, description: b.text || p.description, image: b.image || p.image, focus: b.focus };
  });

/** Déplace un élément à une autre place de la liste. */
export function placeAt<T extends { id: string }>(list: T[], item: T, position: number): T[] {
  const rest = list.filter((x) => x.id !== item.id);
  return [...rest.slice(0, position), item, ...rest.slice(position)];
}

/** Pages du site proposées comme destination d'un bouton. */
export const sitePages = [
  { label: "La boutique", href: "/boutique" },
  { label: "Boutique : bœuf", href: "/boutique?categorie=B%C5%93uf" },
  { label: "Boutique : volailles", href: "/boutique?categorie=Volailles" },
  { label: "Boutique : veau", href: "/boutique?categorie=Veau" },
  { label: "Boutique : agneau", href: "/boutique?categorie=Agneau" },
  { label: "Promotions", href: "/promotions" },
  { label: "Lots et marinades", href: "/lots-et-marinades" },
  { label: "Plateaux à partager", href: "/plateaux-a-partager" },
  { label: "Barbecue", href: "/barbecue" },
  { label: "Catalogue des fêtes", href: "/catalogue-des-fetes" },
  { label: "Ma liste de courses", href: "/liste-de-courses" },
  { label: "Recettes", href: "/recettes" },
  { label: "Guide des morceaux", href: "/morceaux" },
  { label: "Que cuisiner ?", href: "/que-cuisiner" },
  { label: "Actualités", href: "/actualites" },
  { label: "Fidélité", href: "/fidelite" },
  { label: "Professionnels", href: "/professionnels" },
  { label: "Notre maison", href: "/notre-maison" },
  { label: "Contact et horaires", href: "/contact" },
];
