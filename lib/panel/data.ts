import { authorizePanelAccess } from "@/lib/auth/panel-access"
import type { AuthUserLike } from "@/lib/auth/roles"
import { fechaEnLima } from "@/lib/cron/fecha-lima"
import { expirePastDueSubscriptions } from "@/lib/plans/suscripciones"
import { leerZonasActivas } from "@/lib/semaforo/zonas"
import { createClient } from "@/lib/supabase/server"
import { createAdminClient } from "@/lib/supabase/admin"
import {
  construirDashboard,
  diasDeLima,
  inicioDelDiaLima,
  sumarDias,
  type CorridaPanel,
  type FotoPanel,
  type PagoPanel,
  type PanelDashboard,
  type PeriodoDias,
  type RiesgoPanel,
} from "./dashboard"
import {
  construirDiagnosticos,
  TOPE_DIAGNOSTICOS,
  type DiagnosticoPanel,
  type FotoDiagnosticoFila,
  type PerfilZonaFila,
  type ZonaClimaFila,
} from "./diagnosticos"
import {
  buildPanelUsuarios,
  panelResumenWithCounts,
  summarizePanelUsuarios,
  type PanelResumen,
  type PanelUsuario,
} from "./users"

async function loadEmailsById(ids: string[]) {
  const emails: Record<string, string | null> = {}
  if (ids.length === 0) return emails

  const admin = createAdminClient()
  const wanted = new Set(ids)
  const perPage = 200
  for (let page = 1; page <= 20 && wanted.size > 0; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage })
    if (error) throw new Error(error.message)
    for (const user of data.users) {
      if (wanted.has(user.id)) {
        emails[user.id] = user.email ?? null
        wanted.delete(user.id)
      }
    }
    if (data.users.length < perPage) break
  }
  return emails
}

export async function listPanelUsuarios(): Promise<PanelUsuario[]> {
  try {
    await expirePastDueSubscriptions(createAdminClient())
  } catch {
    // El listado sigue; el estado efectivo se corrige en el próximo intento.
  }

  const supabase = await createClient()
  const [{ data: profiles, error: profilesError }, { data: suscripciones, error: subsError }, { data: fotos, error: fotosError }] =
    await Promise.all([
      supabase.from("profiles").select("id, full_name, rol").order("created_at", { ascending: true }),
      supabase
        .from("suscripciones")
        .select("profile_id, estado, termina_en, planes(codigo, nombre)")
        .order("created_at", { ascending: false }),
      supabase.from("fotos").select("profile_id"),
    ])

  if (profilesError) throw new Error(profilesError.message)
  if (subsError) throw new Error(subsError.message)
  if (fotosError) throw new Error(fotosError.message)

  const profileRows = profiles ?? []
  const emailsById = await loadEmailsById(profileRows.map((row) => row.id))

  return buildPanelUsuarios({
    profiles: profileRows,
    suscripciones: (suscripciones ?? []) as never,
    fotos: fotos ?? [],
    emailsById,
  })
}

export async function getPanelResumen(): Promise<PanelResumen> {
  const supabase = await createClient()
  const users = await listPanelUsuarios()
  const base = summarizePanelUsuarios(users)

  const start = new Date()
  start.setUTCHours(0, 0, 0, 0)
  const { count, error } = await supabase
    .from("fotos")
    .select("id", { count: "exact", head: true })
    .gte("created_at", start.toISOString())

  if (error) throw new Error(error.message)

  return panelResumenWithCounts({
    caficultoresActivos: base.caficultoresActivos,
    diagnosticosHoy: count ?? 0,
    premiumActivos: base.premiumActivos,
    gratisOSinPlan: base.gratisOSinPlan,
  })
}

/** Error de acceso al panel: lleva el status (401 sin sesión, 403 sin rol). */
export class PanelAccessError extends Error {
  readonly status: 401 | 403
  constructor(message: string, status: 401 | 403) {
    super(message)
    this.name = "PanelAccessError"
    this.status = status
  }
}

/** Verifica en el servidor que el usuario es superadministrador; si no, lanza antes de leer nada. */
export function assertPanelAccess(user: AuthUserLike) {
  const access = authorizePanelAccess(user)
  if (!access.ok) throw new PanelAccessError(access.error, access.status)
}

/** Supabase devuelve como máximo 1000 filas por consulta: se pide por tramos hasta un tope. */
export const PAGINA_FILAS = 1000
export const TOPE_FILAS = 5000

export async function leerPaginado<T>(
  pedirTramo: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  tope = TOPE_FILAS,
  pagina = PAGINA_FILAS,
): Promise<{ filas: T[]; recortado: boolean }> {
  const filas: T[] = []
  for (let desde = 0; desde < tope; desde += pagina) {
    const hasta = Math.min(desde + pagina, tope) - 1
    const { data, error } = await pedirTramo(desde, hasta)
    if (error) throw new Error(error.message)
    const tramo = data ?? []
    filas.push(...tramo)
    if (tramo.length < hasta - desde + 1) return { filas, recortado: false }
  }
  return { filas, recortado: true }
}

/** Datos del resumen del panel. Solo para superadministrador (se verifica aquí, no solo en el layout). */
export async function getPanelDashboard(user: AuthUserLike, dias: PeriodoDias, ahora: Date = new Date()): Promise<PanelDashboard> {
  assertPanelAccess(user)
  const supabase = await createClient()
  const desde = inicioDelDiaLima(diasDeLima(Math.max(dias, 7), ahora)[0])

  const leerPagos = async (): Promise<PagoPanel[] | null> => {
    try {
      const { filas } = await leerPaginado<PagoPanel>((a, b) =>
        supabase.from("pagos").select("monto, estado, revisado_en").eq("estado", "aprobado").order("created_at", { ascending: false }).range(a, b),
      )
      return filas
    } catch (error) {
      console.error("[panel] No se pudieron leer los pagos aprobados.", error)
      return null
    }
  }

  const leerSemaforoPanel = async () => {
    try {
      const zonas = await leerZonasActivas(supabase)
      if (!zonas) throw new Error("No se pudieron leer las zonas.")
      const { data: riesgos, error } = await supabase
        .from("riesgo_diario")
        .select("zona_clima_id, fecha, nivel, motivo, calculado_en")
        .gte("fecha", sumarDias(fechaEnLima(ahora), -7))
        .order("fecha", { ascending: false })
      if (error) throw new Error(error.message)
      let ultimaCorrida: CorridaPanel | null = null
      const corrida = await supabase.from("cron_runs").select("inicio, fin, estado").order("inicio", { ascending: false }).limit(1).maybeSingle()
      if (corrida.error) console.error("[panel] No se pudo leer cron_runs; se usa el último dato.", corrida.error)
      else ultimaCorrida = (corrida.data as CorridaPanel | null) ?? null
      return { zonas, riesgos: (riesgos ?? []) as RiesgoPanel[], ultimaCorrida }
    } catch (error) {
      console.error("[panel] No se pudo leer el estado del semáforo.", error)
      return null
    }
  }

  const [users, fotos, pagos, semaforo] = await Promise.all([
    listPanelUsuarios(),
    leerPaginado<FotoPanel>((a, b) =>
      supabase
        .from("fotos")
        .select("created_at, profile_id, resultado_etiqueta, confianza")
        .gte("created_at", desde)
        .order("created_at", { ascending: false })
        .range(a, b),
    ),
    leerPagos(),
    leerSemaforoPanel(),
  ])

  return construirDashboard({ dias, users, fotos: fotos.filas, fotosRecortadas: fotos.recortado, pagos, semaforo, ahora })
}

const SELECT_DIAGNOSTICO =
  "id, profile_id, created_at, resultado_etiqueta, confianza, semaforo_dia, semaforo_fecha, nota, zonas(etiqueta)"

/** Dueño de cada foto: misma fuente que /panel/equipo, más su zona del semáforo. */
async function armarDiagnosticos(supabase: Awaited<ReturnType<typeof createClient>>, fotos: FotoDiagnosticoFila[]) {
  if (fotos.length === 0) return []
  const ids = [...new Set(fotos.map((foto) => foto.profile_id))]
  const [users, perfiles, zonasClima] = await Promise.all([
    listPanelUsuarios(),
    supabase.from("profiles").select("id, zona_clima_id").in("id", ids),
    supabase.from("zonas_clima").select("id, nombre"),
  ])
  if (perfiles.error) throw new Error(perfiles.error.message)
  if (zonasClima.error) throw new Error(zonasClima.error.message)
  return construirDiagnosticos({
    fotos,
    users,
    perfiles: (perfiles.data ?? []) as PerfilZonaFila[],
    zonasClima: (zonasClima.data ?? []) as ZonaClimaFila[],
  })
}

/** Los diagnósticos más recientes de todos los caficultores. Solo superadministrador. */
export async function listDiagnosticosPanel(user: AuthUserLike): Promise<{ items: DiagnosticoPanel[]; limit: number; truncated: boolean }> {
  assertPanelAccess(user)
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("fotos")
    .select(SELECT_DIAGNOSTICO)
    .order("created_at", { ascending: false })
    .limit(TOPE_DIAGNOSTICOS + 1)
  if (error) throw new Error(error.message)

  const filas = (data ?? []) as FotoDiagnosticoFila[]
  const items = await armarDiagnosticos(supabase, filas.slice(0, TOPE_DIAGNOSTICOS))
  return { items, limit: TOPE_DIAGNOSTICOS, truncated: filas.length > TOPE_DIAGNOSTICOS }
}

/** Un diagnóstico con su dueño, o null si no existe. Solo superadministrador. */
export async function getDiagnosticoPanel(user: AuthUserLike, id: string): Promise<DiagnosticoPanel | null> {
  assertPanelAccess(user)
  const supabase = await createClient()
  const { data, error } = await supabase.from("fotos").select(SELECT_DIAGNOSTICO).eq("id", id).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const [item] = await armarDiagnosticos(supabase, [data as FotoDiagnosticoFila])
  return item ?? null
}
