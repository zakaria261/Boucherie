import { recordHit } from "@/lib/server/analytics";
import { HttpError, jsonBody, sameOrigin } from "@/lib/server/security";

export const runtime = "nodejs";

/**
 * Signaux anonymes du site (pages vues, présence, clics de contact). Répond
 * toujours 204 : une mesure qui échoue ne gêne jamais le visiteur.
 */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    await recordHit(request, await jsonBody(request, 2000));
  } catch (error) {
    if (!(error instanceof HttpError)) console.error("mesure", error);
  }
  return new Response(null, { status: 204 });
}
