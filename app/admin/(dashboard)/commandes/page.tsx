import { Suspense } from "react";
import { requireAdminPage } from "@/lib/server/security";
import { OrdersScreen } from "@/components/admin/orders";

export const metadata = { title: "Commandes" };

export default async function OrdersPage() {
  const admin = await requireAdminPage();
  return (
    <Suspense>
      <OrdersScreen owner={admin.role === "owner"} />
    </Suspense>
  );
}
