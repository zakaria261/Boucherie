import type { Metadata } from "next";
import { MyOrders } from "@/components/site/my-orders";

export const metadata: Metadata = {
  title: "Mes commandes",
  robots: { index: false, follow: true },
};

export default function MesCommandes() {
  return (
    <div className="page narrow">
      <header className="page-head">
        <span className="eyebrow">Mon espace</span>
        <h1>Mes commandes</h1>
        <p>Suivez vos commandes en cours et retrouvez votre historique, sur tous vos appareils.</p>
      </header>
      <MyOrders />
    </div>
  );
}
