import { unsubscribe } from "@/lib/server/marketing";
import { fail, HttpError } from "@/lib/server/security";

export const runtime = "nodejs";

/**
 * Désinscription en un clic. Appelée par le bouton « Se désinscrire » des
 * messageries (en-tête List-Unsubscribe-Post, RFC 8058) ou par la page du
 * site. Le lien est signé : pas besoin d'être connecté.
 */
export async function POST(request: Request) {
  try {
    const url = new URL(request.url);
    const ok = await unsubscribe(url.searchParams.get("e") || "", url.searchParams.get("t") || "", url.searchParams.get("c") || "");
    if (!ok) throw new HttpError(400, "Ce lien de désinscription n’est pas valide.");
    return Response.json({ ok: true });
  } catch (error) {
    return fail(error);
  }
}
