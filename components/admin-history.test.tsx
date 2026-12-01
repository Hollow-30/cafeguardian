// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { DiagnosticoPanel } from "@/lib/panel/diagnosticos"
import { AdminHistory } from "./admin-history"

const mocks = vi.hoisted(() => ({ fetchDiagnosticosPanel: vi.fn() }))
vi.mock("@/lib/panel/diagnosticos-client", () => ({ fetchDiagnosticosPanel: mocks.fetchDiagnosticosPanel }))

const AHORA = new Date("2026-12-01T15:00:00.000Z") // 10:00 en Lima

function diagnostico(id: string, extra: Partial<Omit<DiagnosticoPanel, "dueno">> & { dueno?: Partial<DiagnosticoPanel["dueno"]> } = {}): DiagnosticoPanel {
  const { dueno, ...resto } = extra
  return {
    id,
    createdAt: "2026-12-01T14:00:00.000Z",
    resultado: "healthy",
    confianza: 91,
    lote: "",
    nota: null,
    semaforoDia: null,
    semaforoFecha: null,
    imageUrl: `/api/fotos/${id}/archivo`,
    ...resto,
    dueno: { id: `p-${id}`, nombre: "Sin nombre", email: null, plan: "gratis", planEtiqueta: "Gratis", zonaId: null, zona: null, ...dueno },
  }
}

const LISTA = [
  diagnostico("d1", {
    resultado: "rust",
    lote: "Lote 3",
    dueno: { nombre: "Ana Quispe", email: "ana@ejemplo.pe", plan: "premium", planEtiqueta: "Premium", zonaId: "z1", zona: "Saposoa" },
  }),
  diagnostico("d2", {
    createdAt: "2026-11-27T14:00:00.000Z",
    dueno: { nombre: "José Ríos", email: "jose@ejemplo.pe", plan: "prueba", planEtiqueta: "Prueba 30 días", zonaId: "z2", zona: "Alto Saposoa" },
  }),
  diagnostico("d3", { createdAt: "2026-11-10T14:00:00.000Z", resultado: "inconclusive", dueno: { nombre: "Luz Mamani", email: "luz@ejemplo.pe" } }),
]

const tabla = () => screen.getByRole("table")
const filasDeDatos = () => within(tabla()).getAllByRole("row").slice(1)
const contador = () => screen.getByRole("status")

async function abrir(lista = LISTA, truncated = false) {
  mocks.fetchDiagnosticosPanel.mockResolvedValue({ items: lista, limit: 100, truncated })
  render(<AdminHistory />)
  await screen.findByRole("table")
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(AHORA)
  mocks.fetchDiagnosticosPanel.mockReset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("AdminHistory: lista de todos", () => {
  it("muestra el subtítulo, el dueño (nombre, correo, plan), la zona o lote y el contador", async () => {
    await abrir()

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Diagnósticos de todos")
    expect(screen.getByText("Todos los diagnósticos guardados en la nube por los caficultores, con su dueño y su zona.")).toBeInTheDocument()
    const fila = filasDeDatos()[0]
    expect(within(fila).getByText("Ana Quispe")).toBeInTheDocument()
    expect(within(fila).getByText("ana@ejemplo.pe")).toBeInTheDocument()
    expect(within(fila).getByText("Premium")).toBeInTheDocument()
    expect(within(fila).getByText("Roya")).toBeInTheDocument()
    expect(within(fila).getByText("Lote 3")).toBeInTheDocument()
    expect(within(fila).getByRole("link", { name: "Ver detalle" })).toHaveAttribute("href", "/historial/d1")
    expect(contador()).toHaveTextContent("3 de 3 diagnósticos")
  })

  it("en celular cada tarjeta lleva la línea del dueño", async () => {
    await abrir()
    const tarjetas = within(screen.getByRole("list", { name: "Diagnósticos de todos" })).getAllByRole("listitem")

    expect(tarjetas).toHaveLength(3)
    expect(tarjetas[1]).toHaveTextContent("José Ríos · Prueba 30 días")
  })

  it("busca por nombre o correo", async () => {
    await abrir()
    fireEvent.change(screen.getByLabelText("Buscar caficultor"), { target: { value: "jose@" } })

    expect(filasDeDatos()).toHaveLength(1)
    expect(within(tabla()).getByText("José Ríos")).toBeInTheDocument()
    expect(contador()).toHaveTextContent("1 de 3 diagnósticos")
  })

  it("filtra por zona del semáforo del dueño, incluida «Sin zona elegida»", async () => {
    await abrir()
    const zona = screen.getByLabelText("Zona del semáforo")
    expect(within(zona).getAllByRole("option").map((o) => o.textContent)).toEqual(["Todas las zonas", "Alto Saposoa", "Saposoa", "Sin zona elegida"])

    fireEvent.change(zona, { target: { value: "z1" } })
    expect(contador()).toHaveTextContent("1 de 3 diagnósticos")

    fireEvent.change(zona, { target: { value: "sin_zona" } })
    expect(within(tabla()).getByText("Luz Mamani")).toBeInTheDocument()
    expect(contador()).toHaveTextContent("1 de 3 diagnósticos")
  })

  it("filtra por fecha en hora de Lima", async () => {
    await abrir()
    const fecha = screen.getByLabelText("Fecha")

    fireEvent.change(fecha, { target: { value: "hoy" } })
    expect(contador()).toHaveTextContent("1 de 3 diagnósticos")
    fireEvent.change(fecha, { target: { value: "7" } })
    expect(contador()).toHaveTextContent("2 de 3 diagnósticos")
    fireEvent.change(fecha, { target: { value: "30" } })
    expect(contador()).toHaveTextContent("3 de 3 diagnósticos")
  })

  it("filtra por plan y por resultado", async () => {
    await abrir()

    fireEvent.change(screen.getByLabelText("Plan"), { target: { value: "prueba" } })
    expect(within(tabla()).getByText("José Ríos")).toBeInTheDocument()
    expect(contador()).toHaveTextContent("1 de 3 diagnósticos")

    fireEvent.change(screen.getByLabelText("Plan"), { target: { value: "todos" } })
    fireEvent.change(screen.getByLabelText("Resultado"), { target: { value: "inconclusive" } })
    expect(within(tabla()).getByText("Luz Mamani")).toBeInTheDocument()
    expect(contador()).toHaveTextContent("1 de 3 diagnósticos")
  })

  it("si ningún diagnóstico coincide lo dice", async () => {
    await abrir()
    fireEvent.change(screen.getByLabelText("Buscar caficultor"), { target: { value: "nadie" } })

    expect(screen.getByText("No hay diagnósticos con estos filtros.")).toBeInTheDocument()
    expect(contador()).toHaveTextContent("0 de 3 diagnósticos")
  })

  it("avisa cuando la lista llegó recortada a los 100 más recientes", async () => {
    await abrir(LISTA, true)
    expect(screen.getByText("Se muestran los 100 más recientes.")).toBeInTheDocument()
  })

  it("si la API falla muestra el error", async () => {
    mocks.fetchDiagnosticosPanel.mockRejectedValue(new Error("No pudimos cargar los diagnósticos."))
    render(<AdminHistory />)
    expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos cargar los diagnósticos.")
  })
})
