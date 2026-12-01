import { randomUUID } from "node:crypto"
import { NextResponse } from "next/server"
import { canAccessFoto } from "@/lib/fotos/access"
import { ensureZonaForUser } from "@/lib/fotos/ensure-zona"
import { buildFotoHistoryRecord } from "@/lib/fotos/history"
import { buildFotoObjectKey } from "@/lib/fotos/object-key"
import { assertFotoUpload } from "@/lib/fotos/validation"
import { getAuthUser } from "@/lib/auth/session"
import { resolveRole, canAccessPanel } from "@/lib/auth/roles"
import { buildPlanEstado } from "@/lib/plans/estado"
import { ensurePruebaRegistro, expirePastDueSubscriptions } from "@/lib/plans/suscripciones"
import { createAdminClient } from "@/lib/supabase/admin"
import { uploadFotoObject } from "@/lib/r2/client"
import { createClient } from "@/lib/supabase/server"

export const runtime = "nodejs"

// Los 5xx no devuelven el texto crudo del error (puede traer nombres de variables de entorno).
const ERROR_LISTAR = "No pudimos cargar tus fotos. Intenta de nuevo en unos minutos."
const ERROR_GUARDAR = "No pudimos guardar tu foto. Intenta de nuevo en unos minutos."

function parseOptionalNumber(value: FormDataEntryValue | null) {
  if (value == null || value === "") return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

// El clasificador da la confianza en porcentaje (0-100); la base la guarda como
// fracción 0..1 en numeric(5,4). Valores > 1 se toman como porcentaje.
function normalizeConfianza(value: number | null): number | null | "fuera_de_rango" {
  if (value === null) return null
  const fraccion = value > 1 ? value / 100 : value
  if (fraccion < 0 || fraccion > 1) return "fuera_de_rango"
  return Math.round(fraccion * 10000) / 10000
}

export async function GET(request: Request) {
  const user = await getAuthUser()
  if (!user?.id) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  }

  const supabase = await createClient()
  const url = new URL(request.url)
  const profileId = url.searchParams.get("profile_id")
  const isAdmin = canAccessPanel(resolveRole(user))

  let query = supabase
    .from("fotos")
    .select(
      "id, profile_id, zona_id, storage_path, content_type, byte_size, created_at, resultado_etiqueta, confianza, semaforo_dia, semaforo_fecha, nota, estado, zonas(etiqueta)",
    )
    .order("created_at", { ascending: false })

  if (isAdmin && profileId) {
    query = query.eq("profile_id", profileId)
  } else if (!isAdmin) {
    query = query.eq("profile_id", user.id)
  }

  const { data, error } = await query
  if (error) {
    console.error("[api/fotos] No se pudo listar las fotos.", error)
    return NextResponse.json({ error: ERROR_LISTAR }, { status: 500 })
  }

  const items = (data ?? []).map((row) => {
    const zona = Array.isArray(row.zonas) ? row.zonas[0] : row.zonas
    return buildFotoHistoryRecord({
      id: row.id,
      profileId: row.profile_id,
      zonaId: row.zona_id,
      storagePath: row.storage_path,
      contentType: row.content_type ?? "application/octet-stream",
      byteSize: row.byte_size ?? 0,
      createdAt: row.created_at,
      resultadoEtiqueta: row.resultado_etiqueta,
      confianza: row.confianza === null || row.confianza === undefined ? null : Number(row.confianza),
      semaforoDia: row.semaforo_dia,
      semaforoFecha: row.semaforo_fecha,
      zonaEtiqueta: zona?.etiqueta ?? null,
      nota: (row as { nota?: string | null }).nota ?? null,
    })
  })

  return NextResponse.json({ items })
}

export async function POST(request: Request) {
  const user = await getAuthUser()
  if (!user?.id) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  }

  const form = await request.formData()
  const file = form.get("file")
  const zonaId = String(form.get("zona_id") ?? "")
  const zonaEtiqueta = String(form.get("zona_etiqueta") ?? "")
  const consentimientoAnonimo = String(form.get("consentimiento_anonimo") ?? "") === "true"
  const resultadoEtiqueta = String(form.get("resultado_etiqueta") ?? "") || null
  const confianza = normalizeConfianza(parseOptionalNumber(form.get("confianza")))
  const semaforoDia = String(form.get("semaforo_dia") ?? "") || null
  const semaforoFecha = String(form.get("semaforo_fecha") ?? "") || null

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Falta el archivo de la foto." }, { status: 400 })
  }

  if (!zonaId && !zonaEtiqueta.trim()) {
    return NextResponse.json({ error: "Falta zona_id o zona_etiqueta." }, { status: 400 })
  }

  try {
    assertFotoUpload({ byteSize: file.size, contentType: file.type })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Archivo inválido" },
      { status: 400 },
    )
  }

  if (confianza === "fuera_de_rango") {
    return NextResponse.json({ error: "Confianza fuera de rango." }, { status: 400 })
  }

  const supabase = await createClient()

  try {
    try {
      const admin = createAdminClient()
      await expirePastDueSubscriptions(admin)
      if (resolveRole(user) === "caficultor") {
        await ensurePruebaRegistro(admin, user.id)
      }
    } catch {
      // Sin service role igual se aplica la cuota con el estado actual.
    }

    const planEstado = await buildPlanEstado(supabase, user.id)
    if (planEstado.status.plan === "free" && (planEstado.remaining ?? 0) <= 0) {
      return NextResponse.json(
        { error: "Has usado todas tus fotos gratuitas este mes." },
        { status: 403 },
      )
    }
  } catch (error) {
    console.error("[api/fotos] No se pudo verificar la cuota del plan.", error)
    return NextResponse.json({ error: ERROR_GUARDAR }, { status: 500 })
  }

  let zona: { id: string; profile_id: string; etiqueta: string } | null = null

  if (zonaId) {
    const { data, error: zonaError } = await supabase
      .from("zonas")
      .select("id, profile_id, etiqueta")
      .eq("id", zonaId)
      .maybeSingle()

    if (zonaError) {
      console.error("[api/fotos] No se pudo leer la zona.", zonaError)
      return NextResponse.json({ error: ERROR_GUARDAR }, { status: 500 })
    }
    zona = data
  } else {
    try {
      const ensured = await ensureZonaForUser(supabase as never, user.id, zonaEtiqueta)
      zona = { id: ensured.id, profile_id: user.id, etiqueta: ensured.etiqueta }
    } catch (error) {
      console.error("[api/fotos] No se pudo resolver la zona.", error)
      return NextResponse.json({ error: ERROR_GUARDAR }, { status: 500 })
    }
  }

  if (!zona || !canAccessFoto({ user, fotoProfileId: zona.profile_id }) || zona.profile_id !== user.id) {
    return NextResponse.json({ error: "Acceso denegado a la zona." }, { status: 403 })
  }

  const fotoId = randomUUID()
  const storagePath = buildFotoObjectKey({
    fotoId,
    contentType: file.type,
    profileId: user.id,
  })
  const bytes = Buffer.from(await file.arrayBuffer())

  try {
    await uploadFotoObject({
      key: storagePath,
      body: bytes,
      contentType: file.type,
    })
  } catch (error) {
    console.error("[api/fotos] No se pudo subir la foto a R2.", error)
    return NextResponse.json({ error: ERROR_GUARDAR }, { status: 502 })
  }

  const estado = resultadoEtiqueta ? "procesada" : "pendiente"
  const { data: foto, error: insertError } = await supabase
    .from("fotos")
    .insert({
      id: fotoId,
      zona_id: zona.id,
      profile_id: user.id,
      storage_path: storagePath,
      content_type: file.type,
      byte_size: file.size,
      consentimiento_anonimo: consentimientoAnonimo,
      estado,
      resultado_etiqueta: resultadoEtiqueta,
      confianza,
      semaforo_dia: semaforoDia,
      semaforo_fecha: semaforoFecha || null,
    })
    .select(
      "id, profile_id, zona_id, storage_path, content_type, byte_size, created_at, resultado_etiqueta, confianza, semaforo_dia, semaforo_fecha",
    )
    .single()

  if (insertError || !foto) {
    console.error("[api/fotos] No se guardó el registro de la foto.", insertError)
    return NextResponse.json({ error: ERROR_GUARDAR }, { status: 500 })
  }

  if (resultadoEtiqueta) {
    await supabase.from("resultados").insert({
      foto_id: foto.id,
      profile_id: user.id,
      tipo: "diagnostico",
      etiqueta: resultadoEtiqueta,
      confianza,
      detalle: { fuente: "upload" },
    })
  }

  if (semaforoDia) {
    await supabase.from("resultados").insert({
      foto_id: foto.id,
      profile_id: user.id,
      tipo: "semaforo",
      etiqueta: semaforoDia,
      confianza: null,
      detalle: { fecha: semaforoFecha, fuente: "upload" },
    })
  }

  await supabase.from("eventos").insert({
    profile_id: user.id,
    tipo: "foto_subida",
    entidad: "fotos",
    entidad_id: foto.id,
    metadata: { storage_path: storagePath, byte_size: file.size },
  })

  return NextResponse.json(
    {
      item: buildFotoHistoryRecord({
        id: foto.id,
        profileId: foto.profile_id,
        zonaId: foto.zona_id,
        storagePath: foto.storage_path,
        contentType: foto.content_type ?? file.type,
        byteSize: foto.byte_size ?? file.size,
        createdAt: foto.created_at,
        resultadoEtiqueta: foto.resultado_etiqueta,
        confianza: foto.confianza === null || foto.confianza === undefined ? null : Number(foto.confianza),
        semaforoDia: foto.semaforo_dia,
        semaforoFecha: foto.semaforo_fecha,
        zonaEtiqueta: zona.etiqueta,
      }),
    },
    { status: 201 },
  )
}
