import { openCafeGuardianDB, type StoredDiagnosis, type StoredPhoto } from "./database"

export type { PhotoStatus, StoredPhoto } from "./database"

export async function savePhoto(input: { blob: Blob; lote?: string; userId: string }): Promise<StoredPhoto> {
  const photo: StoredPhoto = {
    id: crypto.randomUUID(),
    blob: input.blob,
    lote: input.lote?.trim() ?? "",
    status: "pending-analysis",
    createdAt: new Date().toISOString(),
    userId: input.userId,
  }
  const db = await openCafeGuardianDB()
  await db.put("photos", photo)
  return photo
}

/** Fotos pendientes del usuario, de la más antigua a la más reciente. Ignora registros sin userId. */
export async function listPhotos(userId: string): Promise<StoredPhoto[]> {
  const db = await openCafeGuardianDB()
  const rows = await db.getAllFromIndex("photos", "by-user", userId)
  return rows
    .filter((photo) => photo.userId === userId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/**
 * Tras confirmar el servidor: guarda el diagnóstico ya sincronizado y borra la foto
 * pendiente en una sola transacción, para que no se vuelva a subir.
 */
export async function completePendingPhoto(
  photoId: string,
  input: Omit<StoredDiagnosis, "id" | "createdAt" | "status"> & { isDemo: boolean },
): Promise<StoredDiagnosis> {
  const diagnosis: StoredDiagnosis = {
    ...input,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    status: "synced",
  }
  const db = await openCafeGuardianDB()
  const tx = db.transaction(["photos", "diagnoses"], "readwrite")
  await Promise.all([tx.objectStore("diagnoses").put(diagnosis), tx.objectStore("photos").delete(photoId), tx.done])
  return diagnosis
}
