"use client"

import Link from "next/link"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { ChevronRight } from "lucide-react"
import { diagnosisCopy, type DiagnosisKey } from "@/content/diagnosis"
import { adminHistoryCopy, historyCopy, resultFilters } from "@/content/history"
import { Thumbnail } from "@/components/diagnosis-parts"
import { formatConfidence } from "@/lib/diagnosis/presentation"
import { PLAN_ETIQUETA, type PlanPanel } from "@/lib/panel/dashboard"
import {
  FILTROS_INICIALES,
  OPCIONES_FECHA,
  SIN_ZONA,
  filtrarDiagnosticos,
  zonasDeDiagnosticos,
  type DiagnosticoPanel,
  type FiltroFecha,
  type FiltrosDiagnosticos,
} from "@/lib/panel/diagnosticos"
import { fetchDiagnosticosPanel, type ListaDiagnosticosPanel } from "@/lib/panel/diagnosticos-client"

const COLOR_RESULTADO: Record<DiagnosisKey, string> = {
  rust: "bg-red-50 text-red-800 ring-red-200",
  inconclusive: "bg-stone-100 text-stone-700 ring-stone-200",
  healthy: "bg-emerald-50 text-emerald-800 ring-emerald-200",
}

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" })

function ResultadoBadge({ resultado }: { resultado: DiagnosisKey }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ring-1 ${COLOR_RESULTADO[resultado]}`}>
      {diagnosisCopy.labels[resultado]}
    </span>
  )
}

const zonaOLote = (item: DiagnosticoPanel) => item.lote || item.dueno.zona || "—"

function Filtro({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold text-coffee-950">
        {label}
      </label>
      {children}
    </div>
  )
}

/** "Diagnósticos de todos": solo para el superadministrador. Lee la API del panel (verifica el rol). */
export function AdminHistory() {
  const [datos, setDatos] = useState<ListaDiagnosticosPanel | null>(null)
  const [error, setError] = useState("")
  const [filtros, setFiltros] = useState<FiltrosDiagnosticos>(FILTROS_INICIALES)

  useEffect(() => {
    let activo = true
    fetchDiagnosticosPanel()
      .then((lista) => activo && setDatos(lista))
      .catch((causa: unknown) => {
        if (activo) setError(causa instanceof Error ? causa.message : "No pudimos cargar los diagnósticos.")
      })
    return () => {
      activo = false
    }
  }, [])

  const items = useMemo(() => datos?.items ?? [], [datos])
  const visibles = useMemo(() => filtrarDiagnosticos(items, filtros, new Date()), [items, filtros])
  const zonas = useMemo(() => zonasDeDiagnosticos(items), [items])
  const cambiar = <K extends keyof FiltrosDiagnosticos>(clave: K, valor: FiltrosDiagnosticos[K]) =>
    setFiltros((actual) => ({ ...actual, [clave]: valor }))

  return (
    <main className="min-h-screen bg-white px-4 py-8 text-slate-900 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        <header>
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-coffee-700">{adminHistoryCopy.eyebrow}</p>
          <h1 className="mt-2 text-3xl font-bold text-coffee-950">{historyCopy.adminTitle}</h1>
          <p className="mt-3 max-w-2xl text-base leading-6 text-slate-600">{adminHistoryCopy.description}</p>
        </header>

        <section aria-label="Filtros" className="grid gap-4 rounded-2xl border border-coffee-100 bg-coffee-50/40 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <Filtro id="admin-busqueda" label="Buscar caficultor">
            <input
              id="admin-busqueda"
              type="search"
              className="input"
              placeholder="Nombre o correo"
              value={filtros.busqueda}
              onChange={(evento) => cambiar("busqueda", evento.target.value)}
            />
          </Filtro>
          <Filtro id="admin-zona" label="Zona del semáforo">
            <select id="admin-zona" className="input" value={filtros.zona} onChange={(evento) => cambiar("zona", evento.target.value)}>
              <option value="todas">Todas las zonas</option>
              {zonas.map((zona) => (
                <option key={zona.id} value={zona.id}>
                  {zona.nombre}
                </option>
              ))}
              <option value={SIN_ZONA}>{adminHistoryCopy.noZone}</option>
            </select>
          </Filtro>
          <Filtro id="admin-fecha" label="Fecha">
            <select id="admin-fecha" className="input" value={filtros.fecha} onChange={(evento) => cambiar("fecha", evento.target.value as FiltroFecha)}>
              {OPCIONES_FECHA.map((opcion) => (
                <option key={opcion.valor} value={opcion.valor}>
                  {opcion.etiqueta}
                </option>
              ))}
            </select>
          </Filtro>
          <Filtro id="admin-plan" label="Plan">
            <select id="admin-plan" className="input" value={filtros.plan} onChange={(evento) => cambiar("plan", evento.target.value as "todos" | PlanPanel)}>
              <option value="todos">Todos los planes</option>
              {(Object.keys(PLAN_ETIQUETA) as PlanPanel[]).map((plan) => (
                <option key={plan} value={plan}>
                  {PLAN_ETIQUETA[plan]}
                </option>
              ))}
            </select>
          </Filtro>
          <Filtro id="admin-resultado" label="Resultado">
            <select
              id="admin-resultado"
              className="input"
              value={filtros.resultado}
              onChange={(evento) => cambiar("resultado", evento.target.value as "all" | DiagnosisKey)}
            >
              {resultFilters.map((opcion) => (
                <option key={opcion.key} value={opcion.key}>
                  {opcion.label}
                </option>
              ))}
            </select>
          </Filtro>
        </section>

        {error ? (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            {error}
          </p>
        ) : !datos ? (
          <div className="flex flex-col gap-3" aria-label={historyCopy.loading}>
            <div className="h-24 animate-pulse rounded-2xl bg-coffee-50" />
            <div className="h-24 animate-pulse rounded-2xl bg-coffee-50" />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p role="status" aria-live="polite" className="text-sm font-semibold text-coffee-950">
                {adminHistoryCopy.counter(visibles.length, items.length)}
              </p>
              {datos.truncated && <p className="text-sm text-slate-600">{adminHistoryCopy.truncated(datos.limit)}</p>}
            </div>

            {items.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-coffee-200 p-8 text-center text-slate-600">{adminHistoryCopy.empty}</p>
            ) : visibles.length === 0 ? (
              <p className="rounded-2xl bg-coffee-50 p-6 text-center text-slate-700">{adminHistoryCopy.noMatches}</p>
            ) : (
              <>
                <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white md:block">
                  <table className="min-w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-[0.12em] text-slate-500">
                      <tr>
                        <th className="px-4 py-3 font-semibold">
                          <span className="sr-only">Miniatura</span>
                        </th>
                        <th className="px-4 py-3 font-semibold">Usuario</th>
                        <th className="px-4 py-3 font-semibold">Resultado</th>
                        <th className="px-4 py-3 font-semibold">Confianza</th>
                        <th className="px-4 py-3 font-semibold">Zona o lote</th>
                        <th className="px-4 py-3 font-semibold">Fecha</th>
                        <th className="px-4 py-3 font-semibold">
                          <span className="sr-only">Acciones</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibles.map((item) => (
                        <tr key={item.id} className="border-b border-slate-100 last:border-0">
                          <td className="px-4 py-3">
                            <Thumbnail src={item.imageUrl} alt={`Hoja con resultado ${diagnosisCopy.labels[item.resultado]}`} />
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-coffee-950">{item.dueno.nombre}</p>
                            <p className="text-xs text-slate-500">{item.dueno.email ?? "Sin correo"}</p>
                            <p className="mt-1 text-xs font-semibold text-coffee-800">{item.dueno.planEtiqueta}</p>
                          </td>
                          <td className="px-4 py-3">
                            <ResultadoBadge resultado={item.resultado} />
                          </td>
                          <td className="px-4 py-3 text-slate-700">{formatConfidence(item.confianza)}%</td>
                          <td className="px-4 py-3 text-slate-700">{zonaOLote(item)}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-700">{fechaHora(item.createdAt)}</td>
                          <td className="px-4 py-3">
                            <Link
                              href={`/historial/${item.id}`}
                              className="inline-flex min-h-10 items-center whitespace-nowrap rounded-xl border border-coffee-700 px-3 text-sm font-semibold text-coffee-900 hover:bg-coffee-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-coffee-700/20"
                            >
                              Ver detalle
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="flex flex-col gap-3 md:hidden" aria-label={historyCopy.adminTitle}>
                  {visibles.map((item) => (
                    <li key={item.id}>
                      <Link
                        href={`/historial/${item.id}`}
                        className="flex items-center gap-4 rounded-2xl border border-coffee-100 bg-white p-4 transition hover:border-coffee-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-coffee-700/20"
                      >
                        <Thumbnail src={item.imageUrl} alt={`Hoja con resultado ${diagnosisCopy.labels[item.resultado]}`} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <ResultadoBadge resultado={item.resultado} />
                            <span className="text-sm font-semibold text-slate-700">{formatConfidence(item.confianza)}%</span>
                          </div>
                          <p className="mt-2 truncate text-sm font-semibold text-coffee-950">
                            {item.dueno.nombre} · {item.dueno.planEtiqueta}
                          </p>
                          <p className="truncate text-xs text-slate-500">{item.dueno.email ?? "Sin correo"}</p>
                          <p className="mt-1 truncate text-sm text-slate-600">
                            {zonaOLote(item)} · {fechaHora(item.createdAt)}
                          </p>
                        </div>
                        <ChevronRight className="shrink-0 text-coffee-700" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </main>
  )
}
