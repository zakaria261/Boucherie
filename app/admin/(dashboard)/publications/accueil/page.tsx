import { requireAdminPage } from "@/lib/server/security";
import { getProducts } from "@/lib/server/db";
import { getHome, shopState } from "@/lib/server/home";
import { HomeEditor } from "@/components/admin/home-editor";

export const metadata = { title: "Accueil du site" };

export default async function HomeContentPage() {
  await requireAdminPage();
  const [home, shop, products] = await Promise.all([getHome(), shopState(), getProducts(true)]);
  const photos = [...new Map(products.filter((p) => p.image).map((p) => [p.image, { image: p.image, name: p.name }])).values()];
  return <HomeEditor initial={home} shop={shop} photos={photos} />;
}
