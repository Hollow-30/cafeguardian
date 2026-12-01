// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { HistoryEntry } from "@/lib/historial/entries"
import { HistoryCard, HistoryList } from "./history-list"

vi.mock("@/lib/auth/current-user-client", () => ({ getCurrentUserId: async () => "u1" }))
vi.mock("@/lib/storage/diagnosesRepo", () => ({ listDiagnoses: async () => [] }))
const mocks = vi.hoisted(() => ({
  fetchFotosHistorial: vi.fn(async () => []),
  fetchDiagnosticosPanel: vi.fn(async () => ({ items: [], limit: 100, truncated: false })),
}))

vi.mock("@/lib/fotos/history-client", () => ({ fetchFotosHistorial: mocks.fetchFotosHistorial }))
vi.mock("@/lib/panel/diagnosticos-client", () => ({ fetchDiagnosticosPanel: mocks.fetchDiagnosticosPanel }))

afterEach(() => {
  cleanup()
  mocks.fetchFotosHistorial.mockClear()
  mocks.fetchDiagnosticosPanel.mockClear()
})

describe("HistoryList: según el rol", () => {
  it("el superadministrador ve «Diagnósticos de todos» con la lista del panel, no su historial propio", async () => {
    render(<HistoryList isAdmin />)

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Diagnósticos de todos")
    expect(screen.getByText("Todos los diagnósticos guardados en la nube por los caficultores, con su dueño y su zona.")).toBeInTheDocument()
    expect(await screen.findByText("Todavía no hay diagnósticos guardados en la nube.")).toBeInTheDocument()
    expect(mocks.fetchDiagnosticosPanel).toHaveBeenCalled()
    expect(mocks.fetchFotosHistorial).not.toHaveBeenCalled()
  })

  it("el caficultor sigue viendo su título, su texto y su historial", async () => {
    render(<HistoryList />)

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Historial de diagnósticos")
    expect(screen.getByText(/Revisa tus diagnósticos guardados en la nube/)).toBeInTheDocument()
    expect(await screen.findByText("Aún no tienes diagnósticos")).toBeInTheDocument()
    expect(mocks.fetchFotosHistorial).toHaveBeenCalled()
    expect(mocks.fetchDiagnosticosPanel).not.toHaveBeenCalled()
  })
})

describe("HistoryCard: miniatura rota", () => {
  const entry: HistoryEntry = {
    id: "demo-1",
    label: "rust",
    confidence: 90,
    isDemo: false,
    status: "synced",
    createdAt: "2026-11-02T12:00:00.000Z",
    lote: "Lote A",
    imageUrl: "/api/fotos/demo-1/archivo",
    source: "remote",
    remoteId: "demo-1",
  }

  it("si la imagen no carga muestra el ícono de reemplazo con texto alternativo", () => {
    render(<HistoryCard entry={entry} />)
    const miniatura = screen.getByRole("img", { name: "Hoja con resultado Roya" })

    fireEvent.error(miniatura)

    expect(screen.queryByRole("img", { name: "Hoja con resultado Roya" })).not.toBeInTheDocument()
    expect(screen.getByRole("img", { name: "Imagen no disponible" })).toBeInTheDocument()
  })
})
