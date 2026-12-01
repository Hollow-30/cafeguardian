import Link from "next/link"
import { AlertTriangle, ArrowRight, CheckCircle2 } from "lucide-react"
import { diagnosisCopy, type DiagnosisKey } from "@/content/diagnosis"
import {
  ESTADO_CORRIDA,
  formatearDecimal,
  HORA_CRON_TEXTO,
  PERIODOS,
  type ConteoResultado,
  type DiaSerie,
  type EstadoProcesoSemaforo,
  type PeriodoDias,
  type VencePronto,
} from "@/lib/panel/dashboard"
import { formatearFecha, NIVELES_PRESENTACION } from "@/lib/semaforo/presentacion"

// Bloques del resumen del panel. Componentes de servidor, sin estado: reciben los datos ya calculados.

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"]

/** "2026-12-01" -> "1 dic". */
export function fechaCorta(fecha: string) {
  const [, mes, dia] = fecha.split("-").map(Number)
  return `${dia} ${MESES_CORTOS[mes - 1]}`
}

const fechaHoraLima = new Intl.DateTimeFormat("es-PE", {
  timeZone: "America/Lima",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
})

export const COLOR_RESULTADO: Record<DiagnosisKey, string> = {
  rust: "bg-red-700",
  inconclusive: "bg-stone-400",
  healthy: "bg-emerald-300",
}

const tarjeta = "rounded-2xl border border-coffee-100 bg-white"

export function PanelPeriodSelector({ dias }: { dias: PeriodoDias }) {
  return (
    <nav aria-label="Periodo" className="flex w-fit gap-1 rounded-xl bg-coffee-900 p-1">
      {PERIODOS.map((opcion) => {
        const activo = opcion === dias
        return (
          <Link
            key={opcion}
            href={`/panel?dias=${opcion}`}
            aria-current={activo ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold transition ${
              activo ? "bg-white text-coffee-950" : "text-coffee-100 hover:bg-coffee-800"
            }`}
          >
            {opcion} días
          </Link>
        )
      })}
    </nav>
  )
}

export function PanelKpi({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <section className={`${tarjeta} p-4 sm:p-5`}>
      <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-coffee-700">{label}</h2>
      <p className="mt-2 text-3xl font-semibold text-coffee-950">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-600">{hint}</p>}
    </section>
  )
}

function Leyenda() {
  return (
    <ul className="flex flex-wrap gap-4 text-xs text-slate-700">
      {(["rust", "inconclusive", "healthy"] as const).map((clave) => (
        <li key={clave} className="flex items-center gap-1.5">
          <span className={`size-3 rounded-sm ${COLOR_RESULTADO[clave]}`} aria-hidden="true" />
          {diagnosisCopy.labels[clave]}
        </li>
      ))}
    </ul>
  )
}

export function PhotosByDayChart({
  serie,
  total,
  promedio,
  mayor,
}: {
  serie: DiaSerie[]
  total: number
  promedio: number
  mayor: DiaSerie | null
}) {
  const maximo = Math.max(1, ...serie.map((dia) => dia.total))
  const resumen = `${total} ${total === 1 ? "foto" : "fotos"} · promedio ${formatearDecimal(promedio)} por día`
  const etiqueta =
    `Fotos por día de los últimos ${serie.length} días: ${resumen}.` +
    (mayor ? ` Día con más fotos: ${formatearFecha(mayor.fecha)}, con ${mayor.total}.` : " No hubo fotos en el periodo.")

  return (
    <section className={`${tarjeta} p-5`} aria-labelledby="fotos-por-dia">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="fotos-por-dia" className="text-base font-semibold text-coffee-950">Fotos por día</h2>
        <p className="text-xs text-slate-600">Últimos {serie.length} días · {resumen}</p>
      </div>
      <div className="mt-4 overflow-x-auto">
        <div role="img" aria-label={etiqueta} className="flex h-48 min-w-[32rem] items-end gap-1 sm:min-w-0">
          {serie.map((dia, i) => {
            const mostrarMes = i === 0 || dia.fecha.endsWith("-01")
            return (
              <div key={dia.fecha} aria-hidden="true" className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                <span className="text-[11px] font-semibold text-coffee-900">{dia.total}</span>
                <div className="flex w-full max-w-8 flex-col-reverse overflow-hidden rounded-t" style={{ height: `${(dia.total / maximo) * 75}%` }}>
                  {(["healthy", "inconclusive", "rust"] as const).map((clave) =>
                    dia[clave] > 0 ? (
                      <span key={clave} className={COLOR_RESULTADO[clave]} style={{ height: `${(dia[clave] / dia.total) * 100}%` }} />
                    ) : null,
                  )}
                </div>
                <span className="whitespace-nowrap text-[10px] text-slate-500">
                  {mostrarMes ? fechaCorta(dia.fecha) : Number(dia.fecha.slice(8))}
                </span>
              </div>
            )
          })}
        </div>
      </div>
      <div className="mt-4">
        <Leyenda />
      </div>
    </section>
  )
}

export function ResultsBreakdown({ resultados }: { resultados: ConteoResultado[] }) {
  const total = resultados.reduce((suma, item) => suma + item.cantidad, 0)
  return (
    <section className={`${tarjeta} flex flex-col p-5`} aria-labelledby="resultados-periodo">
      <h2 id="resultados-periodo" className="text-base font-semibold text-coffee-950">Resultados del periodo</h2>
      <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-coffee-100" aria-hidden="true">
        {resultados.map((item) =>
          item.cantidad > 0 ? <span key={item.clave} className={COLOR_RESULTADO[item.clave]} style={{ width: `${(item.cantidad / total) * 100}%` }} /> : null,
        )}
      </div>
      <ul className="mt-4 flex flex-col gap-2 text-sm">
        {resultados.map((item) => (
          <li key={item.clave} className="flex items-center gap-2">
            <span className={`size-3 rounded-sm ${COLOR_RESULTADO[item.clave]}`} aria-hidden="true" />
            <span className="flex-1 text-slate-700">{diagnosisCopy.labels[item.clave]}</span>
            <span className="font-semibold text-coffee-950">{item.cantidad}</span>
            <span className="w-12 text-right text-slate-600">{item.porcentaje} %</span>
          </li>
        ))}
      </ul>
      <Link href="/historial" className="mt-auto inline-flex min-h-12 items-center gap-1 pt-4 text-sm font-semibold text-coffee-800 underline">
        Ver diagnósticos de todos <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  )
}

const iniciales = (nombre: string) =>
  nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0]?.toUpperCase())
    .join("") || "?"

export function ExpiringSoon({ items }: { items: VencePronto[] }) {
  return (
    <section className={`${tarjeta} flex flex-col p-5`} aria-labelledby="vencen-pronto">
      <h2 id="vencen-pronto" className="text-base font-semibold text-coffee-950">Vencen pronto</h2>
      {items.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600">Ningún plan vence en los próximos 14 días.</p>
      ) : (
        <ul className="mt-3 divide-y divide-coffee-100">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-3 py-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-coffee-100 text-xs font-semibold text-coffee-900" aria-hidden="true">
                {iniciales(item.nombre)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-coffee-950">{item.nombre}</span>
                <span className="block text-xs text-slate-600">{item.plan}</span>
              </span>
              <span className="text-sm font-semibold text-coffee-950">{fechaCorta(item.terminaEn)}</span>
            </li>
          ))}
        </ul>
      )}
      <Link href="/panel/equipo" className="mt-auto inline-flex min-h-12 items-center gap-1 pt-4 text-sm font-semibold text-coffee-800 underline">
        Ver usuarios y planes <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  )
}

function DatoSemaforo({ titulo, valor, detalle }: { titulo: string; valor: string; detalle?: string }) {
  return (
    <div className="rounded-xl bg-coffee-50 p-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-coffee-700">{titulo}</p>
      <p className="mt-1 text-sm font-semibold text-coffee-950">{valor}</p>
      {detalle && <p className="text-xs text-slate-600">{detalle}</p>}
    </div>
  )
}

export function SemaforoStatus({ estado }: { estado: EstadoProcesoSemaforo | null }) {
  if (!estado) {
    return (
      <section className={`${tarjeta} p-5`} aria-labelledby="estado-semaforo">
        <h2 id="estado-semaforo" className="text-base font-semibold text-coffee-950">Estado del semáforo</h2>
        <p role="status" className="mt-3 text-sm text-slate-700">No pudimos leer el estado del semáforo. Vuelve a intentar en unos minutos.</p>
      </section>
    )
  }

  const corrida =
    estado.corrida.tipo === "cron"
      ? { titulo: "Última corrida", valor: fechaHoraLima.format(new Date(estado.corrida.inicio)), detalle: ESTADO_CORRIDA[estado.corrida.estado] ?? estado.corrida.estado }
      : { titulo: "Último dato", valor: estado.corrida.fecha ? formatearFecha(estado.corrida.fecha) : "Sin datos", detalle: undefined }

  return (
    <section className={`${tarjeta} p-5`} aria-labelledby="estado-semaforo">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="estado-semaforo" className="text-base font-semibold text-coffee-950">Estado del semáforo</h2>
        {!estado.alerta && estado.total > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="size-3.5" aria-hidden="true" /> Todo al día
          </span>
        )}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <DatoSemaforo {...corrida} />
        <DatoSemaforo titulo="Próxima" valor={`${fechaCorta(estado.proxima)}, ${HORA_CRON_TEXTO}`} detalle="hora de Lima" />
        <DatoSemaforo
          titulo="Zonas calculadas"
          valor={`${estado.calculadas} de ${estado.total}`}
          detalle={estado.fechaDato ? `con dato del ${formatearFecha(estado.fechaDato)}` : undefined}
        />
      </div>
      {estado.alerta && (
        <div
          role="alert"
          className={`mt-4 flex gap-2 rounded-xl border p-3 text-sm ${
            estado.alerta.tono === "rojo" ? "border-red-300 bg-red-50 text-red-900" : "border-amber-300 bg-amber-50 text-amber-950"
          }`}
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <ul className="flex flex-col gap-1">
            {estado.alerta.motivos.map((motivo) => <li key={motivo}>{motivo}</li>)}
          </ul>
        </div>
      )}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[30rem] text-left text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-[0.12em] text-coffee-700">
              <th scope="col" className="py-2 font-semibold">Zona</th>
              <th scope="col" className="py-2 font-semibold">Nivel</th>
              <th scope="col" className="py-2 font-semibold">Motivo</th>
              <th scope="col" className="py-2 text-right font-semibold">Dato del</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-coffee-100">
            {estado.filas.map((fila) => {
              const presentacion = fila.nivel ? NIVELES_PRESENTACION[fila.nivel] : null
              return (
                <tr key={fila.zonaId}>
                  <th scope="row" className="py-2 pr-3 font-semibold text-coffee-950">{fila.zona}</th>
                  <td className="py-2 pr-3">
                    {presentacion ? (
                      <span
                        className="inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold"
                        style={{ backgroundColor: presentacion.colores.fondo, borderColor: presentacion.colores.borde, color: presentacion.colores.texto }}
                      >
                        {presentacion.etiqueta}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500">Sin dato</span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-slate-700">{fila.motivo ?? "—"}</td>
                  <td className="py-2 text-right text-slate-700">
                    {fila.fecha ? fechaCorta(fila.fecha) : "—"}
                    {!fila.alDia && fila.fecha && <span className="sr-only"> (desactualizado)</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
