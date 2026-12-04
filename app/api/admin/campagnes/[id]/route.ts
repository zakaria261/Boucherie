import { campaignReport, deleteDraft, saveDraft, sendCampaign } from "@/lib/server/marketing";
import { actor, authorize, authorizeRead, fail, HttpError, jsonBody } from "@/lib/server/security";
import { audit } from "@/lib/server/db";

export const runtime = "nodejs";
export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: Params) {
  try {
    await authorizeRead("owner");
    const report = await campaignReport((await params).id);
    if (!report) throw new HttpError(404, "Campagne introuvable.");
    return Response.json(report);
  } catch (error) {
    return fail(error);
  }
}

/** Enregistre le brouillon. */
export async function PUT(request: Request, { params }: Params) {
  try {
    const admin = await authorize(request, "owner");
    return Response.json({ campaign: await saveDraft((await params).id, await jsonBody(request, 40000), actor(admin)) });
  } catch (error) {
    return fail(error);
  }
}

/**
 * Envoi : le premier appel fige les destinataires et envoie les premiers lots ;
 * l'app rappelle tant qu'il en reste (reprise possible après une coupure).
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const admin = await authorize(request, "owner");
    const id = (await params).id;
    const body = await jsonBody(request, 40000);
    const progress = await sendCampaign(id, body.content && typeof body.content === "object" ? (body.content as Record<string, unknown>) : null);
    if (body.first === true) await audit(actor(admin), "campagne-envoi", "campagne", id, { total: progress.total });
    return Response.json(progress);
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  try {
    await authorize(request, "owner");
    await deleteDraft((await params).id);
    return Response.json({ ok: true });
  } catch (error) {
    return fail(error);
  }
}
