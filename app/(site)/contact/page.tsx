import type { Metadata } from "next";
import { Mail, MapPin, MessageCircle, Navigation, Phone, Star } from "lucide-react";
import { getSettings } from "@/lib/server/db";
import { getHome } from "@/lib/server/home";
import { OpeningHours } from "@/components/site/hours";
import { directionsUrl, placeUrl, reviewUrl, telHref } from "@/lib/site";
import { whatsappLink } from "@/lib/whatsapp";
import { SocialLinks, SocialTiles } from "@/components/site/social-links";

export const metadata: Metadata = {
  title: "Contact et accès",
  description:
    "Adresse, horaires et téléphone de la Boucherie du Faubourg, 6 rue d’Abbeville à Amiens.",
  alternates: { canonical: "/contact" },
};

export default async function Contact() {
  const s = await getSettings();
  const { faq } = await getHome();
  const whatsapp = whatsappLink(
    s.whatsapp,
    "Bonjour, j’ai une question pour la Boucherie du Faubourg.",
  );
  return (
    <div className="page">
      <header className="page-head">
        <span className="eyebrow">Nous trouver</span>
        <h1>Contact et accès</h1>
      </header>
      {Object.values(s.social).some(Boolean) && (
        <section className="social-band" aria-labelledby="reseaux-titre">
          <div>
            <h2 id="reseaux-titre">Suivez-nous</h2>
            <p>Arrivages, promotions et coulisses de la boucherie : abonnez-vous pour ne rien manquer.</p>
          </div>
          <SocialTiles links={s.social} />
        </section>
      )}
      <div className="contact-grid">
        <section className="card contact-card">
          <h2>{s.name}</h2>
          <ul className="contact-list">
            <li>
              <MapPin size={19} />
              <a href={placeUrl(s.name, s.address)} target="_blank" rel="noreferrer">
                {s.address}
              </a>
            </li>
            {s.phone && (
              <li>
                <Phone size={19} />
                <a href={telHref(s.phone)}>{s.phone}</a>
              </li>
            )}
            <li>
              <Mail size={19} />
              <a href={`mailto:${s.email}`}>{s.email}</a>
            </li>
            {whatsapp && (
              <li>
                <MessageCircle size={19} />
                <a href={whatsapp} target="_blank" rel="noreferrer">
                  Écrire sur WhatsApp
                </a>
              </li>
            )}
          </ul>
          <SocialLinks links={s.social} labelled />
          <a
            className="button primary full"
            href={directionsUrl(s.address)}
            target="_blank"
            rel="noreferrer"
          >
            <Navigation size={18} /> Itinéraire
          </a>
        </section>
        <OpeningHours pickup={s.pickup} note={s.hours} />
      </div>
      <section className="review-cta" aria-labelledby="avis-titre">
        <div className="review-stars" aria-hidden="true">
          {Array.from({ length: 5 }, (_, i) => (
            <Star key={i} size={26} fill="currentColor" strokeWidth={0} />
          ))}
        </div>
        <div>
          <h2 id="avis-titre">Votre avis compte</h2>
          <p>Vous avez aimé nos produits ou notre accueil ? Quelques mots sur Google nous aident énormément.</p>
        </div>
        <a className="button pill dark" href={reviewUrl(s)} target="_blank" rel="noreferrer">
          <Star size={17} aria-hidden="true" /> Laisser un avis Google
        </a>
      </section>
      <section className="block faq" id="questions">
        <h2>Questions fréquentes</h2>
        {faq.map((f) => (
          <details key={f.question}>
            <summary>{f.question}</summary>
            <p>{f.answer}</p>
          </details>
        ))}
      </section>
    </div>
  );
}
