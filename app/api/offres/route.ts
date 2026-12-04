import { requestSubscription } from "@/lib/server/marketing";
import { fail, jsonBody, rateLimit, sameOrigin } from "@/lib/server/security";

export const runtime = "nodejs";

/**
 * Inscription aux offres depuis le site. La réponse est la même que l'adresse
 * soit connue ou non (on ne révèle pas qui est client) ; un e-mail de
 * confirmation part, sans lequel rien n'est envoyé.
 */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const body = await jsonBody(request, 1000);
    const email = String(body.email ?? "").trim().toLowerCase();
    await rateLimit(`offres:${email}`, 3, 24 * 60 * 60 * 1000);
    await rateLimit("offres-global", 100, 60 * 60 * 1000);
    await requestSubscription(email, body.firstName);
    return Response.json({ ok: true });
  } catch (error) {
    return fail(error);
  }
}
