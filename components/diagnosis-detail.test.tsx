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

describe("DiagnosisDetail: vista del caficultor sin cambios", () => {
  it("sigue mostrando Compartir, Eliminar y la nota personal, sin datos del dueño", async () => {
    planResponse("premium")
    render(<DiagnosisDetail id="f2" />)
    await screen.findByRole("heading", { name: "Detalle del diagnóstico" })

    expect(screen.getByRole("button", { name: /Compartir con mi técnico/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Eliminar registro/ })).toBeInTheDocument()
    expect(notaCampo()).toBeInTheDocument()
    expect(screen.queryByText("Dueño")).not.toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining("/api/panel/"), expect.anything())
  })
})

describe("DiagnosisDetail: vista del superadministrador", () => {
  const diagnostico = (id: string, nota: string | null = "Hojas con polvo naranja") => ({
    id,
    createdAt: "2026-11-30T14:00:00.000Z",
    resultado: "rust",
    confianza: 90,
    lote: "Lote 3",
    nota,
    semaforoDia: "muy_favorable",
    semaforoFecha: "2026-11-30",
    imageUrl: `/api/fotos/${id}/archivo`,
    dueno: { id: "u9", nombre: "Ana Quispe", email: "ana@ejemplo.pe", plan: "premium", planEtiqueta: "Premium", zonaId: "z1", zona: "Saposoa" },
  })

  function apiPanel(nota: string | null = "Hojas con polvo naranja") {
    const lista = [diagnostico("a3"), diagnostico("a2", nota), diagnostico("a1")]
    const fetchFalso = vi.fn(async (url: string) => {
      if (url === "/api/panel/diagnosticos") return Response.json({ items: lista, limit: 100, truncated: false })
      const id = url.split("/").pop()
      const item = lista.find((d) => d.id === id)
      return item ? Response.json({ item }) : Response.json({ error: "Registro no encontrado." }, { status: 404 })
    })
    vi.stubGlobal("fetch", fetchFalso)
    return fetchFalso
  }

  it("muestra dueño, plan, zona, semáforo del día y la nota de solo lectura", async () => {
    apiPanel()
    render(<DiagnosisDetail id="a2" isAdmin />)

    expect(await screen.findByText("Ana Quispe")).toBeInTheDocument()
    expect(screen.getByText("ana@ejemplo.pe")).toBeInTheDocument()
    expect(screen.getByText("Premium")).toBeInTheDocument()
    expect(screen.getByText("Saposoa")).toBeInTheDocument()
    expect(screen.getByText("Muy favorable")).toBeInTheDocument()
    expect(screen.getByText("del 30 de noviembre")).toBeInTheDocument()
    expect(screen.getByText("Hojas con polvo naranja")).toBeInTheDocument()
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Ver usuario en el panel" })).toHaveAttribute("href", "/panel/equipo")
  })

  it("no ofrece compartir, eliminar ni el aviso de Premium, y no consulta el plan propio", async () => {
    const fetchFalso = apiPanel()
    render(<DiagnosisDetail id="a2" isAdmin />)
    await screen.findByText("Ana Quispe")

    expect(screen.queryByRole("button", { name: /Compartir con mi técnico/ })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Eliminar registro/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/Las notas están disponibles en Premium/)).not.toBeInTheDocument()
    expect(fetchFalso).not.toHaveBeenCalledWith("/api/planes/estado", expect.anything())
    expect(mocks.fetchFotosHistorial).not.toHaveBeenCalled()
  })

  it("sin nota muestra «Sin nota»; Anterior y Siguiente siguen la lista de todos", async () => {
    apiPanel(null)
    render(<DiagnosisDetail id="a2" isAdmin />)
    await screen.findByText("Ana Quispe")

    expect(screen.getByText("Sin nota")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Anterior" })).toHaveAttribute("href", "/historial/a3")
    expect(screen.getByRole("link", { name: "Siguiente" })).toHaveAttribute("href", "/historial/a1")
  })

  it("si el registro no existe lo dice", async () => {
    apiPanel()
    render(<DiagnosisDetail id="nada" isAdmin />)
    expect(await screen.findByRole("heading", { name: "Registro no encontrado" })).toBeInTheDocument()
  })
})
