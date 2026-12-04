import type { Metadata } from "next";
import { UnsubscribeButton } from "@/components/site/offers";

export const metadata: Metadata = { title: "Se désinscrire", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Lien « Se désinscrire » des e-mails : un bouton, sans connexion. */
export default async function Unsubscribe({ searchParams }: { searchParams: Promise<{ e?: string; t?: string; c?: string }> }) {
  const { e = "", t = "", c = "" } = await searchParams;
  const query = new URLSearchParams({ e, t, ...(c ? { c } : {}) }).toString();
  return (
    <div className="page narrow">
      <header className="page-head">
        <span className="eyebrow">Offres par e-mail</span>
        <h1>Se désinscrire</h1>
        <p>Vous ne recevrez plus nos offres et nouveautés. Les e-mails de suivi de vos commandes continuent normalement.</p>
      </header>
      <UnsubscribeButton query={query} />
    </div>
  );
}
