// Cálculos del resumen del panel del superadministrador. Todo es puro: recibe filas ya
// leídas de tablas existentes (profiles/suscripciones, fotos, pagos, zonas_clima,
// riesgo_diario, cron_runs) y la hora actual. Los días se cuentan en hora de Lima.
import type { DiagnosisKey } from "@/content/diagnosis"
import { fechaEnLima } from "@/lib/cron/fecha-lima"
import { getResultPresentation } from "@/lib/diagnosis/presentation"
import { confidenceToPercent, mapLabel } from "@/lib/historial/entries"
import { startOfMonthLima } from "@/lib/plans/resolve"
import type { NivelRiesgo } from "@/lib/risk/types"
import { estadoSemaforo } from "@/lib/semaforo/estado"
import type { PanelUsuario } from "./users"

// ---------- Periodo ----------

export const PERIODOS = [7, 14, 30] as const
export type PeriodoDias = (typeof PERIODOS)[number]
export const PERIODO_POR_DEFECTO: PeriodoDias = 14

/** `?dias=` de la URL: solo 7, 14 o 30; cualquier otro valor da 14. */
export function parsePeriodo(valor: string | string[] | undefined): PeriodoDias {
  const texto = Array.isArray(valor) ? valor[0] : valor
  const numero = Number(texto)
  return (PERIODOS as readonly number[]).includes(numero) ? (numero as PeriodoDias) : PERIODO_POR_DEFECTO
}

// ---------- Fechas de Lima ----------

const aDiaUtc = (fecha: string) => {
  const [anio, mes, dia] = fecha.split("-").map(Number)
  return Date.UTC(anio, mes - 1, dia)
}

/** Suma (o resta) días a una fecha "AAAA-MM-DD" sin depender de la zona horaria del equipo. */
export function sumarDias(fecha: string, dias: number): string {
  return new Date(aDiaUtc(fecha) + dias * 86_400_000).toISOString().slice(0, 10)
}

/** Los últimos `n` días de Lima, del más antiguo a hoy. */
export function diasDeLima(n: number, ahora: Date): string[] {
  const hoy = fechaEnLima(ahora)
  return Array.from({ length: n }, (_, i) => sumarDias(hoy, i - (n - 1)))
}

/** Medianoche de Lima de ese día, en ISO UTC (Lima es UTC-5 todo el año). */
export function inicioDelDiaLima(fecha: string): string {
  return `${fecha}T05:00:00.000Z`
}

const diaDeLima = (iso: string) => fechaEnLima(new Date(iso))

// ---------- Planes ----------

export type PlanPanel = "prueba" | "premium" | "gratis"
export const PLAN_ETIQUETA: Record<PlanPanel, string> = {
  prueba: "Prueba 30 días",
  premium: "Premium",
  gratis: "Gratis",
}

/** Misma lógica que /panel/equipo: suscripción vigente; prueba_30 = prueba, otro plan = Premium. */
export function planDeUsuario(user: Pick<PanelUsuario, "suscripcion_estado" | "plan_codigo">): PlanPanel {
  if (user.suscripcion_estado !== "activa" || !user.plan_codigo) return "gratis"
  return user.plan_codigo === "prueba_30" ? "prueba" : "premium"
}

const esCaficultor = (user: PanelUsuario) => user.rol === "caficultor"

export function contarPlanes(users: PanelUsuario[]) {
  const caficultores = users.filter(esCaficultor)
  const conteo = { caficultores: caficultores.length, prueba: 0, premium: 0, gratis: 0 }
  for (const user of caficultores) conteo[planDeUsuario(user)] += 1
  return conteo
}

// ---------- Fotos ----------

export type FotoPanel = {
  created_at: string
  profile_id: string
  resultado_etiqueta: string | null
  confianza: number | string | null
}

/** Resultado que vio el caficultor: etiqueta guardada + umbral de confianza. */
export function resultadoDeFoto(foto: Pick<FotoPanel, "resultado_etiqueta" | "confianza">): DiagnosisKey {
  const confianza = foto.confianza === null ? null : Number(foto.confianza)
  return getResultPresentation(mapLabel(foto.resultado_etiqueta), confidenceToPercent(confianza)).result
}

export function fotosHoyLima(fotos: FotoPanel[], ahora: Date): number {
  const hoy = fechaEnLima(ahora)
  return fotos.filter((foto) => diaDeLima(foto.created_at) === hoy).length
}

/** Caficultores distintos con al menos una foto en los últimos 7 días de Lima (hoy incluido). */
export function activos7Dias(fotos: FotoPanel[], users: PanelUsuario[], ahora: Date) {
  const dias = new Set(diasDeLima(7, ahora))
  const caficultores = new Set(users.filter(esCaficultor).map((user) => user.id))
  const activos = new Set<string>()
  for (const foto of fotos) {
    if (caficultores.has(foto.profile_id) && dias.has(diaDeLima(foto.created_at))) activos.add(foto.profile_id)
  }
  return { activos: activos.size, total: caficultores.size }
}

export type DiaSerie = { fecha: string; rust: number; inconclusive: number; healthy: number; total: number }

/** Una entrada por día del periodo, también los días sin fotos. */
export function serieFotosPorDia(fotos: FotoPanel[], dias: number, ahora: Date): DiaSerie[] {
  const serie = new Map(diasDeLima(dias, ahora).map((fecha) => [fecha, { fecha, rust: 0, inconclusive: 0, healthy: 0, total: 0 }]))
  for (const foto of fotos) {
    const dia = serie.get(diaDeLima(foto.created_at))
    if (!dia) continue
    dia[resultadoDeFoto(foto)] += 1
    dia.total += 1
  }
  return [...serie.values()]
}

export function resumenSerie(serie: DiaSerie[]) {
  const total = serie.reduce((suma, dia) => suma + dia.total, 0)
  const promedio = serie.length ? total / serie.length : 0
  const mayor = serie.reduce<DiaSerie | null>((max, dia) => (dia.total > (max?.total ?? 0) ? dia : max), null)
  return { total, promedio, mayor }
}

/** 3.43 -> "3,4" (coma decimal, como se escribe en Perú en textos). */
export function formatearDecimal(valor: number): string {
  return valor.toFixed(1).replace(".", ",")
}

export const RESULTADOS_ORDEN: DiagnosisKey[] = ["rust", "inconclusive", "healthy"]

export type ConteoResultado = { clave: DiagnosisKey; cantidad: number; porcentaje: number }

/** Cantidad y porcentaje por resultado. Los porcentajes enteros suman 100 (método del mayor resto). */
export function resultadosDelPeriodo(serie: DiaSerie[]): ConteoResultado[] {
  const cantidades = RESULTADOS_ORDEN.map((clave) => ({ clave, cantidad: serie.reduce((suma, dia) => suma + dia[clave], 0) }))
  const total = cantidades.reduce((suma, item) => suma + item.cantidad, 0)
  if (total === 0) return cantidades.map((item) => ({ ...item, porcentaje: 0 }))
  const crudos = cantidades.map((item) => (item.cantidad * 100) / total)
  const enteros = crudos.map(Math.floor)
  let faltan = 100 - enteros.reduce((suma, valor) => suma + valor, 0)
  const porResto = crudos.map((valor, i) => ({ i, resto: valor - enteros[i] })).sort((a, b) => b.resto - a.resto)
  for (const { i } of porResto) {
    if (faltan <= 0) break
    enteros[i] += 1
    faltan -= 1
  }
  return cantidades.map((item, i) => ({ ...item, porcentaje: enteros[i] }))
}

// ---------- Vencen pronto ----------

export type VencePronto = { id: string; nombre: string; plan: string; terminaEn: string }

/** Caficultores con prueba o Premium vigente que vence entre hoy y hoy + `ventana` días. */
export function vencenPronto(users: PanelUsuario[], ahora: Date, ventana = 14, tope = 5): VencePronto[] {
  const hoy = fechaEnLima(ahora)
  const limite = sumarDias(hoy, ventana)
  return users
    .filter((user) => esCaficultor(user) && planDeUsuario(user) !== "gratis" && user.termina_en !== null)
    .filter((user) => (user.termina_en as string) >= hoy && (user.termina_en as string) <= limite)
    .sort((a, b) => (a.termina_en as string).localeCompare(b.termina_en as string) || a.full_name.localeCompare(b.full_name))
    .slice(0, tope)
    .map((user) => ({ id: user.id, nombre: user.full_name, plan: PLAN_ETIQUETA[planDeUsuario(user)], terminaEn: user.termina_en as string }))
}

// ---------- Ingreso del mes ----------

export type PagoPanel = { monto: number | string; estado: string; revisado_en: string | null }

/** Suma de pagos aprobados del mes (hora de Lima, por fecha de aprobación). `null` si no hay pagos aprobados. */
export function ingresoDelMes(pagos: PagoPanel[], ahora: Date): number | null {
  const aprobados = pagos.filter((pago) => pago.estado === "aprobado" && Number(pago.monto) > 0)
  if (aprobados.length === 0) return null
  const desde = startOfMonthLima(ahora)
  const suma = aprobados
    .filter((pago) => pago.revisado_en !== null && pago.revisado_en >= desde)
    .reduce((total, pago) => total + Number(pago.monto), 0)
  return Math.round(suma * 100) / 100
}

// ---------- Estado del semáforo ----------

/** El cron corre a las 11:00 UTC = 6:00 a. m. de Lima. */
export const HORA_CRON_LIMA = 6
export const HORA_CRON_TEXTO = "6:00 a. m."

export type ZonaPanel = { id: string; nombre: string }
export type RiesgoPanel = {
  zona_clima_id: string
  fecha: string
  nivel: string
  motivo: string
  calculado_en: string | null
}
export type CorridaPanel = { inicio: string; fin: string | null; estado: string }

export type FilaSemaforo = {
  zonaId: string
  zona: string
  nivel: NivelRiesgo | null
  motivo: string | null
  fecha: string | null
  alDia: boolean
}

export const ESTADO_CORRIDA: Record<string, string> = {
  ok: "Correcta",
  parcial: "Terminó con zonas sin calcular",
  error: "Falló",
  en_curso: "En curso",
}

export type AlertaSemaforo = { tono: "amarillo" | "rojo"; motivos: string[] }

export type EstadoProcesoSemaforo = {
  total: number
  calculadas: number
  faltantes: string[]
  fechaDato: string | null
  filas: FilaSemaforo[]
  corrida: { tipo: "cron"; inicio: string; estado: string } | { tipo: "ultimo_dato"; fecha: string | null }
  proxima: string
  alerta: AlertaSemaforo | null
}

const formatoHoraLima = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Lima", hour: "2-digit", hourCycle: "h23" })

/** Fecha (Lima) de la próxima corrida: hoy si aún no son las 6:00, si no mañana. */
export function proximaCorrida(ahora: Date): string {
  const hoy = fechaEnLima(ahora)
  return Number(formatoHoraLima.format(ahora)) < HORA_CRON_LIMA ? hoy : sumarDias(hoy, 1)
}

/**
 * X de Y zonas con dato para la fecha esperada. Reutiliza `estadoSemaforo`, la misma regla del
 * aviso del caficultor (antes de las 12:00 de Lima vale el dato de ayer).
 */
export function estadoProcesoSemaforo(input: {
  zonas: ZonaPanel[]
  riesgos: RiesgoPanel[]
  ultimaCorrida: CorridaPanel | null
  ahora: Date
}): EstadoProcesoSemaforo {
  const ultimoPorZona = new Map<string, RiesgoPanel>()
  for (const riesgo of input.riesgos) {
    const actual = ultimoPorZona.get(riesgo.zona_clima_id)
    if (!actual || riesgo.fecha > actual.fecha) ultimoPorZona.set(riesgo.zona_clima_id, riesgo)
  }

  const filas: FilaSemaforo[] = input.zonas.map((zona) => {
    const riesgo = ultimoPorZona.get(zona.id) ?? null
    const estado = estadoSemaforo({
      lectura: {
        error: false,
        zona,
        riesgo: riesgo ? { fecha: riesgo.fecha, nivel: riesgo.nivel, indice: 0, motivo: riesgo.motivo, detalle: null } : null,
      },
      ahora: input.ahora,
    })
    const nivel = estado.tipo === "dato_de_hoy" || estado.tipo === "dato_vencido" ? estado.riesgo.nivel : null
    return {
      zonaId: zona.id,
      zona: zona.nombre,
      nivel,
      motivo: riesgo?.motivo ?? null,
      fecha: riesgo?.fecha ?? null,
      alDia: estado.tipo === "dato_de_hoy",
    }
  })

  const faltantes = filas.filter((fila) => !fila.alDia).map((fila) => fila.zona)
  const fechasAlDia = filas.filter((fila) => fila.alDia && fila.fecha).map((fila) => fila.fecha as string)
  const fechaDato = fechasAlDia.length ? fechasAlDia.sort().at(-1) ?? null : null

  const ultimoCalculo = input.riesgos.reduce<string | null>(
    (max, riesgo) => (riesgo.calculado_en && (!max || riesgo.calculado_en > max) ? riesgo.calculado_en : max),
    null,
  )
  const corrida: EstadoProcesoSemaforo["corrida"] = input.ultimaCorrida
    ? { tipo: "cron", inicio: input.ultimaCorrida.inicio, estado: input.ultimaCorrida.estado }
    : { tipo: "ultimo_dato", fecha: ultimoCalculo ? fechaEnLima(new Date(ultimoCalculo)) : null }

  const motivos: string[] = []
  let tono: AlertaSemaforo["tono"] = "amarillo"
  if (input.ultimaCorrida?.estado === "error") {
    motivos.push("La última corrida falló.")
    tono = "rojo"
  } else if (input.ultimaCorrida?.estado === "parcial") {
    motivos.push("La última corrida terminó con zonas sin calcular.")
  }
  if (faltantes.length) {
    const texto = faltantes.length === 1 ? "Falta 1 zona" : `Faltan ${faltantes.length} zonas`
    motivos.push(`${texto}: ${faltantes.join(", ")}. Los caficultores de esas zonas verán el dato anterior.`)
  }

  return {
    total: input.zonas.length,
    calculadas: filas.length - faltantes.length,
    faltantes,
    fechaDato,
    filas,
    corrida,
    proxima: proximaCorrida(input.ahora),
    alerta: motivos.length ? { tono, motivos } : null,
  }
}

// ---------- Tablero completo ----------

export type PanelDashboard = {
  dias: PeriodoDias
  planes: ReturnType<typeof contarPlanes>
  ingresoMes: number | null
  fotosHoy: number
  activos: { activos: number; total: number }
  serie: DiaSerie[]
  resumen: { total: number; promedio: number; mayor: DiaSerie | null }
  resultados: ConteoResultado[]
  vencen: VencePronto[]
  /** `null` si no se pudo leer el semáforo. */
  semaforo: EstadoProcesoSemaforo | null
  /** Se llegó al tope de filas al leer fotos: las cifras pueden quedarse cortas. */
  recortado: boolean
}

export function construirDashboard(input: {
  dias: PeriodoDias
  users: PanelUsuario[]
  fotos: FotoPanel[]
  fotosRecortadas: boolean
  pagos: PagoPanel[] | null
  semaforo: { zonas: ZonaPanel[]; riesgos: RiesgoPanel[]; ultimaCorrida: CorridaPanel | null } | null
  ahora: Date
}): PanelDashboard {
  const serie = serieFotosPorDia(input.fotos, input.dias, input.ahora)
  return {
    dias: input.dias,
    planes: contarPlanes(input.users),
    ingresoMes: input.pagos ? ingresoDelMes(input.pagos, input.ahora) : null,
    fotosHoy: fotosHoyLima(input.fotos, input.ahora),
    activos: activos7Dias(input.fotos, input.users, input.ahora),
    serie,
    resumen: resumenSerie(serie),
    resultados: resultadosDelPeriodo(serie),
    vencen: vencenPronto(input.users, input.ahora),
    semaforo: input.semaforo ? estadoProcesoSemaforo({ ...input.semaforo, ahora: input.ahora }) : null,
    recortado: input.fotosRecortadas,
  }
}
