import type { Metadata } from "next";
import { OffersSignup } from "@/components/site/offers";

export const metadata: Metadata = {
  title: "Recevez nos offres",
  description: "Arrivages, promotions et catalogue des fêtes : recevez les offres de votre boucher par e-mail.",
  alternates: { canonical: "/offres" },
};

/** Inscription aux offres par e-mail (lien du QR code affiché en boutique). */
export default function Offres() {
  return (
    <div className="page narrow">
      <header className="page-head">
        <span className="eyebrow">Offres par e-mail</span>
        <h1>Ne ratez plus nos bonnes affaires</h1>
        <p>
          Arrivages, promotions, barbecue, catalogue des fêtes : recevez les nouvelles de votre boucher directement par
          e-mail.
        </p>
      </header>
      <section className="card">
        <OffersSignup />
        <p className="offers-note">
          Un e-mail de confirmation vous est envoyé. Désinscription en un clic dans chaque e-mail ; votre adresse ne sert
          qu’à la boucherie et n’est jamais transmise.
        </p>
      </section>
    </div>
  );
}
