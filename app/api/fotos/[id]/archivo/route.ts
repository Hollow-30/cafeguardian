import { NextResponse } from "next/server"
import { canAccessFoto } from "@/lib/fotos/access"
import { getAuthUser } from "@/lib/auth/session"
import { getFotoObject } from "@/lib/r2/client"
import { createClient } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

// Los 5xx no devuelven el texto crudo del error (puede traer nombres de variables de entorno).
const ERROR_IMAGEN = "No pudimos cargar la imagen. Intenta de nuevo en unos minutos."

export async function GET(_request: Request, { params }: Params) {
  const user = await getAuthUser()
  if (!user?.id) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  }

  const { id } = await params
  const supabase = await createClient()
  const { data: foto, error } = await supabase
    .from("fotos")
    .select("id, profile_id, storage_path, content_type")
    .eq("id", id)
    .maybeSingle()

  if (error) {
    console.error("[api/fotos/:id/archivo] No se pudo leer la foto.", error)
    return NextResponse.json({ error: ERROR_IMAGEN }, { status: 500 })
  }

  if (!foto || !canAccessFoto({ user, fotoProfileId: foto.profile_id })) {
    return NextResponse.json({ error: "Acceso denegado" }, { status: 403 })
  }

  try {
    const object = await getFotoObject(foto.storage_path)
    return new NextResponse(object.body, {
      status: 200,
      headers: {
        "Content-Type": foto.content_type || object.contentType,
        "Cache-Control": "private, max-age=60",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (readError) {
    console.error("[api/fotos/:id/archivo] No se pudo leer la imagen en R2.", readError)
    return NextResponse.json({ error: ERROR_IMAGEN }, { status: 502 })
  }
}
