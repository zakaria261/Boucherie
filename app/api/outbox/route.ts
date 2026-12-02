import { kvGet } from "@/lib/server/db";

export const runtime = "nodejs";

/** Boîte d'envoi des tests automatisés (MAIL_OUTBOX=1). Introuvable en ligne. */
export async function GET() {
  if (process.env.MAIL_OUTBOX !== "1") return new Response("Introuvable", { status: 404 });
  return Response.json(JSON.parse((await kvGet("mail-outbox")) || "[]"));
}
