import { beforeEach, describe, expect, it, vi } from "vitest"
import { openCafeGuardianDB, type StoredDiagnosis } from "./database"
import {
  deleteSyncedForUser,
  getDiagnosis,
  listDiagnoses,
  listOfflineDiagnoses,
  saveDiagnosis,
} from "./diagnosesRepo"

vi.mock("./database", () => ({ openCafeGuardianDB: vi.fn() }))

// Base falsa en memoria. getAllFromIndex devuelve TODO a propósito: así la prueba
// comprueba que el repositorio filtra por userId aunque el índice no lo hiciera.
let rows: Map<string, StoredDiagnosis>
const fakeDb = {
  put: vi.fn(async (_store: string, value: StoredDiagnosis) => { rows.set(value.id, value) }),
  get: vi.fn(async (_store: string, id: string) => rows.get(id)),
  delete: vi.fn(async (_store: string, id: string) => { rows.delete(id) }),
  getAll: vi.fn(async () => [...rows.values()]),
  getAllFromIndex: vi.fn(async () => [...rows.values()]),
}

const diagnosis = (id: string, userId: string | undefined, status: StoredDiagnosis["status"], createdAt: string): StoredDiagnosis => ({
  id,
  photoId: `foto-${id}`,
  blob: new Blob(["leaf"]),
  label: "rust",
  confidence: 90,
  isDemo: false,
  status,
  createdAt,
  lote: "",
  ...(userId ? { userId } : {}),
})

beforeEach(() => {
  vi.clearAllMocks()
  rows = new Map()
  vi.mocked(openCafeGuardianDB).mockResolvedValue(fakeDb as unknown as Awaited<ReturnType<typeof openCafeGuardianDB>>)
})

describe("diagnosis provenance", () => {
  it.each([true, false])("persists isDemo=%s independently of sync status", async (isDemo) => {
    const saved = await saveDiagnosis({ photoId: "photo-1", blob: new Blob(["leaf"]), label: "healthy", confidence: 88, lote: "", isDemo, userId: "u1" })
    expect(saved).toMatchObject({ isDemo, status: "offline", userId: "u1" })
    expect(fakeDb.put).toHaveBeenCalledWith("diagnoses", saved)
  })

  it("does not infer a real origin for legacy records", async () => {
    rows.set("old", { id: "old", label: "healthy", confidence: 60, userId: "u1" } as StoredDiagnosis)
    expect((await getDiagnosis("old", "u1"))?.isDemo).toBeUndefined()
  })
})

describe("historial local por usuario", () => {
  beforeEach(() => {
    for (const row of [
      diagnosis("a1", "u1", "synced", "2026-11-20T10:00:00Z"),
      diagnosis("a2", "u1", "offline", "2026-11-21T10:00:00Z"),
      diagnosis("b1", "u2", "offline", "2026-11-22T10:00:00Z"),
      diagnosis("legacy", undefined, "offline", "2026-11-23T10:00:00Z"),
    ]) rows.set(row.id, row)
  })

  it("dos usuarios del mismo navegador no ven los registros del otro", async () => {
    expect((await listDiagnoses("u1")).map((d) => d.id)).toEqual(["a2", "a1"])
    expect((await listDiagnoses("u2")).map((d) => d.id)).toEqual(["b1"])
    expect(await getDiagnosis("b1", "u1")).toBeUndefined()
  })

  it("solo sincroniza los pendientes del usuario actual", async () => {
    expect((await listOfflineDiagnoses("u1")).map((d) => d.id)).toEqual(["a2"])
    expect((await listOfflineDiagnoses("u2")).map((d) => d.id)).toEqual(["b1"])
  })

  it("ignora los registros sin userId (anteriores a v4)", async () => {
    const all = [...(await listDiagnoses("u1")), ...(await listDiagnoses("u2")), ...(await listOfflineDiagnoses("u1"))]
    expect(all.map((d) => d.id)).not.toContain("legacy")
    expect(await getDiagnosis("legacy", "u1")).toBeUndefined()
  })

  it("al cerrar sesión borra solo lo sincronizado del usuario saliente", async () => {
    await expect(deleteSyncedForUser("u1")).resolves.toBe(1)
    expect([...rows.keys()].sort()).toEqual(["a2", "b1", "legacy"])
  })
})
