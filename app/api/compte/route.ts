import { fail, HttpError, jsonBody, sameOrigin } from "@/lib/server/security";
import { currentCustomer, customerOrders, requestCode, signIn, signOut } from "@/lib/server/customers";

export const runtime = "nodejs";

/** Espace client : e-mail connecté et toutes ses commandes. */
export async function GET() {
  try {
    const email = await currentCustomer();
    if (!email) return Response.json({ email: null, orders: [] });
    return Response.json({ email, orders: await customerOrders(email) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(error);
  }
}

/**
 * { action: "code", email } → envoie un code par e-mail ;
 * { action: "connexion", email, code } → ouvre la session ;
 * { action: "deconnexion" } → ferme la session.
 */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const body = await jsonBody(request, 2000);
    if (body.action === "code") {
      const email = await requestCode(body.email);
      return Response.json({ email });
    }
    if (body.action === "connexion") {
      const email = await signIn(body.email, body.code);
      return Response.json({ email, orders: await customerOrders(email) });
    }
    if (body.action === "deconnexion") {
      await signOut();
      return Response.json({ email: null });
    }
    throw new HttpError(400, "Action inconnue.");
  } catch (error) {
    return fail(error);
  }
}
