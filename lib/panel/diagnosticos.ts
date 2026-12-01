// "Diagnósticos de todos" del superadministrador. Módulo puro (sirve en servidor y en
// cliente): arma cada fila con su dueño a partir de tablas existentes (fotos, zonas,
// profiles, suscripciones, zonas_clima) y filtra la lista en el navegador.
import type { DiagnosisKey } from "@/content/diagnosis"
import { fechaEnLima } from "@/lib/cron/fecha-lima"
import { confidenceToPercent } from "@/lib/historial/entries"
import { PLAN_ETIQUETA, planDeUsuario, resultadoDeFoto, sumarDias, type PlanPanel } from "./dashboard"
import type { PanelUsuario } from "./users"

/** Máximo de diagnósticos que devuelve la API del panel (los más recientes). */
export const TOPE_DIAGNOSTICOS = 100

export type DuenoDiagnostico = {
  id: string
  nombre: string
  email: string | null
  plan: PlanPanel
  planEtiqueta: string
  /** Zona del semáforo del dueño (profiles.zona_clima_id → zonas_clima). */
  zonaId: string | null
  zona: string | null
}

export type DiagnosticoPanel = {
  id: string
  createdAt: string
  resultado: DiagnosisKey
  /** Porcentaje 0–100. */
  confianza: number
  /** Zona o lote que escribió el caficultor (tabla zonas). */
  lote: string
  nota: string | null
  semaforoDia: string | null
  semaforoFecha: string | null
  imageUrl: string
  dueno: DuenoDiagnostico
}

export type FotoDiagnosticoFila = {
  id: string
  profile_id: string
  created_at: string
  resultado_etiqueta: string | null
  confianza: number | string | null
  semaforo_dia: string | null
  semaforo_fecha: string | null
  nota: string | null
  zonas: { etiqueta: string | null } | { etiqueta: string | null }[] | null
}

export type PerfilZonaFila = { id: string; zona_clima_id: string | null }
export type ZonaClimaFila = { id: string; nombre: string }

export function construirDiagnosticos(input: {
  fotos: FotoDiagnosticoFila[]
  users: PanelUsuario[]
  perfiles: PerfilZonaFila[]
  zonasClima: ZonaClimaFila[]
}): DiagnosticoPanel[] {
  const usuarios = new Map(input.users.map((user) => [user.id, user]))
  const zonaDePerfil = new Map(input.perfiles.map((perfil) => [perfil.id, perfil.zona_clima_id]))
  const nombreZona = new Map(input.zonasClima.map((zona) => [zona.id, zona.nombre]))

  return input.fotos.map((foto) => {
    const user = usuarios.get(foto.profile_id)
    const plan = user ? planDeUsuario(user) : "gratis"
    const zonaId = zonaDePerfil.get(foto.profile_id) ?? null
    const lote = Array.isArray(foto.zonas) ? foto.zonas[0] : foto.zonas
    const confianza = foto.confianza === null ? null : Number(foto.confianza)
    return {
      id: foto.id,
      createdAt: foto.created_at,
      resultado: resultadoDeFoto(foto),
      confianza: confidenceToPercent(confianza),
      lote: lote?.etiqueta?.trim() || "",
      nota: foto.nota?.trim() || null,
      semaforoDia: foto.semaforo_dia,
      semaforoFecha: foto.semaforo_fecha,
      imageUrl: `/api/fotos/${foto.id}/archivo`,
      dueno: {
        id: foto.profile_id,
        nombre: user?.full_name || "Sin nombre",
        email: user?.email ?? null,
        plan,
        planEtiqueta: PLAN_ETIQUETA[plan],
        zonaId,
        zona: zonaId ? (nombreZona.get(zonaId) ?? null) : null,
      },
    }
  })
}

// ---------- Filtros (en el navegador: son 100 filas como máximo) ----------

export const SIN_ZONA = "sin_zona"

export type FiltroFecha = "todas" | "hoy" | "7" | "30"

export type FiltrosDiagnosticos = {
  busqueda: string
  /** "todas", el id de una zona del semáforo o SIN_ZONA. */
  zona: string
  fecha: FiltroFecha
  plan: "todos" | PlanPanel
  resultado: "all" | DiagnosisKey
}

export const FILTROS_INICIALES: FiltrosDiagnosticos = {
  busqueda: "",
  zona: "todas",
  fecha: "todas",
  plan: "todos",
  resultado: "all",
}

export const OPCIONES_FECHA: Array<{ valor: FiltroFecha; etiqueta: string }> = [
  { valor: "todas", etiqueta: "Todas las fechas" },
  { valor: "hoy", etiqueta: "Hoy" },
  { valor: "7", etiqueta: "Últimos 7 días" },
  { valor: "30", etiqueta: "Últimos 30 días" },
]

const normalizar = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()

/** Primer día de Lima que entra en el filtro de fecha (null = sin límite). */
function desdeFecha(fecha: FiltroFecha, ahora: Date): string | null {
  if (fecha === "todas") return null
  const hoy = fechaEnLima(ahora)
  if (fecha === "hoy") return hoy
  return sumarDias(hoy, -(Number(fecha) - 1))
}

export function filtrarDiagnosticos(items: DiagnosticoPanel[], filtros: FiltrosDiagnosticos, ahora: Date): DiagnosticoPanel[] {
  const busqueda = normalizar(filtros.busqueda)
  const desde = desdeFecha(filtros.fecha, ahora)

  return items.filter((item) => {
    if (busqueda) {
      const texto = normalizar(`${item.dueno.nombre} ${item.dueno.email ?? ""}`)
      if (!texto.includes(busqueda)) return false
    }
    if (filtros.zona !== "todas") {
      const zona = item.dueno.zonaId ?? SIN_ZONA
      if (zona !== filtros.zona) return false
    }
    if (desde && fechaEnLima(new Date(item.createdAt)) < desde) return false
    if (filtros.plan !== "todos" && item.dueno.plan !== filtros.plan) return false
    if (filtros.resultado !== "all" && item.resultado !== filtros.resultado) return false
    return true
  })
}

/** Zonas del semáforo presentes en la lista, ordenadas por nombre, para el selector. */
export function zonasDeDiagnosticos(items: DiagnosticoPanel[]): Array<{ id: string; nombre: string }> {
  const zonas = new Map<string, string>()
  for (const item of items) {
    if (item.dueno.zonaId) zonas.set(item.dueno.zonaId, item.dueno.zona ?? "Zona sin nombre")
  }
  return [...zonas.entries()].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
}
