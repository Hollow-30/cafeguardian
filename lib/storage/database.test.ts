import { beforeEach, describe, expect, it, vi } from "vitest"
import { openDB } from "idb"
import { CAFE_GUARDIAN_DB_VERSION, openCafeGuardianDB } from "./database"

// fake-indexeddb no está instalada: se simula idb y se ejecuta la función de migración
// contra stores falsos que registran lo que se crea o borra.
vi.mock("idb", () => ({ openDB: vi.fn(async () => ({})) }))

type Upgrade = (db: unknown, oldVersion: number, newVersion: number, tx: unknown) => void

function fakeStore(indexes: string[]) {
  const names = new Set(indexes)
  return {
    indexNames: { contains: (name: string) => names.has(name) },
    createIndex: vi.fn((name: string) => { names.add(name) }),
    deleteIndex: vi.fn(),
  }
}

function runUpgrade(stores: Record<string, ReturnType<typeof fakeStore>>, oldVersion: number) {
  const db = {
    objectStoreNames: { contains: (name: string) => name in stores },
    createObjectStore: vi.fn((name: string) => { stores[name] = fakeStore([]); return stores[name] }),
    deleteObjectStore: vi.fn(),
  }
  const tx = { objectStore: (name: string) => stores[name] }
  const { upgrade } = vi.mocked(openDB).mock.calls[0][2] as { upgrade: Upgrade }
  upgrade(db, oldVersion, CAFE_GUARDIAN_DB_VERSION, tx)
  return db
}

describe("migración de IndexedDB a v4", () => {
  beforeEach(async () => {
    vi.mocked(openDB).mockClear()
    await openCafeGuardianDB()
  })

  it("abre cafe-guardian en la versión 4", () => {
    expect(CAFE_GUARDIAN_DB_VERSION).toBe(4)
    expect(openDB).toHaveBeenCalledWith("cafe-guardian", 4, expect.anything())
  })

  it("desde v3 agrega el índice by-user sin borrar stores, registros ni índices", () => {
    const stores = {
      photos: fakeStore(["by-created-at"]),
      diagnoses: fakeStore(["by-created-at", "by-status"]),
    }
    const db = runUpgrade(stores, 3)

    expect(db.createObjectStore).not.toHaveBeenCalled()
    expect(db.deleteObjectStore).not.toHaveBeenCalled()
    expect(stores.photos.createIndex.mock.calls).toEqual([["by-user", "userId"]])
    expect(stores.diagnoses.createIndex.mock.calls).toEqual([["by-user", "userId"]])
    expect(stores.photos.deleteIndex).not.toHaveBeenCalled()
    expect(stores.diagnoses.deleteIndex).not.toHaveBeenCalled()
  })

  it("en una instalación nueva crea los dos stores con todos sus índices", () => {
    const stores: Record<string, ReturnType<typeof fakeStore>> = {}
    runUpgrade(stores, 0)

    expect(Object.keys(stores).sort()).toEqual(["diagnoses", "photos"])
    expect(stores.photos.createIndex.mock.calls.map(([name]) => name)).toEqual(["by-created-at", "by-user"])
    expect(stores.diagnoses.createIndex.mock.calls.map(([name]) => name)).toEqual(["by-created-at", "by-status", "by-user"])
  })
})
