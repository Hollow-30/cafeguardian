import { openCafeGuardianDB, type StoredDiagnosis } from "./database"

export type { DiagnosisStatus, StoredDiagnosis } from "./database"

export async function saveDiagnosis(input: Omit<StoredDiagnosis, "id" | "createdAt" | "status" | "userId"> & { isDemo: boolean; userId: string; status?: StoredDiagnosis["status"] }): Promise<StoredDiagnosis> {
  const diagnosis: StoredDiagnosis = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString(), status: input.status ?? "offline" }
  const db = await openCafeGuardianDB()
  await db.put("diagnoses", diagnosis)
  return diagnosis
}

/** Solo los registros del usuario (los anteriores a v4, sin userId, se ignoran). */
async function listForUser(userId: string): Promise<StoredDiagnosis[]> {
  const db = await openCafeGuardianDB()
  const rows = await db.getAllFromIndex("diagnoses", "by-user", userId)
  return rows.filter((item) => item.userId === userId)
}

/** Diagnósticos del usuario, del más reciente al más antiguo. */
export async function listDiagnoses(userId: string): Promise<StoredDiagnosis[]> {
  return (await listForUser(userId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** Diagnósticos del usuario pendientes de subir, del más antiguo al más reciente. */
export async function listOfflineDiagnoses(userId: string): Promise<StoredDiagnosis[]> {
  return (await listForUser(userId))
    .filter((item) => item.status === "offline")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function markDiagnosisSynced(id: string, remotePhotoId: string): Promise<StoredDiagnosis | undefined> {
  const db = await openCafeGuardianDB()
  const diagnosis = await db.get("diagnoses", id)
  if (!diagnosis) return undefined
  const updated: StoredDiagnosis = { ...diagnosis, photoId: remotePhotoId, status: "synced" }
  await db.put("diagnoses", updated)
  return updated
}

/** Devuelve el diagnóstico solo si pertenece al usuario. */
export async function getDiagnosis(id: string, userId: string) {
  const db = await openCafeGuardianDB()
  const diagnosis = await db.get("diagnoses", id)
  return diagnosis?.userId === userId ? diagnosis : undefined
}

export async function updateDiagnosisNote(id: string, note: string) {
  const db = await openCafeGuardianDB()
  const diagnosis = await db.get("diagnoses", id)
  if (!diagnosis) return undefined
  const updated = { ...diagnosis, note }
  await db.put("diagnoses", updated)
  return updated
}

export async function deleteDiagnosis(id: string) {
  const db = await openCafeGuardianDB()
  await db.delete("diagnoses", id)
}

/** Borra locales ligados a una foto remota (photoId). */
export async function deleteDiagnosesByPhotoId(photoId: string) {
  const db = await openCafeGuardianDB()
  const all = await db.getAll("diagnoses")
  await Promise.all(
    all.filter((item) => item.photoId === photoId).map((item) => db.delete("diagnoses", item.id)),
  )
}

/**
 * Al cerrar sesión: borra los diagnósticos del usuario que ya están en la nube.
 * Los pendientes se conservan (ocultos para otros usuarios) para subirlos en su próxima sesión.
 */
export async function deleteSyncedForUser(userId: string): Promise<number> {
  const db = await openCafeGuardianDB()
  const synced = (await listForUser(userId)).filter((item) => item.status === "synced")
  await Promise.all(synced.map((item) => db.delete("diagnoses", item.id)))
  return synced.length
}
