import { requireAccess } from "@/lib/utils/guard";
import { NextRequest, NextResponse } from "next/server";
import { getObject } from "@/lib/storage";
import { currentCompanyId } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ key: string[] }> },
) {
  try {
    await requireAccess();
  } catch {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { key } = await params;
  const objectKey = key.map(decodeURIComponent).join("/");
  if (objectKey.includes("..")) {
    return NextResponse.json({ error: "Clave inválida" }, { status: 400 });
  }

  // Each company only reads its own objects; anything else looks like it does not exist
  if (!objectKey.startsWith(`companies/${await currentCompanyId()}/`)) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }

  try {
    const object = await getObject(objectKey);
    const bytes = await object.Body!.transformToByteArray();
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": object.ContentType ?? "application/octet-stream",
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }
}
