/** Adresse publique du site, utilisée pour le SEO et les liens absolus. */
export const siteUrl = (
  process.env.APP_ORIGIN || "https://www.boucheriedufaubourg-amiens.com"
).replace(/\/$/, "");

/** Itinéraire vers la boutique (fonctionne sur iPhone, Android et ordinateur). */
export const directionsUrl = (address: string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;

export const telHref = (phone: string) => `tel:${phone.replace(/[^+\d]/g, "")}`;

/**
 * Fiche de la boutique sur Google Maps (nom + adresse exacte) : ouvre
 * l'application Plans/Maps sur téléphone, le site sur ordinateur.
 */
export const placeUrl = (name: string, address: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name}, ${address}`)}`;

/** Bouton « Laisser un avis » : lien de la fiche Google, sinon la fiche sur Maps. */
export const reviewUrl = (settings: { googleReview?: string; name: string; address: string }) =>
  settings.googleReview || placeUrl(settings.name, settings.address);
