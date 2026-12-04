import { notFound, redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/server/security";
import { getProducts, getPromotions, getSettings, promotionLive } from "@/lib/server/db";
import { campaignReport, campaignsOverview, getCampaign } from "@/lib/server/marketing";
import { CampaignEditor, CampaignReport } from "@/components/admin/campaigns";

export const metadata = { title: "Campagne e-mail" };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminPage();
  if (admin.role !== "owner") redirect("/admin/publications");
  const { id } = await params;
  const settings = await getSettings();
  const shop = { name: settings.name, address: settings.address, phone: settings.phone };
  const campaign = id === "nouvelle" ? null : await getCampaign(id);
  if (id !== "nouvelle" && !campaign) notFound();

  if (campaign && campaign.status !== "brouillon") {
    const report = await campaignReport(campaign.id);
    if (!report) notFound();
    return <CampaignReport initial={report} shop={shop} />;
  }

  const [products, promotions, { counts }] = await Promise.all([getProducts(), getPromotions(), campaignsOverview()]);
  const published = products.filter((p) => p.published);
  return (
    <CampaignEditor
      initial={campaign ?? null}
      counts={counts}
      shop={shop}
      products={published.map(({ id, name, image, description, price, unit }) => ({ id, name, image, description, price, unit }))}
      promotions={promotions
        .filter((p) => promotionLive(p))
        .flatMap((p) => {
          const product = products.find((x) => x.id === p.productId);
          return product
            ? [{ id: p.id, productId: p.productId, productName: product.name, price: p.price, unit: product.unit, endsAt: p.endsAt, image: product.image }]
            : [];
        })}
    />
  );
}
