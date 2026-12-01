// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { FotoHistoryRecord } from "@/lib/fotos/history"
import { DiagnosisDetail } from "./diagnosis-detail"

const mocks = vi.hoisted(() => ({
  fetchFotosHistorial: vi.fn(),
  fetchFotoHistorial: vi.fn(),
  updateFotoNota: vi.fn(),
  getDiagnosis: vi.fn(),
  updateDiagnosisNote: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock("@/lib/auth/current-user-client", () => ({ getCurrentUserId: async () => "u1" }))
vi.mock("@/lib/fotos/history-client", () => ({
  fetchFotosHistorial: mocks.fetchFotosHistorial,
  fetchFotoHistorial: mocks.fetchFotoHistorial,
  updateFotoNota: mocks.updateFotoNota,
  deleteFotoHistorial: vi.fn(),
}))
vi.mock("@/lib/storage/diagnosesRepo", () => ({
  listDiagnoses: async () => [],
  getDiagnosis: mocks.getDiagnosis,
  updateDiagnosisNote: mocks.updateDiagnosisNote,
  deleteDiagnosis: vi.fn(),
  deleteDiagnosesByPhotoId: vi.fn(),
}))

function foto(id: string, day: string, nota: string | null = null): FotoHistoryRecord {
  return {
    id,
    profile_id: "u1",
    zona_id: "z1",
    storage_path: `fotos/${id}.jpg`,
    content_type: "image/jpeg",
    byte_size: 10,
    created_at: `2026-11-${day}T12:00:00.000Z`,
    resultado_etiqueta: "rust",
    confianza: 0.9,
    semaforo_dia: null,
    semaforo_fecha: null,
    zona_etiqueta: "Lote A",
    nota,
  }
}

// El historial se ordena del más nuevo al más antiguo: f3, f2, f1.
const fotos = [foto("f1", "01"), foto("f2", "02", "Revisar el lote A"), foto("f3", "03")]

type Plan = "free" | "premium" | "error"
function planResponse(plan: Plan, isTrial = false) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      plan === "error"
        ? new Response("{}", { status: 500 })
        : Response.json({ status: { plan, isTrial, trialDaysRemaining: isTrial ? 20 : 0, premiumActive: plan === "premium" } }),
    ),
  )
}

const notaCampo = () => screen.getByRole("textbox", { name: "Nota personal" })

beforeEach(() => {
  mocks.fetchFotosHistorial.mockReset().mockResolvedValue(fotos)
  mocks.fetchFotoHistorial.mockReset()
  mocks.updateFotoNota.mockReset().mockResolvedValue(fotos[1])
  mocks.getDiagnosis.mockReset().mockResolvedValue(undefined)
  mocks.updateDiagnosisNote.mockReset()
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe("DiagnosisDetail: notas según el plan", () => {
  it("con plan Gratis el campo es de solo lectura, muestra la nota y el aviso con enlace a /planes", async () => {
    planResponse("free")
    render(<DiagnosisDetail id="f2" />)

    expect(await screen.findByText(/Las notas están disponibles en Premium/)).toBeInTheDocument()
    expect(notaCampo()).toHaveAttribute("readonly")
    expect(notaCampo()).toHaveValue("Revisar el lote A")
    expect(screen.getByRole("link", { name: "Ver planes" })).toHaveAttribute("href", "/planes")

    fireEvent.change(notaCampo(), { target: { value: "otra" } })
    fireEvent.blur(notaCampo())
    expect(mocks.updateFotoNota).not.toHaveBeenCalled()
  })

  it.each([
    ["prueba de 30 días", true],
    ["Premium", false],
  ])("con %s se puede escribir y aparece «Guardado», que luego desaparece", async (_nombre, isTrial) => {
    planResponse("premium", isTrial)
    render(<DiagnosisDetail id="f2" />)
    await waitFor(() => expect(notaCampo()).not.toHaveAttribute("readonly"))
    expect(screen.queryByText(/Las notas están disponibles en Premium/)).not.toBeInTheDocument()

    vi.useFakeTimers({ shouldAdvanceTime: true })
    fireEvent.change(notaCampo(), { target: { value: "Hojas bajas con manchas" } })
    fireEvent.blur(notaCampo())

    expect(await screen.findByText("Guardado")).toBeInTheDocument()
    expect(mocks.updateFotoNota).toHaveBeenCalledWith("f2", "Hojas bajas con manchas")
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3500)
    })
    expect(screen.queryByText("Guardado")).not.toBeInTheDocument()
  })

  it("si falla el guardado muestra un error claro y no «Guardado»", async () => {
    planResponse("premium")
    mocks.updateFotoNota.mockRejectedValue(new Error("500"))
    render(<DiagnosisDetail id="f2" />)
    await waitFor(() => expect(notaCampo()).not.toHaveAttribute("readonly"))

    fireEvent.change(notaCampo(), { target: { value: "nota nueva" } })
    fireEvent.blur(notaCampo())

    expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos guardar la nota. Intenta de nuevo.")
    expect(screen.queryByText("Guardado")).not.toBeInTheDocument()
  })

  it("si no se puede saber el plan, la nota queda de solo lectura", async () => {
    planResponse("error")
    render(<DiagnosisDetail id="f2" />)

    expect(await screen.findByText(/Conéctate para editar la nota/)).toBeInTheDocument()
    expect(notaCampo()).toHaveAttribute("readonly")
  })
})

describe("DiagnosisDetail: Anterior y Siguiente", () => {
  beforeEach(() => planResponse("free"))

  it("en el más reciente, «Anterior» no es enlace y «Siguiente» apunta al registro real", async () => {
    render(<DiagnosisDetail id="f3" />)
    await screen.findByRole("heading", { name: "Detalle del diagnóstico" })

    expect(screen.queryByRole("link", { name: "Anterior" })).not.toBeInTheDocument()
    expect(screen.getByText("Anterior").closest("[aria-disabled='true']")).not.toBeNull()
    expect(screen.getByRole("link", { name: "Siguiente" })).toHaveAttribute("href", "/historial/f2")
  })

  it("en uno intermedio ambos apuntan a la URL correcta", async () => {
    render(<DiagnosisDetail id="f2" />)
    await screen.findByRole("heading", { name: "Detalle del diagnóstico" })

    expect(screen.getByRole("link", { name: "Anterior" })).toHaveAttribute("href", "/historial/f3")
    expect(screen.getByRole("link", { name: "Siguiente" })).toHaveAttribute("href", "/historial/f1")
  })

  it("en el más antiguo, «Siguiente» no es enlace", async () => {
    render(<DiagnosisDetail id="f1" />)
    await screen.findByRole("heading", { name: "Detalle del diagnóstico" })

    expect(screen.queryByRole("link", { name: "Siguiente" })).not.toBeInTheDocument()
    expect(screen.queryAllByRole("link").every((link) => link.getAttribute("href") !== "#")).toBe(true)
  })
})

describe("DiagnosisDetail: imagen rota", () => {
  it("si la imagen no carga muestra el reemplazo con texto", async () => {
    planResponse("free")
    render(<DiagnosisDetail id="f2" />)
    const imagen = await screen.findByRole("img", { name: "Hoja con resultado Roya" })

    fireEvent.error(imagen)

    expect(screen.queryByRole("img", { name: "Hoja con resultado Roya" })).not.toBeInTheDocument()
    expect(screen.getByText("Imagen no disponible")).toBeInTheDocument()
  })
})
