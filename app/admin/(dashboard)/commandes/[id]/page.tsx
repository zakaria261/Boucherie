import { notFound } from "next/navigation";
import { requireAdminPage } from "@/lib/server/security";
import { getOrderById, getSettings } from "@/lib/server/db";
import { OrderDetail } from "@/components/admin/order-detail";
import { getCustomerByEmail } from "@/lib/server/customer-records";

export const metadata = { title: "Commande" };

export default async function OrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const admin = await requireAdminPage();
  const order = await getOrderById((await params).id);
  if (!order) notFound();
  return <OrderDetail
      initial={order}
      shopName={(await getSettings()).name}
      owner={admin.role === "owner"}
      customerId={order.email ? (await getCustomerByEmail(order.email))?.id : undefined}
    />;
}
