import { getSiteSummary } from "@/lib/server/analytics";
import { authorizeRead, fail } from "@/lib/server/security";

export const runtime = "nodejs";

/** Direct et résumé de la semaine (accueil et écran Statistiques), réservé au propriétaire. */
export async function GET() {
  try {
    await authorizeRead("owner");
    return Response.json(await getSiteSummary());
  } catch (error) {
    return fail(error);
  }
}
