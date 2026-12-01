import { getCurrentUserId } from "@/lib/auth/current-user-client"
import { classifyLeaf } from "@/lib/diagnosis/classifyLeaf"
import { fetchSemaforoSnapshot } from "@/lib/fotos/semaforo-snapshot"
import { uploadFotoRegistro } from "@/lib/fotos/upload-client"
import { httpStatusOf } from "@/lib/http/status-error"
import { listOfflineDiagnoses, markDiagnosisSynced } from "@/lib/storage/diagnosesRepo"
import { completePendingPhoto, listPhotos } from "@/lib/storage/photosRepo"

/** Tras un 403 (cuota agotada) no se reintenta durante este tiempo. */
export const QUOTA_PAUSE_MS = 30 * 60 * 1000

// Estado en memoria (por pestaña): evita ejecuciones simultáneas y reintentos inmediatos.
let running = false
let pausedUntil = 0

type Outcome = "continue" | "stop"

/** 401 y 403 cortan la ejecución; 403 además pausa. Otros errores dejan el registro pendiente y siguen. */
function handleFailure(error: unknown): Outcome {
  const status = httpStatusOf(error)
  if (status === 403) {
    pausedUntil = Date.now() + QUOTA_PAUSE_MS
    return "stop"
  }
  if (status === 401) return "stop"
  return "continue"
}

/** Sube diagnósticos guardados offline y analiza fotos pendientes del usuario actual. */
export async function syncOfflineDiagnoses(): Promise<number> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return 0
  if (running || Date.now() < pausedUntil) return 0

  running = true
  try {
    const userId = await getCurrentUserId()
    if (!userId) return 0
    return await syncForUser(userId)
  } finally {
    running = false
  }
}

async function syncForUser(userId: string): Promise<number> {
  let synced = 0
  const semaforo = await fetchSemaforoSnapshot()

  // Fotos capturadas offline sin análisis aún.
  let photos: Awaited<ReturnType<typeof listPhotos>> = []
  try {
    photos = (await listPhotos(userId)).filter((photo) => photo.status === "pending-analysis")
  } catch {
    // IndexedDB puede no estar listo.
  }
  for (const photo of photos) {
    try {
      const result = await classifyLeaf(photo.blob)
      const remote = await uploadFotoRegistro({
        blob: photo.blob,
        lote: photo.lote,
        resultadoEtiqueta: result.label,
        confianza: result.confidence,
        semaforoDia: semaforo.semaforoDia,
        semaforoFecha: semaforo.semaforoFecha,
      })
      // Solo después de que el servidor confirma, la foto deja de estar pendiente.
      await completePendingPhoto(photo.id, {
        photoId: remote.id,
        blob: photo.blob,
        label: result.label,
        confidence: result.confidence,
        isDemo: result.isDemo,
        lote: photo.lote,
        userId,
      })
      synced += 1
    } catch (error) {
      // Se conserva la foto pendiente.
      if (handleFailure(error) === "stop") return synced
    }
  }

  let pending: Awaited<ReturnType<typeof listOfflineDiagnoses>> = []
  try {
    pending = await listOfflineDiagnoses(userId)
  } catch {
    return synced
  }
  for (const item of pending) {
    try {
      const remote = await uploadFotoRegistro({
        blob: item.blob,
        lote: item.lote,
        resultadoEtiqueta: item.label,
        confianza: item.confidence,
        consentimientoAnonimo: item.consentimientoAnonimo,
        semaforoDia: semaforo.semaforoDia,
        semaforoFecha: semaforo.semaforoFecha,
      })
      await markDiagnosisSynced(item.id, remote.id)
      synced += 1
    } catch (error) {
      // Se conserva para el próximo intento.
      if (handleFailure(error) === "stop") return synced
    }
  }

  return synced
}
