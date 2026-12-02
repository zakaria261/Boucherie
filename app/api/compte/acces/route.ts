import { signInWithLink } from "@/lib/server/customers";

export const runtime = "nodejs";

/**
 * Lien « Accéder à mon espace » d'un e-mail : connexion puis « Mon compte ».
 * Redirection relative : le client reste sur le domaine par lequel il est
 * arrivé, avec son cookie de session.
 */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("jeton") || "";
  const email = await signInWithLink(token).catch(() => null);
  return new Response(null, {
    status: 303,
    headers: {
      Location: email ? "/mes-commandes?bienvenue=1" : "/mes-commandes?lien=expire",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
