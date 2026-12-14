import { audit } from "@/lib/server/db";
import { parseHome, saveHome } from "@/lib/server/home";
import { refreshSite } from "@/lib/server/refresh";
import { actor, authorize, fail, jsonBody } from "@/lib/server/security";

export const runtime = "nodejs";

/** Enregistre l'accueil du site : photos, textes, ordre et visibilité. */
export async function PUT(request: Request) {
  try {
    const admin = await authorize(request);
    const body = await jsonBody(request, 80000);
    const home = await saveHome(parseHome(body), Number(body.version));
    await audit(actor(admin), "accueil.modification", "site", "accueil", {
      photos: home.slides.length,
      specialites: home.specialties.length,
    });
    refreshSite();
    return Response.json({ home });
  } catch (error) {
    return fail(error);
  }
}
