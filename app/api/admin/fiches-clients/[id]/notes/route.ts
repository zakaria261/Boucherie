import { actor, authorize, fail, jsonBody, textField } from "@/lib/server/security";
import { addCustomerNote, customerFile } from "@/lib/server/customer-admin";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await authorize(request);
    const { id } = await params;
    const body = await jsonBody(request, 4000);
    await addCustomerNote(id, textField(body.text, "Note", 2000, 1), actor(admin));
    return Response.json(await customerFile(id));
  } catch (error) {
    return fail(error);
  }
}
