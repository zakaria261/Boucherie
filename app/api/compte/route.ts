import { fail, HttpError, jsonBody, sameOrigin } from "@/lib/server/security";
import { accountView, currentCustomer, requestCode, setOffers, signIn, signOut, updateProfile } from "@/lib/server/customers";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "private, no-store" };

/** Espace client : profil, commandes et fidélité du client connecté. */
export async function GET() {
  try {
    const email = await currentCustomer();
    if (!email) return Response.json({ email: null, profile: null, orders: [], loyalty: { enabled: false } }, { headers: noStore });
    return Response.json(await accountView(email), { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}

/**
 * { action: "code", email } → envoie un code par e-mail ;
 * { action: "connexion", email, code } → ouvre la session ;
 * { action: "profil", firstName, lastName, phone } → met à jour « Mes informations » ;
 * { action: "offres", accept } → offres par e-mail (oui / non) ;
 * { action: "deconnexion" } → ferme la session.
 */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const body = await jsonBody(request, 2000);
    if (body.action === "code") return Response.json({ email: await requestCode(body.email) });
    if (body.action === "connexion") return Response.json(await accountView(await signIn(body.email, body.code)), { headers: noStore });
    if (body.action === "profil") {
      const email = await currentCustomer();
      if (!email) throw new HttpError(401, "Connectez-vous pour modifier vos informations.");
      await updateProfile(email, body);
      return Response.json(await accountView(email), { headers: noStore });
    }
    if (body.action === "offres") {
      const email = await currentCustomer();
      if (!email) throw new HttpError(401, "Connectez-vous pour gérer vos préférences.");
      await setOffers(email, body.accept === true);
      return Response.json(await accountView(email), { headers: noStore });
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
