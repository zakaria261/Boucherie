import { authorizeRead, fail } from "@/lib/server/security";
import { listCustomers } from "@/lib/server/customer-admin";

export const runtime = "nodejs";

/** Fiches clients avec leurs chiffres clés. */
export async function GET() {
  try {
    await authorizeRead();
    return Response.json({ customers: await listCustomers() }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return fail(error);
  }
}
