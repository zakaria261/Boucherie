import { refreshSite } from "@/lib/server/refresh";
import { saveOrder } from "@/lib/server/db";
import { statuses, type OrderStatus } from "@/lib/types";
import { actor, authorize, fail, HttpError, jsonBody } from "@/lib/server/security";
import { changeStatus } from "@/lib/server/orders";
import { notifyStatusUpdate } from "@/lib/server/whatsapp";
import { emailOrder } from "@/lib/server/mail";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await authorize(request);
    const { id } = await params;
    const body = await jsonBody(request);
    if (!(statuses as readonly unknown[]).includes(body.status))
      throw new HttpError(400, "Statut invalide.");
    const order = await changeStatus(
      id,
      body.status as OrderStatus,
      body.updatedAt,
      body.paidAmount,
      actor(admin),
    );
    order.whatsappNotifications = {
      owner: order.whatsappNotifications?.owner || "not-configured",
      customer: order.whatsappNotifications?.customer || "not-requested",
      status: await notifyStatusUpdate(order).catch(() => "failed" as const),
    };
    order.emails = {
      ...order.emails,
      [order.status]: await emailOrder(order, order.status).catch(() => "failed" as const),
    };
    await saveOrder(order);
    refreshSite();
    return Response.json({ order });
  } catch (error) {
    return fail(error);
  }
}
