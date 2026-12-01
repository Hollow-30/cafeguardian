"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { ArrowLeft, ArrowRight, ImageOff, Share2, Trash2, ZoomIn, ZoomOut } from "lucide-react"
import { diagnosisCopy, getDiagnosisOrigin } from "@/content/diagnosis"
import { historyCopy, noteCopy } from "@/content/history"
import { getCurrentUserId } from "@/lib/auth/current-user-client"
import { planIncludesNotes } from "@/lib/plans/features"
import type { PlanEstadoResponse } from "@/lib/plans/estado"
import { formatConfidence } from "@/lib/diagnosis/presentation"
import {
  deleteFotoHistorial,
  fetchFotoHistorial,
  fetchFotosHistorial,
  updateFotoNota,
} from "@/lib/fotos/history-client"
import {
  localDiagnosisToEntry,
  mergeHistoryEntries,
  remoteFotoToEntry,
  type HistoryEntry,
} from "@/lib/historial/entries"
import {
  deleteDiagnosis,
  deleteDiagnosesByPhotoId,
  getDiagnosis,
  listDiagnoses,
  updateDiagnosisNote,
} from "@/lib/storage/diagnosesRepo"

export function diagnosisSummary(entry: HistoryEntry) {
  return `${getDiagnosisOrigin(entry.isDemo)}. Diagnóstico: ${diagnosisCopy.labels[entry.label]}. Confianza: ${formatConfidence(entry.confidence)}%. Fecha: ${new Date(entry.createdAt).toLocaleString("es-PE")}.`
}

export async function shareDiagnosis(entry: HistoryEntry, imageUrl: string) {
  const text = diagnosisSummary(entry)
  if (typeof navigator !== "undefined" && navigator.share && entry.blob) {
    await navigator.share({
      title: "Diagnóstico de hoja",
      text,
      files: [new File([entry.blob], "hoja.jpg", { type: entry.blob.type || "image/jpeg" })],
    })
    return "shared" as const
  }
  const link = document.createElement("a")
  link.href = imageUrl
  link.download = "hoja-diagnostico.jpg"
  link.click()
  await navigator.clipboard?.writeText(text)
  return "fallback" as const
}

/** Quién puede escribir notas: se decide con el plan (tabla de planes), solo en la interfaz. */
type NotesAccess = "loading" | "allowed" | "blocked" | "unknown"
const NOTE_SAVED_MS = 3000

export function DiagnosisDetail({ id }: { id: string }) {
  const router = useRouter()
  const [entry, setEntry] = useState<HistoryEntry | null>(null)
  const [all, setAll] = useState<HistoryEntry[]>([])
  const [note, setNote] = useState("")
  const [savedNote, setSavedNote] = useState("")
  const [noteStatus, setNoteStatus] = useState<"idle" | "saved" | "error">("idle")
  const [notesAccess, setNotesAccess] = useState<NotesAccess>("loading")
  const [imageUrl, setImageUrl] = useState("")
  const [imageBroken, setImageBroken] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [shareMessage, setShareMessage] = useState("")
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState("")
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    let objectUrl = ""

    void (async () => {
      setLoading(true)
      const userId = await getCurrentUserId()
      const localRows = userId ? await listDiagnoses(userId) : []
      const localEntries = localRows.map(localDiagnosisToEntry)
      let remoteEntries: HistoryEntry[] = []
      try {
        remoteEntries = (await fetchFotosHistorial()).map(remoteFotoToEntry)
      } catch {
        remoteEntries = []
      }
      const merged = mergeHistoryEntries(remoteEntries, localEntries)
      let current = merged.find((item) => item.id === id) ?? null

      if (!current) {
        try {
          const remote = await fetchFotoHistorial(id)
          current = remoteFotoToEntry(remote.item)
        } catch {
          current = null
        }
      }

      if (!active) return
      setAll(merged.length ? merged : current ? [current] : [])
      setEntry(current)
      setNote(current?.note ?? "")
      setSavedNote(current?.note ?? "")
      setImageBroken(false)

      if (current?.imageUrl) {
        setImageUrl(current.imageUrl)
      } else if (current?.blob) {
        objectUrl = URL.createObjectURL(current.blob)
        setImageUrl(objectUrl)
      } else {
        setImageUrl("")
      }
      setLoading(false)
    })()

    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [id])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const response = await fetch("/api/planes/estado", { credentials: "same-origin", cache: "no-store" })
        const body = (await response.json().catch(() => null)) as PlanEstadoResponse | null
        if (!active) return
        if (!response.ok || !body?.status) {
          setNotesAccess("unknown")
          return
        }
        setNotesAccess(planIncludesNotes(body.status.plan) ? "allowed" : "blocked")
      } catch {
        if (active) setNotesAccess("unknown")
      }
    })()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (noteStatus !== "saved") return
    const timer = setTimeout(() => setNoteStatus("idle"), NOTE_SAVED_MS)
    return () => clearTimeout(timer)
  }, [noteStatus])

  const canEditNote = notesAccess === "allowed"
  const index = entry ? all.findIndex((item) => item.id === entry.id) : -1
  const previous = index > 0 ? all[index - 1] : undefined
  const next = index >= 0 && index < all.length - 1 ? all[index + 1] : undefined
  const date = entry
    ? new Date(entry.createdAt).toLocaleString("es-PE", { dateStyle: "medium", timeStyle: "short" })
    : ""

  async function persistNote(value: string) {
    if (!canEditNote || value === savedNote) return
    setNoteStatus("idle")
    let failed = false
    const remoteId = entry?.remoteId ?? (entry?.source === "remote" ? entry.id : null)
    if (remoteId) {
      try {
        await updateFotoNota(remoteId, value)
      } catch (cause) {
        // Si falla la nube, igual se intenta local, pero se avisa del error.
        console.error("No se pudo guardar la nota en la nube.", cause)
        failed = true
      }
    }
    try {
      const userId = await getCurrentUserId()
      if (userId) {
        const local = await getDiagnosis(id, userId)
        if (local) await updateDiagnosisNote(id, value)
        else if (remoteId) {
          const byRemote = await getDiagnosis(remoteId, userId)
          if (byRemote) await updateDiagnosisNote(byRemote.id, value)
        }
      }
    } catch (cause) {
      console.error("No se pudo guardar la nota en este dispositivo.", cause)
      failed = true
    }
    if (failed) {
      setNoteStatus("error")
      return
    }
    setSavedNote(value)
    setNoteStatus("saved")
  }

  async function removeEntry() {
    if (!entry) return
    setDeleting(true)
    setDeleteError("")
    try {
      if (entry.remoteId) {
        await deleteFotoHistorial(entry.remoteId)
        await deleteDiagnosesByPhotoId(entry.remoteId)
      }
      if (entry.source === "local") {
        await deleteDiagnosis(entry.id)
      }
      router.push("/historial")
      router.refresh()
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "No se pudo eliminar.")
      setDeleting(false)
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-white px-4 py-8 text-slate-900">
        <div className="mx-auto max-w-xl animate-pulse space-y-4">
          <div className="h-8 w-40 rounded bg-coffee-50" />
          <div className="h-64 rounded-2xl bg-coffee-50" />
        </div>
      </main>
    )
  }

  if (!entry) {
    return (
      <main className="min-h-screen bg-white px-4 py-8 text-slate-900">
        <div className="mx-auto max-w-xl">
          <Link href="/historial" className="inline-flex min-h-12 items-center text-coffee-800 underline">Volver al historial</Link>
          <h1 className="mt-10 text-3xl font-bold text-coffee-950">Registro no encontrado</h1>
          <p className="mt-3 text-lg text-slate-700">Este diagnóstico no está disponible o no tienes acceso.</p>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-white px-4 py-6 text-slate-900 sm:px-6">
      <article className="mx-auto flex max-w-xl flex-col gap-5">
        <Link href="/historial" className="inline-flex min-h-12 items-center gap-2 text-coffee-800 underline">
          <ArrowLeft aria-hidden="true" />
          Historial
        </Link>
        <h1 className="text-3xl font-bold text-coffee-950">Detalle del diagnóstico</h1>
        <div className="overflow-hidden rounded-2xl border border-coffee-100 bg-coffee-50 p-2">
          {imageUrl && !imageBroken ? (
            <img
              src={imageUrl}
              alt={`Hoja con resultado ${diagnosisCopy.labels[entry.label]}`}
              className="max-h-[28rem] w-full object-contain transition-transform"
              style={{ transform: `scale(${zoom})` }}
              onError={() => setImageBroken(true)}
            />
          ) : (
            <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-slate-600">
              <ImageOff className="size-10 text-coffee-700" aria-hidden="true" />
              <p>{historyCopy.imageUnavailable}</p>
            </div>
          )}
        </div>
        <div className="flex gap-3">
          <button type="button" aria-label="Alejar imagen" className="min-h-12 rounded-xl border border-coffee-200 px-4 hover:bg-coffee-50" onClick={() => setZoom((value) => Math.max(1, value - 0.25))}>
            <ZoomOut aria-hidden="true" />
          </button>
          <button type="button" aria-label="Acercar imagen" className="min-h-12 rounded-xl border border-coffee-200 px-4 hover:bg-coffee-50" onClick={() => setZoom((value) => Math.min(2, value + 0.25))}>
            <ZoomIn aria-hidden="true" />
          </button>
        </div>
        <section className="rounded-2xl border border-coffee-100 p-5">
          <h2 className="text-2xl font-bold text-coffee-950">{diagnosisCopy.labels[entry.label]}</h2>
          <p className="mt-2 text-sm font-semibold">{getDiagnosisOrigin(entry.isDemo)}</p>
          <p className="mt-2 text-lg">Confianza: {formatConfidence(entry.confidence)}%</p>
          <p className="mt-1 text-sm text-slate-600">{date}</p>
          <p className="mt-1 text-sm text-slate-600">{entry.status === "offline" ? historyCopy.offline : historyCopy.synced}</p>
          {entry.lote && <p className="mt-2 text-sm">Lote o parcela: {entry.lote}</p>}
        </section>
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-2 font-semibold" htmlFor="diagnosis-note">
            {noteCopy.label}
            <textarea
              id="diagnosis-note"
              value={note}
              readOnly={!canEditNote}
              aria-describedby={canEditNote ? undefined : "diagnosis-note-access"}
              onChange={(event) => setNote(event.target.value)}
              onBlur={() => void persistNote(note)}
              className="min-h-28 rounded-xl border border-coffee-200 p-3 font-normal outline-none read-only:bg-coffee-50 read-only:text-slate-700 focus:border-coffee-700 focus:ring-4 focus:ring-coffee-700/15"
              placeholder={canEditNote ? noteCopy.placeholder : undefined}
            />
          </label>
          {notesAccess === "blocked" && (
            <p id="diagnosis-note-access" className="text-sm text-slate-700">
              {noteCopy.premiumOnly}.{" "}
              <Link href="/planes" className="font-semibold text-coffee-800 underline">{noteCopy.seePlans}</Link>
            </p>
          )}
          {notesAccess === "unknown" && (
            <p id="diagnosis-note-access" className="text-sm text-slate-700">{noteCopy.offline}.</p>
          )}
          <p role="status" aria-live="polite" className="min-h-5 text-sm font-semibold text-coffee-800">
            {noteStatus === "saved" ? noteCopy.saved : ""}
          </p>
          {noteStatus === "error" && <p role="alert" className="text-sm text-coffee-800">{noteCopy.error}</p>}
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-coffee-800 px-4 font-bold text-white hover:bg-coffee-900"
            onClick={() => void shareDiagnosis(entry, imageUrl).then((result) => setShareMessage(result === "fallback" ? "Imagen descargada y resumen copiado." : "Listo para compartir."))}
          >
            <Share2 aria-hidden="true" />
            Compartir con mi técnico
          </button>
          <button
            type="button"
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-coffee-700 px-4 font-bold text-coffee-800 hover:bg-coffee-50"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 aria-hidden="true" />
            Eliminar registro
          </button>
        </div>
        {shareMessage && <p role="status" className="text-sm text-coffee-800">{shareMessage}</p>}
        {confirmDelete && (
          <div role="dialog" aria-modal="true" className="rounded-xl border border-coffee-200 bg-coffee-50 p-4">
            <p className="font-semibold">¿Eliminar este registro?</p>
            <p className="mt-1 text-sm">
              Se borrará{entry.remoteId ? " de la nube (R2) y" : ""} de este dispositivo.
            </p>
            {deleteError && <p role="alert" className="mt-2 text-sm text-coffee-800">{deleteError}</p>}
            <div className="mt-3 flex flex-wrap gap-3">
              <button
                type="button"
                disabled={deleting}
                className="min-h-12 rounded-xl bg-coffee-800 px-4 font-semibold text-white hover:bg-coffee-900 disabled:opacity-60"
                onClick={() => void removeEntry()}
              >
                {deleting ? "Eliminando…" : "Sí, eliminar"}
              </button>
              <button
                type="button"
                disabled={deleting}
                className="min-h-12 rounded-xl border border-coffee-300 px-4 hover:bg-white"
                onClick={() => setConfirmDelete(false)}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
        <nav aria-label="Navegar entre diagnósticos" className="flex justify-between gap-3 border-t border-coffee-100 pt-4">
          {previous ? (
            <Link className="inline-flex min-h-12 items-center gap-2 text-coffee-800 underline" href={`/historial/${previous.id}`}>
              <ArrowLeft aria-hidden="true" />
              Anterior
            </Link>
          ) : (
            <span aria-disabled="true" className="inline-flex min-h-12 items-center gap-2 text-slate-400">
              <ArrowLeft aria-hidden="true" />
              Anterior
            </span>
          )}
          {next ? (
            <Link className="inline-flex min-h-12 items-center gap-2 text-coffee-800 underline" href={`/historial/${next.id}`}>
              Siguiente
              <ArrowRight aria-hidden="true" />
            </Link>
          ) : (
            <span aria-disabled="true" className="inline-flex min-h-12 items-center gap-2 text-slate-400">
              Siguiente
              <ArrowRight aria-hidden="true" />
            </span>
          )}
        </nav>
      </article>
    </main>
  )
}
