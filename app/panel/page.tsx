import { redirect } from "next/navigation"
import { ShieldCheck } from "lucide-react"
import {
  ExpiringSoon,
  PanelKpi,
  PanelPeriodSelector,
  PhotosByDayChart,
  ResultsBreakdown,
  SemaforoStatus,
} from "@/components/panel/dashboard-sections"
import { getAuthUser } from "@/lib/auth/session"
import { formatearDecimal, parsePeriodo } from "@/lib/panel/dashboard"
import { getPanelDashboard, PanelAccessError, TOPE_FILAS } from "@/lib/panel/data"

type PanelPageProps = { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }

const soles = (monto: number) => `S/ ${Number.isInteger(monto) ? monto : formatearDecimal(monto)}`

export default async function PanelPage({ searchParams }: PanelPageProps) {
  const dias = parsePeriodo((await searchParams).dias)
  let dashboard
  try {
    dashboard = await getPanelDashboard(await getAuthUser(), dias)
  } catch (error) {
    if (error instanceof PanelAccessError) redirect(error.status === 401 ? "/login" : "/acceso-denegado")
    throw error
  }
  const { planes, activos } = dashboard

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-8">
      <section className="flex flex-col gap-5 rounded-3xl bg-coffee-950 px-6 py-7 text-white sm:px-10 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-4">
          <div className="hidden size-12 shrink-0 items-center justify-center rounded-2xl bg-coffee-800 sm:flex">
            <ShieldCheck className="size-6 text-coffee-300" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-coffee-300">Superadministrador</p>
            <h1 className="mt-2 text-3xl font-semibold">Panel del equipo</h1>
            <p className="mt-3 max-w-lg text-sm leading-6 text-coffee-100/75">
              Cómo va el uso de la app: caficultores, planes, fotos por día y estado del semáforo.
              Solo visible para el Superadministrador.
            </p>
          </div>
        </div>
        <PanelPeriodSelector dias={dias} />
      </section>

      {dashboard.recortado && (
        <p role="status" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Datos recortados: se leyeron las {TOPE_FILAS.toLocaleString("es-PE")} fotos más recientes. Las cifras de fotos pueden quedarse cortas.
        </p>
      )}

      <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <PanelKpi label="Caficultores" value={planes.caficultores} hint="registrados" />
        <PanelKpi label="En prueba 30 días" value={planes.prueba} hint="prueba vigente" />
        <PanelKpi
          label="Premium activo"
          value={planes.premium}
          hint={dashboard.ingresoMes !== null ? `ingreso del mes: ${soles(dashboard.ingresoMes)}` : "plan Premium vigente"}
        />
        <PanelKpi label="Gratis" value={planes.gratis} hint="sin plan activo" />
        <PanelKpi label="Fotos hoy" value={dashboard.fotosHoy} hint="hora de Lima" />
        <PanelKpi label="Activos 7 días" value={activos.activos} hint={`de ${activos.total} caficultores`} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[2fr_1fr]">
        <PhotosByDayChart serie={dashboard.serie} {...dashboard.resumen} />
        <ResultsBreakdown resultados={dashboard.resultados} />
        <SemaforoStatus estado={dashboard.semaforo} />
        <ExpiringSoon items={dashboard.vencen} />
      </div>
    </main>
  )
}
