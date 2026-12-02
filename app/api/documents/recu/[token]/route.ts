import { getOrder, getSettings } from "@/lib/server/db";
import { receiptImage } from "@/lib/server/receipt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reçu de commande en image, accessible uniquement par son lien secret. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const order = /^[a-f0-9]{48}$/.test(token) ? await getOrder(token) : undefined;
  if (!order) return new Response("Reçu introuvable.", { status: 404 });
  try {
    return await receiptImage(order, await getSettings());
  } catch {
    return new Response("Le reçu n’a pas pu être généré.", { status: 500 });
  }
}
