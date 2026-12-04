import { Suspense } from "react";
import { requireAdminPage } from "@/lib/server/security";
import { OrdersScreen, OrdersSkeleton } from "@/components/admin/orders";

export const metadata = { title: "Commandes" };

export default async function OrdersPage() {
  const admin = await requireAdminPage();
  return (
    <Suspense fallback={<OrdersSkeleton />}>
      <OrdersScreen owner={admin.role === "owner"} />
    </Suspense>
  );
}
