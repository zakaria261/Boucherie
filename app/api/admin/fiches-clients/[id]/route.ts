import { actor, authorize, authorizeRead, fail, HttpError, jsonBody } from "@/lib/server/security";
import { customerFile, removeCustomer, updateCustomer } from "@/lib/server/customer-admin";

export const runtime = "nodejs";
type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  try {
    await authorizeRead();
    const file = await customerFile((await params).id);
    if (!file) throw new HttpError(404, "Fiche introuvable.");
    return Response.json(file, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return fail(error);
  }
}

/** Corrige les coordonnées. */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const admin = await authorize(request);
    await updateCustomer((await params).id, await jsonBody(request, 2000), actor(admin));
    return Response.json(await customerFile((await params).id));
  } catch (error) {
    return fail(error);
  }
}

/** Supprime la fiche (propriétaire seulement). */
export async function DELETE(request: Request, { params }: Params) {
  try {
    const admin = await authorize(request, "owner");
    await removeCustomer((await params).id, actor(admin));
    return Response.json({ ok: true });
  } catch (error) {
    return fail(error);
  }
}
