import { NextResponse } from "next/server";
import { buildPluginBundle } from "@/lib/plugins-catalog";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!/^[a-z0-9-]{2,48}$/.test(id)) {
    return NextResponse.json({ error: "Invalid plugin id." }, { status: 400 });
  }
  const bundle = buildPluginBundle(id);
  if (!bundle) {
    return NextResponse.json({ error: "Plugin not found." }, { status: 404 });
  }

  return new NextResponse(bundle.body, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": String(bundle.sizeBytes),
      "X-Plugin-Id": bundle.def.id,
      "X-Plugin-Version": bundle.def.version,
      "X-Plugin-Sha256": bundle.sha256,
      "Cache-Control": "no-store",
    },
  });
}
