import { Suspense } from "react";
import { requireAdminPage } from "@/lib/server/security";
import { getProducts, getQuotes, getSettings } from "@/lib/server/db";
import { quoteStatus } from "@/lib/server/quotes";
import { subscriptionCount } from "@/lib/server/push";
import { launchChecklist } from "@/lib/server/launch";
import { getSiteSummary } from "@/lib/server/analytics";
import { Today, TodaySkeleton } from "@/components/admin/today";

export const metadata = { title: "Aujourd’hui" };

export default async function TodayPage() {
  const admin = await requireAdminPage();
  // L'écran s'affiche tout de suite (squelette), les données arrivent ensuite.
  return (
    <Suspense fallback={<TodaySkeleton />}>
      <TodayData owner={admin.role === "owner"} />
    </Suspense>
  );
}

async function TodayData({ owner }: { owner: boolean }) {
  const [products, checklist, subscribers, quotes, settings, site] = await Promise.all([
    getProducts(true),
    launchChecklist(),
    subscriptionCount(),
    getQuotes(),
    getSettings(),
    // Chiffres du site et de la boutique : réservés au propriétaire.
    owner ? getSiteSummary() : null,
  ]);
  const lowStock = products.filter(
    (p) =>
      p.published &&
      p.stock !== null &&
      (p.stock === 0 || p.stock <= (p.unit === "kg" ? 1000 : p.unit === "100g" ? 300 : 2)),
  );
  return (
    <Today
      lowStock={lowStock}
      checklist={checklist
        .filter((c) => !c.done && c.href && c.label.startsWith("Horaires"))
        .map(({ href }) => ({ label: "Vérifier les horaires d’ouverture", href: href! }))}
      pushReady={subscribers > 0}
      quotesPending={quotes.filter((q) => ["Demande reçue", "En étude", "Accepté"].includes(quoteStatus(q))).length}
      pickup={settings.pickup}
      site={site}
    />
  );
}
