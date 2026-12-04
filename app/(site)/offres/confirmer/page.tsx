import type { Metadata } from "next";
import Link from "next/link";
import { confirmSubscription } from "@/lib/server/marketing";

export const metadata: Metadata = { title: "Inscription aux offres", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ConfirmOffers({ searchParams }: { searchParams: Promise<{ e?: string; t?: string }> }) {
  const { e = "", t = "" } = await searchParams;
  const ok = await confirmSubscription(e, t);
  return (
    <div className="page narrow">
      <header className="page-head">
        <span className="eyebrow">Offres par e-mail</span>
        <h1>{ok ? "C’est confirmé, merci !" : "Lien non valide"}</h1>
        <p>
          {ok
            ? "Vous recevrez nos prochaines offres et nouveautés. Chaque e-mail contient un lien pour vous désinscrire en un clic."
            : "Ce lien de confirmation n’est pas valide. Inscrivez-vous de nouveau, un nouveau lien vous sera envoyé."}
        </p>
      </header>
      <p>
        <Link className="button primary" href={ok ? "/boutique" : "/offres"}>
          {ok ? "Voir la boutique" : "M’inscrire"}
        </Link>
      </p>
    </div>
  );
}
