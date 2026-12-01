import { openDB, type DBSchema } from "idb"
import type { DiagnosisKey } from "@/content/diagnosis"

export type PhotoStatus = "pending-analysis"
export type StoredPhoto = {
  id: string
  blob: Blob
  lote: string
  status: PhotoStatus
  createdAt: string
  /** Dueño del registro. Los registros anteriores a v4 no lo tienen y se ignoran. */
  userId?: string
}

export type DiagnosisStatus = "offline" | "synced"
export type StoredDiagnosis = {
  id: string
  photoId: string
  blob: Blob
  label: DiagnosisKey
  confidence: number
  isDemo?: boolean
  status: DiagnosisStatus
  createdAt: string
  lote: string
  note?: string
  consentimientoAnonimo?: boolean
  /** Dueño del registro. Los registros anteriores a v4 no lo tienen y se ignoran. */
  userId?: string
}

interface CafeGuardianDB extends DBSchema {
  photos: { key: string; value: StoredPhoto; indexes: { "by-created-at": string; "by-user": string } }
  diagnoses: {
    key: string
    value: StoredDiagnosis
    indexes: { "by-created-at": string; "by-status": string; "by-user": string }
  }
}

export const CAFE_GUARDIAN_DB_VERSION = 4

export function openCafeGuardianDB() {
  return openDB<CafeGuardianDB>("cafe-guardian", CAFE_GUARDIAN_DB_VERSION, {
    // v4 solo agrega índices: no borra stores ni registros existentes.
    upgrade(db, _oldVersion, _newVersion, transaction) {
      if (!db.objectStoreNames.contains("photos")) {
        db.createObjectStore("photos", { keyPath: "id" })
      }
      const photos = transaction.objectStore("photos")
      if (!photos.indexNames.contains("by-created-at")) {
        photos.createIndex("by-created-at", "createdAt")
      }
      if (!photos.indexNames.contains("by-user")) {
        photos.createIndex("by-user", "userId")
      }

      if (!db.objectStoreNames.contains("diagnoses")) {
        db.createObjectStore("diagnoses", { keyPath: "id" })
      }
      const diagnoses = transaction.objectStore("diagnoses")
      if (!diagnoses.indexNames.contains("by-created-at")) {
        diagnoses.createIndex("by-created-at", "createdAt")
      }
      if (!diagnoses.indexNames.contains("by-status")) {
        diagnoses.createIndex("by-status", "status")
      }
      if (!diagnoses.indexNames.contains("by-user")) {
        diagnoses.createIndex("by-user", "userId")
      }
    },
    // Si otra pestaña necesita actualizar la versión, se cierra esta conexión.
    blocking(_currentVersion, _blockedVersion, event) {
      ;(event.target as IDBDatabase | null)?.close()
    },
  })
}
