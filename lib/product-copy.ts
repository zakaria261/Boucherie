// Descriptions commerciales des fiches produits, rédigées pour la boutique.
// Elles remplacent le texte de départ, identique partout ; un texte écrit
// depuis l'app n'est jamais écrasé (voir withCopy).
import type { Product } from "./types";

/** Texte de départ du catalogue, avant personnalisation. */
export const GENERIC_DESCRIPTION =
  "Sélectionné et préparé avec soin par nos artisans bouchers. Une belle pièce pour retrouver le plaisir de cuisiner et de partager.";

/** Identifiant du produit → description. */
export const productCopy: Record<string, string> = {
  // Bœuf
  "côte-à-l-os-maturé":
    "Une pièce d’exception aux saveurs intensifiées par la maturation, alliant caractère, tendreté et plaisir gastronomique.",
  "faux-filet-maturé":
    "Une viande de caractère à la tendreté remarquable et aux arômes développés, pour une dégustation digne des grandes tables.",
  "côte-à-l-os":
    "Généreuse et savoureuse, la pièce incontournable des amateurs de belle viande, à partager autour d’une table conviviale.",
  "basse-côte": "Une viande généreusement persillée, idéale pour des grillades juteuses et pleines de saveurs.",
  jarret: "Une viande qui devient délicieusement fondante après une cuisson lente, parfaite pour vos mijotés traditionnels.",
  jumeau: "Un morceau authentique qui révèle toute sa tendreté dans vos recettes mijotées et plats familiaux.",
  macreuse: "Une viande savoureuse qui se révèle au fil d’une cuisson douce, pour des plats riches en goût.",
  paleron: "L’incontournable des plats mijotés, apprécié pour son fondant exceptionnel et sa générosité en bouche.",
  "collier-de-bœuf": "Un morceau de caractère qui sublime vos sauces, tajines et recettes traditionnelles.",
  "tende-de-tranche": "Une viande maigre et tendre, idéale pour de délicieux steaks ou des émincés gourmands.",
  bifteck: "Toute la simplicité d’une belle viande de bœuf, à saisir à la poêle pour un plaisir gourmand au quotidien.",
  rumsteak: "Une pièce tendre et savoureuse qui séduira les amateurs de viande grillée.",
  merlan: "Un morceau de connaisseur, particulièrement apprécié pour sa finesse et sa délicate tendreté.",
  "filet-de-bœuf": "La noblesse du bœuf dans une pièce d’une tendreté exceptionnelle, idéale pour vos plus belles occasions.",
  "plat-de-côtes":
    "Une viande généreuse qui libère toute la richesse de ses saveurs dans vos bouillons et plats mijotés.",
  "viande-hachée":
    "Le goût authentique du bœuf pour des burgers généreux, des boulettes gourmandes et toutes vos recettes maison.",
  "brochette-filet-de-rumsteck":
    "De généreux morceaux de rumsteck, pour des brochettes tendres, juteuses et délicieusement grillées.",
  "steak-de-kefta": "Un steak gourmand aux notes épicées, pour donner du caractère à vos burgers et grillades.",
  kefta: "Un mariage savoureux entre viande de bœuf et épices, inspiré des traditions culinaires orientales.",
  "merguez-maison":
    "Toute la signature de nos artisans bouchers dans une merguez généreuse, parfumée et délicatement relevée.",
  "bavette-d-aloyau-93cc8e68":
    "Une viande aux fibres généreuses et au goût prononcé, incontournable pour les véritables amateurs de bœuf.",
  "hampe-87490de7":
    "Un morceau de connaisseur au caractère affirmé, qui révèle toute sa gourmandise lorsqu’il est rapidement saisi.",
  "tournedos-filet-de-b-uf-3f0a039c":
    "L’élégance du filet de bœuf dans une pièce raffinée et délicatement fondante, pour un véritable moment d’exception.",

  // Volailles
  "brochette-de-poulet-provençale":
    "Retrouvez les saveurs ensoleillées de la Provence dans une brochette gourmande et délicatement parfumée.",
  "brochette-de-poulet-légume":
    "De tendres morceaux de poulet associés à des légumes colorés, pour des grillades aussi gourmandes que généreuses.",
  "brochette-de-dinde-ail-des-ours":
    "La douceur de la dinde sublimée par les notes aromatiques de l’ail des ours, pour une grillade pleine de finesse.",
  "émincé-de-poulet-curry":
    "Un poulet tendre aux notes chaleureuses de curry, pour un repas gourmand qui invite au voyage.",
  "émincé-de-poulet-chili-thaï":
    "Une alliance audacieuse de saveurs asiatiques et de notes relevées, pour réveiller vos papilles.",
  "émincé-de-poulet-thym-citron":
    "La fraîcheur du citron rencontre les notes aromatiques du thym dans une préparation légère et savoureuse.",
  "émincé-de-poulet-miel-persillé":
    "Une délicieuse harmonie entre la douceur du miel et les notes parfumées du persil.",
  "émincé-de-poulet-curry-coco":
    "L’onctuosité de la noix de coco associée aux saveurs du curry, pour une escapade gourmande et exotique.",
  "émincé-de-poulet-boursin":
    "Une préparation gourmande aux notes crémeuses et aromatiques, idéale pour un repas réconfortant.",
  "émincé-de-poulet-paprika-légume":
    "Un mélange coloré et savoureux, où la douceur du paprika sublime le poulet et les légumes.",
  "émincé-de-poulet-piment":
    "Une préparation pleine de caractère, spécialement pensée pour les amateurs de saveurs relevées.",
  "émincé-de-poulet-tandoori-masala":
    "Un voyage au cœur des saveurs indiennes, avec un poulet délicatement enrobé d’épices parfumées.",
  "émincé-de-poulet-orientale":
    "Des saveurs chaleureuses et parfumées qui vous transportent au cœur de la cuisine orientale.",
  "saucisse-andalouse":
    "Une saucisse aux accents du Sud, généreusement parfumée pour des grillades pleines de caractère.",
  "saucisse-provençale":
    "Toute la gourmandise des saveurs méditerranéennes dans une saucisse délicatement aromatique.",
  "saucisse-de-volaille-saveur-chorizo":
    "Retrouvez le caractère épicé du chorizo dans une saucisse de volaille gourmande et originale.",
  "saucisse-fumé": "Des notes fumées et une saveur généreuse, parfaites pour apporter du caractère à vos repas.",
  "boudin-blanc": "Une spécialité à la texture délicate et aux saveurs douces, idéale pour vos repas raffinés.",
  "saucisse-fromage":
    "Une saucisse irrésistiblement gourmande aux notes fondantes de fromage, pour le plaisir des petits et des grands.",
  "saucisse-nature":
    "Le plaisir d’une saucisse savoureuse et authentique, idéale à la poêle, au barbecue ou à la plancha.",

  // Veau
  "brochette-de-veau-légume":
    "La finesse du veau associée à des légumes colorés, pour des grillades tendres et raffinées.",
  "chipolata-de-veau":
    "Une chipolata délicatement savoureuse qui révèle toute la douceur du veau à chaque bouchée.",
  "jarret-de-veau":
    "Une pièce généreuse qui dévoile un fondant incomparable après une cuisson lente, idéale pour un osso buco gourmand.",
  "foie-de-veau":
    "Un mets apprécié des connaisseurs pour sa texture délicate et la finesse de ses saveurs.",
  "collier-de-veau":
    "Un morceau authentique qui apporte tendreté et richesse aromatique à vos recettes mijotées.",
  "filet-de-veau":
    "Une pièce noble à la tendreté remarquable, parfaite pour offrir une touche gastronomique à vos repas.",
  "entrecôte-de-veau":
    "Une belle pièce à la chair délicate et savoureuse, pour un plaisir gourmand tout en finesse.",
  "poitrine-de-veau":
    "Une viande généreuse qui révèle toute sa gourmandise lorsqu’elle est lentement mijotée ou rôtie.",
  "escalope-de-veau":
    "Fine, tendre et délicate, l’alliée incontournable de vos recettes gourmandes, de l’escalope milanaise aux sauces crémeuses.",
  "quasi-de-veau":
    "Un morceau raffiné à la chair tendre et savoureuse, idéal pour une dégustation tout en délicatesse.",

  // Agneau
  "tranche-d-épaule-marinée":
    "Le caractère de l’agneau sublimé par une marinade parfumée à l’ail des ours, pour une dégustation généreuse et aromatique.",
  "foie-d-agneau":
    "Une spécialité authentique aux saveurs affirmées, particulièrement appréciée des amateurs d’abats.",
  souris: "Lentement confite, cette pièce révèle une chair irrésistiblement fondante qui se détache délicatement de l’os.",
  poitrine: "Un morceau généreux et savoureux, idéal pour des grillades dorées ou des plats mijotés riches en goût.",
  "côte-d-agneau":
    "Une pièce incontournable à la chair tendre et aux saveurs délicates, sublimée par une cuisson au gril.",
  collier: "Toute l’authenticité de l’agneau dans un morceau qui révèle son fondant au cœur de vos tajines et mijotés.",
  épaule: "Généreuse et parfumée, une pièce à rôtir ou à confire lentement pour des moments de partage inoubliables.",
  gigot: "La pièce emblématique des grandes tablées, appréciée pour sa chair savoureuse et son incomparable convivialité.",
};

/** Mentions affichées sur la photo. La « pièce d'exception » vient du catalogue de départ. */
export const productBadges: Record<string, string> = {
  "merguez-maison": "La signature du Faubourg",
  "hampe-87490de7": "Le choix des connaisseurs",
  "émincé-de-poulet-miel-persillé": "La pause gourmande",
  "tournedos-filet-de-b-uf-3f0a039c": "Sélection prestige",
};

type Copied = Pick<Product, "id" | "description" | "badge">;

/**
 * Produit avec sa description et sa mention, ou null si rien ne change. Seuls
 * les champs vides ou restés au texte de départ sont remplis.
 */
export function withCopy<T extends Copied>(product: T): T | null {
  const id = product.id.normalize("NFC");
  const current = product.description.trim();
  const description =
    productCopy[id] && (!current || current === GENERIC_DESCRIPTION) ? productCopy[id] : product.description;
  const badge =
    productBadges[id] && (!product.badge || product.badge === "Fait maison") ? productBadges[id] : product.badge;
  if (description === product.description && badge === product.badge) return null;
  return { ...product, description, badge };
}
