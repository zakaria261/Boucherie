import { recordClick } from "@/lib/server/marketing";

export const runtime = "nodejs";

/** Lien d'une campagne : compte le clic puis ouvre la page du site (jamais un autre site). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const target = await recordClick(
    url.searchParams.get("c") || "",
    url.searchParams.get("r") || "",
    url.searchParams.get("u") || "/",
  );
  return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store" } });
}
