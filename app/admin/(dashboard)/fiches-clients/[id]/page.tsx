import { notFound } from "next/navigation";
import { requireAdminPage } from "@/lib/server/security";
import { customerFile } from "@/lib/server/customer-admin";
import { CustomerFileScreen } from "@/components/admin/customers";

export const metadata = { title: "Fiche client" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminPage();
  const file = await customerFile((await params).id);
  if (!file) notFound();
  return <CustomerFileScreen initial={file} owner={admin.role === "owner"} />;
}
