import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/server/security";
import { campaignsOverview } from "@/lib/server/marketing";
import { CampaignsScreen } from "@/components/admin/campaigns";

export const metadata = { title: "Campagnes e-mail" };

export default async function CampaignsPage() {
  const admin = await requireAdminPage();
  // Écrire à toute la clientèle : réservé au propriétaire.
  if (admin.role !== "owner") redirect("/admin/publications");
  return <CampaignsScreen initial={await campaignsOverview()} />;
}
