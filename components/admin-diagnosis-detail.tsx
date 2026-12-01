"use client"

import Link from "next/link"
import { useEffect, useState, type ReactNode } from "react"
import { ArrowLeft } from "lucide-react"
import { diagnosisCopy } from "@/content/diagnosis"
import { adminHistoryCopy, historyCopy } from "@/content/history"
import { DiagnosisImage, DiagnosisPager } from "@/components/diagnosis-parts"
import { formatConfidence } from "@/lib/diagnosis/presentation"
import type { DiagnosticoPanel } from "@/lib/panel/diagnosticos"
import { fetchDiagnosticoPanel, fetchDiagnosticosPanel } from "@/lib/panel/diagnosticos-client"
import type { NivelRiesgo } from "@/lib/risk/types"
import { NIVELES_PRESENTACION, formatearFecha } from "@/lib/semaforo/presentacion"

const esNivel = (valor: string | null): valor is NivelRiesgo => valor !== null && valor in NIVELES_PRESENTACION

function SemaforoDelDia({ nivel, fecha }: { nivel: string | null; fecha: string | null }) {
  if (!esNivel(nivel)) return <>Sin dato</>
  const { etiqueta, colores } = NIVELES_PRESENTACION[nivel]
  return (
    <>
      <span
        className="inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold"
        style={{ backgroundColor: colores.fondo, borderColor: colores.borde, color: colores.texto }}
      >
        {etiqueta}
      </span>
      {fecha ? <span className="ml-2 text-slate-600">del {formatearFecha(fecha)}</span> : null}
    </>
  )
}

function Dato({ termino, children }: { termino: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-coffee-100 py-3 last:border-0 sm:flex-row sm:gap-4">
      <dt className="w-40 shrink-0 text-sm font-semibold text-slate-600">{termino}</dt>
      <dd className="min-w-0 text-sm text-coffee-950">{children}</dd>
    </div>
  )
}

/** Detalle de solo lectura para el superadministrador: sin compartir, sin editar nota y sin eliminar. */
export function AdminDiagnosisDetail({ id }: { id: string }) {
  const [item, setItem] = useState<DiagnosticoPanel | null>(null)
  const [vecinos, setVecinos] = useState<{ anterior?: string; siguiente?: string }>({})
  const [estado, setEstado] = useState<"cargando" | "listo" | "no_encontrado" | "error">("cargando")
  const [error, setError] = useState("")

  useEffect(() => {
    let activo = true
    setEstado("cargando")
    void (async () => {
      try {
        const [detalle, lista] = await Promise.all([
          fetchDiagnosticoPanel(id),
          fetchDiagnosticosPanel().catch(() => null),
        ])
        if (!activo) return
        const ids = lista?.items.map((diagnostico) => diagnostico.id) ?? []
        const indice = ids.indexOf(id)
        setVecinos(indice < 0 ? {} : { anterior: ids[indice - 1], siguiente: ids[indice + 1] })
        setItem(detalle)
        setEstado(detalle ? "listo" : "no_encontrado")
      } catch (causa) {
        if (!activo) return
        setError(causa instanceof Error ? causa.message : "No pudimos cargar este diagnóstico.")
        setEstado("error")
      }
    })()
    return () => {
      activo = false
    }
  }, [id])

  if (estado === "cargando") {
    return (
      <main className="min-h-screen bg-white px-4 py-8 text-slate-900">
        <div className="mx-auto max-w-xl animate-pulse space-y-4" aria-label={historyCopy.loading}>
          <div className="h-8 w-40 rounded bg-coffee-50" />
          <div className="h-64 rounded-2xl bg-coffee-50" />
        </div>
      </main>
    )
  }

  if (estado !== "listo" || !item) {
    return (
      <main className="min-h-screen bg-white px-4 py-8 text-slate-900">
        <div className="mx-auto max-w-xl">
          <Link href="/historial" className="inline-flex min-h-12 items-center text-coffee-800 underline">
            Volver a {historyCopy.adminTitle.toLowerCase()}
          </Link>
          <h1 className="mt-10 text-3xl font-bold text-coffee-950">Registro no encontrado</h1>
          {estado === "error" ? (
            <p role="alert" className="mt-3 text-lg text-slate-700">{error}</p>
          ) : (
            <p className="mt-3 text-lg text-slate-700">Este diagnóstico no existe o fue eliminado por su dueño.</p>
          )}
        </div>
      </main>
    )
  }

  const etiqueta = diagnosisCopy.labels[item.resultado]
  const fecha = new Date(item.createdAt).toLocaleString("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" })

  return (
    <main className="min-h-screen bg-white px-4 py-6 text-slate-900 sm:px-6">
      <article className="mx-auto flex max-w-xl flex-col gap-5">
        <Link href="/historial" className="inline-flex min-h-12 items-center gap-2 text-coffee-800 underline">
          <ArrowLeft aria-hidden="true" />
          {historyCopy.adminTitle}
        </Link>
        <h1 className="text-3xl font-bold text-coffee-950">Detalle del diagnóstico</h1>
        <DiagnosisImage src={item.imageUrl} alt={`Hoja con resultado ${etiqueta}`} />
        <section className="rounded-2xl border border-coffee-100 p-5">
          <h2 className="text-2xl font-bold text-coffee-950">{etiqueta}</h2>
          <p className="mt-2 text-lg">Confianza: {formatConfidence(item.confianza)}%</p>
          <p className="mt-1 text-sm text-slate-600">{fecha}</p>
          {item.lote && <p className="mt-2 text-sm">Lote o parcela: {item.lote}</p>}
        </section>
        <section aria-labelledby="admin-dueno" className="rounded-2xl border border-coffee-100 p-5">
          <h2 id="admin-dueno" className="text-lg font-bold text-coffee-950">Caficultor</h2>
          <dl className="mt-2">
            <Dato termino="Dueño">
              <p className="font-semibold">{item.dueno.nombre}</p>
              <p className="text-slate-600">{item.dueno.email ?? "Sin correo"}</p>
            </Dato>
            <Dato termino="Plan">{item.dueno.planEtiqueta}</Dato>
            <Dato termino="Zona del semáforo">{item.dueno.zona ?? adminHistoryCopy.noZone}</Dato>
            <Dato termino="Semáforo del día">
              <SemaforoDelDia nivel={item.semaforoDia} fecha={item.semaforoFecha} />
            </Dato>
            <Dato termino="Nota del usuario">
              {item.nota ? <p className="whitespace-pre-line">{item.nota}</p> : <span className="text-slate-600">{adminHistoryCopy.noNote}</span>}
            </Dato>
          </dl>
          <Link href="/panel/equipo" className="mt-4 inline-flex min-h-12 items-center font-semibold text-coffee-800 underline">
            {adminHistoryCopy.ownerLink}
          </Link>
        </section>
        <DiagnosisPager previousId={vecinos.anterior} nextId={vecinos.siguiente} />
      </article>
    </main>
  )
}
