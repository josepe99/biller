import { requireAccess } from "@/lib/utils/guard";
import { NextRequest, NextResponse } from "next/server";
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  fileUrl,
  uploadImage,
} from "@/lib/storage";
import { currentCompanyId } from "@/lib/prisma";
import { getEntitlements } from "@/lib/services/entitlements.service";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    await requireAccess('products:create', 'products:update', 'settings:update');
  } catch {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  if (!(await getEntitlements()).active) {
    return NextResponse.json({ error: "Suscripción cancelada" }, { status: 403 });
  }

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Archivo requerido" }, { status: 400 });
  }
  if (!ALLOWED_IMAGE_TYPES[file.type]) {
    return NextResponse.json({ error: "Tipo de archivo no permitido" }, { status: 415 });
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: "Archivo demasiado grande (máx. 5 MB)" }, { status: 413 });
  }

  try {
    const folder = `companies/${await currentCompanyId()}/images`;
    const key = await uploadImage(Buffer.from(await file.arrayBuffer()), file.type, folder);
    return NextResponse.json({ key, url: fileUrl(key) });
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json({ error: "Error al subir el archivo" }, { status: 500 });
  }
}
