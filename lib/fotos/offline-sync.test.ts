import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  listOfflineDiagnoses: vi.fn(),
  markDiagnosisSynced: vi.fn(),
  uploadFotoRegistro: vi.fn(),
  listPhotos: vi.fn(),
  completePendingPhoto: vi.fn(),
  fetchSemaforoSnapshot: vi.fn(),
  classifyLeaf: vi.fn(),
  getCurrentUserId: vi.fn(),
}))

vi.mock("@/lib/storage/diagnosesRepo", () => ({
  listOfflineDiagnoses: mocks.listOfflineDiagnoses,
  markDiagnosisSynced: mocks.markDiagnosisSynced,
}))
vi.mock("@/lib/storage/photosRepo", () => ({
  listPhotos: mocks.listPhotos,
  completePendingPhoto: mocks.completePendingPhoto,
}))
vi.mock("@/lib/fotos/upload-client", () => ({
  uploadFotoRegistro: mocks.uploadFotoRegistro,
}))
vi.mock("@/lib/fotos/semaforo-snapshot", () => ({
  fetchSemaforoSnapshot: mocks.fetchSemaforoSnapshot,
}))
vi.mock("@/lib/diagnosis/classifyLeaf", () => ({
  classifyLeaf: mocks.classifyLeaf,
}))
vi.mock("@/lib/auth/current-user-client", () => ({
  getCurrentUserId: mocks.getCurrentUserId,
}))

type SyncModule = typeof import("./offline-sync")
type StatusModule = typeof import("@/lib/http/status-error")

// Módulo nuevo en cada prueba: el candado y la pausa viven en memoria del módulo.
let sync: SyncModule["syncOfflineDiagnoses"]
let QUOTA_PAUSE_MS: number
let HttpStatusError: StatusModule["HttpStatusError"]

const blob = () => new Blob(["x"], { type: "image/jpeg" })
const foto = (id: string) => ({
  id,
  blob: blob(),
  lote: "Lote 1",
  status: "pending-analysis",
  createdAt: "2026-11-24T00:00:00.000Z",
  userId: "u1",
})

beforeEach(async () => {
  vi.clearAllMocks()
  vi.resetModules()
  ;({ syncOfflineDiagnoses: sync, QUOTA_PAUSE_MS } = await import("./offline-sync"))
  ;({ HttpStatusError } = await import("@/lib/http/status-error"))
  Object.defineProperty(globalThis.navigator, "onLine", { value: true, configurable: true })
  mocks.getCurrentUserId.mockResolvedValue("u1")
  mocks.listPhotos.mockResolvedValue([])
  mocks.fetchSemaforoSnapshot.mockResolvedValue({ semaforoDia: "amarillo", semaforoFecha: "2026-11-25" })
  mocks.listOfflineDiagnoses.mockResolvedValue([])
  mocks.classifyLeaf.mockResolvedValue({ label: "rust", confidence: 91, isDemo: false })
  mocks.uploadFotoRegistro.mockResolvedValue({ id: "remote-1" })
  mocks.completePendingPhoto.mockResolvedValue({})
})

afterEach(() => vi.restoreAllMocks())

describe("syncOfflineDiagnoses", () => {
  it("sube diagnósticos pendientes del usuario y los marca synced", async () => {
    mocks.listOfflineDiagnoses.mockResolvedValue([
      {
        id: "d1",
        photoId: "local-1",
        blob: blob(),
        label: "rust",
        confidence: 80,
        status: "offline",
        createdAt: "2026-11-24T00:00:00.000Z",
        lote: "Lote 1",
        consentimientoAnonimo: true,
        userId: "u1",
      },
    ])
    mocks.markDiagnosisSynced.mockResolvedValue({})

    await expect(sync()).resolves.toBe(1)
    expect(mocks.listOfflineDiagnoses).toHaveBeenCalledWith("u1")
    expect(mocks.uploadFotoRegistro).toHaveBeenCalledWith(
      expect.objectContaining({ consentimientoAnonimo: true, lote: "Lote 1", semaforoDia: "amarillo" }),
    )
    expect(mocks.markDiagnosisSynced).toHaveBeenCalledWith("d1", "remote-1")
  })

  it("no intenta sync sin conexión", async () => {
    Object.defineProperty(globalThis.navigator, "onLine", { value: false, configurable: true })
    await expect(sync()).resolves.toBe(0)
    expect(mocks.listOfflineDiagnoses).not.toHaveBeenCalled()
  })

  it("sin usuario con sesión no lee ni sube nada", async () => {
    mocks.getCurrentUserId.mockResolvedValue(null)
    await expect(sync()).resolves.toBe(0)
    expect(mocks.listPhotos).not.toHaveBeenCalled()
    expect(mocks.listOfflineDiagnoses).not.toHaveBeenCalled()
    expect(mocks.uploadFotoRegistro).not.toHaveBeenCalled()
  })

  it("borra la foto pendiente solo cuando el servidor confirma la subida", async () => {
    mocks.listPhotos.mockResolvedValue([foto("p1")])

    await expect(sync()).resolves.toBe(1)
    expect(mocks.listPhotos).toHaveBeenCalledWith("u1")
    expect(mocks.completePendingPhoto).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ photoId: "remote-1", label: "rust", confidence: 91, userId: "u1" }),
    )
  })

  it("si la subida falla conserva la foto y sigue con la siguiente", async () => {
    mocks.listPhotos.mockResolvedValue([foto("p1"), foto("p2")])
    mocks.uploadFotoRegistro
      .mockRejectedValueOnce(new Error("No se pudo conectar para guardar la foto."))
      .mockResolvedValueOnce({ id: "remote-2" })

    await expect(sync()).resolves.toBe(1)
    expect(mocks.completePendingPhoto).toHaveBeenCalledTimes(1)
    expect(mocks.completePendingPhoto).toHaveBeenCalledWith("p2", expect.objectContaining({ photoId: "remote-2" }))
  })

  it("dos llamadas simultáneas no suben la misma foto dos veces", async () => {
    mocks.listPhotos.mockResolvedValue([foto("p1")])
    let release!: (value: { id: string }) => void
    mocks.uploadFotoRegistro.mockReturnValueOnce(new Promise((resolve) => { release = resolve }))

    const first = sync()
    const second = sync()
    await expect(second).resolves.toBe(0)
    await vi.waitFor(() => expect(mocks.uploadFotoRegistro).toHaveBeenCalledTimes(1))
    release({ id: "remote-1" })

    await expect(first).resolves.toBe(1)
    expect(mocks.uploadFotoRegistro).toHaveBeenCalledTimes(1)
    expect(mocks.completePendingPhoto).toHaveBeenCalledTimes(1)
  })

  it("un 403 de cuota no borra la foto, corta la ejecución y pausa los reintentos", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000)
    mocks.listPhotos.mockResolvedValue([foto("p1"), foto("p2")])
    mocks.uploadFotoRegistro.mockRejectedValue(new HttpStatusError("Has usado todas tus fotos gratuitas este mes.", 403))

    await expect(sync()).resolves.toBe(0)
    expect(mocks.uploadFotoRegistro).toHaveBeenCalledTimes(1)
    expect(mocks.completePendingPhoto).not.toHaveBeenCalled()
    expect(mocks.listOfflineDiagnoses).not.toHaveBeenCalled()

    // Reintento inmediato (p. ej. evento "online"): no hace nada.
    await expect(sync()).resolves.toBe(0)
    expect(mocks.uploadFotoRegistro).toHaveBeenCalledTimes(1)

    // Pasada la pausa, vuelve a intentar.
    now.mockReturnValue(1_000_000 + QUOTA_PAUSE_MS + 1)
    await sync()
    expect(mocks.uploadFotoRegistro).toHaveBeenCalledTimes(2)
  })

  it("un 403 al analizar la foto también corta la ejecución sin borrarla", async () => {
    mocks.listPhotos.mockResolvedValue([foto("p1"), foto("p2")])
    mocks.classifyLeaf.mockRejectedValue(new HttpStatusError("Has usado todas tus fotos gratuitas este mes.", 403))

    await expect(sync()).resolves.toBe(0)
    expect(mocks.classifyLeaf).toHaveBeenCalledTimes(1)
    expect(mocks.uploadFotoRegistro).not.toHaveBeenCalled()
    expect(mocks.completePendingPhoto).not.toHaveBeenCalled()
  })

  it("un 401 corta la ejecución pero no pausa", async () => {
    mocks.listPhotos.mockResolvedValue([foto("p1"), foto("p2")])
    mocks.uploadFotoRegistro.mockRejectedValueOnce(new HttpStatusError("Inicia sesión para guardar el registro de la foto.", 401))

    await expect(sync()).resolves.toBe(0)
    expect(mocks.uploadFotoRegistro).toHaveBeenCalledTimes(1)
    expect(mocks.listOfflineDiagnoses).not.toHaveBeenCalled()

    await expect(sync()).resolves.toBe(2)
  })

  it.each([400, 413, 422])("un %s deja esa foto pendiente y sigue con la siguiente, sin pausa", async (status) => {
    mocks.listPhotos.mockResolvedValue([foto("p1"), foto("p2")])
    mocks.uploadFotoRegistro
      .mockRejectedValueOnce(new HttpStatusError("Error", status))
      .mockResolvedValueOnce({ id: "remote-2" })

    await expect(sync()).resolves.toBe(1)
    expect(mocks.completePendingPhoto).toHaveBeenCalledTimes(1)
    expect(mocks.completePendingPhoto).toHaveBeenCalledWith("p2", expect.anything())
    expect(mocks.listOfflineDiagnoses).toHaveBeenCalledWith("u1")

    mocks.listPhotos.mockResolvedValue([foto("p1")])
    await expect(sync()).resolves.toBe(1)
  })
})
