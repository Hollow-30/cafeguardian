import { NextResponse } from "next/server"
import { canAccessFoto } from "@/lib/fotos/access"
import { buildFotoHistoryRecord } from "@/lib/fotos/history"
import { getAuthUser } from "@/lib/auth/session"
import { deleteFotoObject } from "@/lib/r2/client"
import { createClient } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

// Los 5xx no devuelven el texto crudo del error (puede traer nombres de variables de entorno).
const ERROR_LEER = "No pudimos cargar esta foto. Intenta de nuevo en unos minutos."
const ERROR_NOTA = "No pudimos guardar la nota. Intenta de nuevo en unos minutos."
const ERROR_BORRAR = "No pudimos eliminar la foto. Intenta de nuevo en unos minutos."

export async function GET(_request: Request, { params }: Params) {
  const user = await getAuthUser()
  if (!user?.id) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  }

  const { id } = await params
  const supabase = await createClient()
  const { data: foto, error } = await supabase
    .from("fotos")
    .select(
      "id, profile_id, zona_id, storage_path, content_type, byte_size, created_at, resultado_etiqueta, confianza, semaforo_dia, semaforo_fecha, nota, zonas(etiqueta)",
    )
    .eq("id", id)
    .maybeSingle()

  if (error) {
    console.error("[api/fotos/:id] No se pudo leer la foto.", error)
    return NextResponse.json({ error: ERROR_LEER }, { status: 500 })
  }

  if (!foto || !canAccessFoto({ user, fotoProfileId: foto.profile_id })) {
    return NextResponse.json({ error: "Acceso denegado" }, { status: 403 })
  }

  const zona = Array.isArray(foto.zonas) ? foto.zonas[0] : foto.zonas

  return NextResponse.json({
    item: buildFotoHistoryRecord({
      id: foto.id,
      profileId: foto.profile_id,
      zonaId: foto.zona_id,
      storagePath: foto.storage_path,
      contentType: foto.content_type ?? "application/octet-stream",
      byteSize: foto.byte_size ?? 0,
      createdAt: foto.created_at,
      resultadoEtiqueta: foto.resultado_etiqueta,
      confianza: foto.confianza === null || foto.confianza === undefined ? null : Number(foto.confianza),
      semaforoDia: foto.semaforo_dia,
      semaforoFecha: foto.semaforo_fecha,
      zonaEtiqueta: zona?.etiqueta ?? null,
      nota: foto.nota ?? null,
    }),
    content_url: `/api/fotos/${foto.id}/archivo`,
  })
}

export async function PATCH(request: Request, { params }: Params) {
  const user = await getAuthUser()
  if (!user?.id) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  }

  const { id } = await params
  let body: { nota?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 })
  }

  const nota = typeof body.nota === "string" ? body.nota.trim().slice(0, 2000) : ""
  const supabase = await createClient()
  const { data: foto, error } = await supabase
    .from("fotos")
    .select("id, profile_id")
    .eq("id", id)
    .maybeSingle()

  if (error) {
    console.error("[api/fotos/:id] No se pudo leer la foto para la nota.", error)
    return NextResponse.json({ error: ERROR_NOTA }, { status: 500 })
  }
  if (!foto || !canAccessFoto({ user, fotoProfileId: foto.profile_id })) {
    return NextResponse.json({ error: "Acceso denegado" }, { status: 403 })
  }

  const { data: updated, error: updateError } = await supabase
    .from("fotos")
    .update({ nota: nota || null })
    .eq("id", id)
    .select(
      "id, profile_id, zona_id, storage_path, content_type, byte_size, created_at, resultado_etiqueta, confianza, semaforo_dia, semaforo_fecha, nota",
    )
    .single()

  if (updateError || !updated) {
    console.error("[api/fotos/:id] No se pudo guardar la nota.", updateError)
    return NextResponse.json({ error: ERROR_NOTA }, { status: 500 })
  }

  return NextResponse.json({
    item: buildFotoHistoryRecord({
      id: updated.id,
      profileId: updated.profile_id,
      zonaId: updated.zona_id,
      storagePath: updated.storage_path,
      contentType: updated.content_type ?? "application/octet-stream",
      byteSize: updated.byte_size ?? 0,
      createdAt: updated.created_at,
      resultadoEtiqueta: updated.resultado_etiqueta,
      confianza: updated.confianza === null || updated.confianza === undefined ? null : Number(updated.confianza),
      semaforoDia: updated.semaforo_dia,
      semaforoFecha: updated.semaforo_fecha,
      nota: updated.nota ?? null,
    }),
  })
}

export async function DELETE(_request: Request, { params }: Params) {
  const user = await getAuthUser()
  if (!user?.id) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  }

  const { id } = await params
  const supabase = await createClient()
  const { data: foto, error } = await supabase
    .from("fotos")
    .select("id, profile_id, storage_path")
    .eq("id", id)
    .maybeSingle()

  if (error) {
    console.error("[api/fotos/:id] No se pudo leer la foto para borrarla.", error)
    return NextResponse.json({ error: ERROR_BORRAR }, { status: 500 })
  }

  if (!foto || !canAccessFoto({ user, fotoProfileId: foto.profile_id })) {
    return NextResponse.json({ error: "Acceso denegado" }, { status: 403 })
  }

  try {
    await deleteFotoObject(foto.storage_path)
  } catch (deleteError) {
    console.error("[api/fotos/:id] No se pudo borrar la foto en R2.", deleteError)
    return NextResponse.json({ error: ERROR_BORRAR }, { status: 502 })
  }

  const { error: dbError } = await supabase.from("fotos").delete().eq("id", foto.id)
  if (dbError) {
    console.error("[api/fotos/:id] No se pudo borrar el registro.", dbError)
    return NextResponse.json({ error: ERROR_BORRAR }, { status: 500 })
  }

  await supabase.from("eventos").insert({
    profile_id: user.id,
    tipo: "foto_eliminada",
    entidad: "fotos",
    entidad_id: foto.id,
    metadata: { storage_path: foto.storage_path },
  })

  return NextResponse.json({ ok: true })
}
