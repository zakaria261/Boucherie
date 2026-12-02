import { requireAdminPage } from "@/lib/server/security";
import { listCustomers } from "@/lib/server/customer-admin";
import { CustomersScreen } from "@/components/admin/customers";

export const metadata = { title: "Clients" };

export default async function CustomersPage() {
  await requireAdminPage();
  return <CustomersScreen initial={await listCustomers()} />;
}
