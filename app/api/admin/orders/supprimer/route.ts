import { actor, authorize, fail, HttpError, jsonBody } from "@/lib/server/security";
import { deleteOrders } from "@/lib/server/orders";
import { refreshSite } from "@/lib/server/refresh";

export const runtime = "nodejs";

/** Supprime définitivement une ou plusieurs commandes (propriétaire seulement). */
export async function POST(request: Request) {
  try {
    const admin = await authorize(request, "owner");
    const body = await jsonBody(request, 20000);
    const ids = Array.isArray(body.ids) ? body.ids : [];
    if (!ids.length || ids.length > 200 || ids.some((id) => typeof id !== "string" || !/^[A-Z]{1,6}-[A-Z0-9]{4,16}$/.test(id)))
      throw new HttpError(400, "Sélection invalide.");
    const removed = await deleteOrders([...new Set(ids as string[])], actor(admin));
    refreshSite();
    return Response.json({ removed });
  } catch (error) {
    return fail(error);
  }
}
