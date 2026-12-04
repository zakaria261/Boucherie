import {
  campaignsOverview,
  productAudience,
  saveDraft,
  sendTest,
  setConsent,
} from "@/lib/server/marketing";
import { actor, authorize, authorizeRead, fail, HttpError, jsonBody, textField } from "@/lib/server/security";
import { audit } from "@/lib/server/db";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Campagnes e-mail : réservé au propriétaire. */
export async function GET() {
  try {
    await authorizeRead("owner");
    return Response.json(await campaignsOverview());
  } catch (error) {
    return fail(error);
  }
}

/**
 * { action: "brouillon", ...contenu } → crée un brouillon ;
 * { action: "test", id?, ...contenu } → e-mail de test au propriétaire ;
 * { action: "audience", product: { id, name } } → nombre de destinataires ;
 * { action: "consentement", email, status } → choix noté par l'équipe (fiche client).
 */
export async function POST(request: Request) {
  try {
    const admin = await authorize(request, "owner");
    const body = await jsonBody(request, 40000);
    if (body.action === "brouillon") return Response.json({ campaign: await saveDraft(null, body, actor(admin)) }, { status: 201 });
    if (body.action === "test") {
      await sendTest(String(body.id || ""), body, admin.email);
      return Response.json({ to: admin.email });
    }
    if (body.action === "audience") {
      const product = body.product as { id?: unknown; name?: unknown } | undefined;
      return Response.json({
        count: await productAudience({ id: textField(product?.id, "Produit", 120), name: textField(product?.name, "Produit", 160) }),
      });
    }
    if (body.action === "consentement") {
      const email = textField(body.email, "E-mail", 200);
      const status = body.status === "inscrit" ? "inscrit" : body.status === "désinscrit" ? "désinscrit" : null;
      if (!status) throw new HttpError(400, "Choix invalide.");
      await setConsent(email, status, "boutique");
      await audit(actor(admin), status === "inscrit" ? "offres-inscription" : "offres-desinscription", "client", email, {});
      return Response.json({ ok: true });
    }
    throw new HttpError(400, "Action inconnue.");
  } catch (error) {
    return fail(error);
  }
}
