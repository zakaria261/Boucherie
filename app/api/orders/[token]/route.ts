import { getOrder, saveOrder } from "@/lib/server/db";
import { changeStatus, publicOrder } from "@/lib/server/orders";
import { emailOrder } from "@/lib/server/mail";
import { pushAll } from "@/lib/server/push";
import { refreshSite } from "@/lib/server/refresh";
import { fail, HttpError, jsonBody, sameOrigin } from "@/lib/server/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Résumé d'une commande à partir de son lien de suivi secret. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const order = /^[a-f0-9]{48}$/.test(token)
    ? await getOrder(token)
    : undefined;
  if (!order)
    return Response.json({ error: "Commande introuvable." }, { status: 404 });
  return Response.json(
    publicOrder(order),
    {
      headers: {
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      },
    },
  );
}

/**
 * Le client annule sa demande lui-même, tant que la boucherie ne l'a pas
 * acceptée (au-delà, il doit appeler : la préparation a peut-être commencé).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    sameOrigin(request);
    const { token } = await params;
    const body = await jsonBody(request, 1000);
    if (body.action !== "annuler") throw new HttpError(400, "Action inconnue.");
    const order = /^[a-f0-9]{48}$/.test(token) ? await getOrder(token) : undefined;
    if (!order) throw new HttpError(404, "Commande introuvable.");
    if (order.status !== "Demande reçue" && order.status !== "En attente de validation")
      throw new HttpError(
        409,
        "Votre commande est déjà acceptée par la boucherie : appelez-nous pour la modifier ou l’annuler.",
      );
    const next = await changeStatus(order.id, "Annulée", order.updatedAt, undefined, "client");
    const [mail] = await Promise.all([
      emailOrder(next, "Annulée").catch(() => "failed" as const),
      pushAll({
        title: `Demande annulée par le client ${next.id}`,
        body: `${next.name} a annulé sa demande.`,
        url: `/admin/commandes/${next.id}`,
        tag: next.id,
      }).catch(() => "failed"),
    ]);
    next.emails = { ...next.emails, Annulée: mail };
    await saveOrder(next);
    refreshSite();
    return Response.json(publicOrder(next));
  } catch (error) {
    return fail(error);
  }
}
