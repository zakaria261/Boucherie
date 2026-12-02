import { getOrderById, saveOrder } from "@/lib/server/db";
import { emailOrder, type OrderEmailEvent } from "@/lib/server/mail";
import { authorize, fail, HttpError } from "@/lib/server/security";

export const runtime = "nodejs";

/** Renvoie au client l'e-mail de l'étape en cours de sa commande. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await authorize(request);
    const order = await getOrderById((await params).id);
    if (!order) throw new HttpError(404, "Commande introuvable.");
    if (!order.email) throw new HttpError(409, "Ce client n’a pas donné d’adresse e-mail.");
    const event: OrderEmailEvent =
      order.status === "Demande reçue" || order.status === "En attente de validation" ? "reçue" : order.status;
    const delivery = await emailOrder(order, event, { resend: true });
    if (delivery !== "sent")
      throw new HttpError(502, delivery === "not-configured" ? "L’envoi des e-mails n’est pas configuré." : "L’e-mail n’a pas pu partir. Réessayez.");
    order.emails = { ...order.emails, [event]: "sent" };
    await saveOrder(order);
    return Response.json({ order });
  } catch (error) {
    return fail(error);
  }
}
