import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/server/security";
import { getStatistics } from "@/lib/server/analytics";
import { StatsScreen, StatsSkeleton } from "@/components/admin/stats";

export const metadata = { title: "Statistiques" };

export default async function StatisticsPage() {
  const admin = await requireAdminPage();
  // Chiffre d'affaires et fréquentation : réservé au propriétaire.
  if (admin.role !== "owner") redirect("/admin");
  return (
    <Suspense fallback={<StatsSkeleton />}>
      <StatsData />
    </Suspense>
  );
}

async function StatsData() {
  return <StatsScreen initial={await getStatistics()} />;
}
