// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { construirDashboard, type PeriodoDias } from "@/lib/panel/dashboard"
import type { PanelUsuario } from "@/lib/panel/users"

const mocks = vi.hoisted(() => ({ getPanelDashboard: vi.fn() }))

vi.mock("@/lib/auth/session", () => ({ getAuthUser: async () => ({ id: "admin", app_metadata: { role: "superadministrador" } }) }))
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT:${to}`) } }))
vi.mock("@/lib/panel/data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/panel/data")>()),
  getPanelDashboard: mocks.getPanelDashboard,
}))

import PanelPage from "./page"
import { PanelAccessError } from "@/lib/panel/data"

const AHORA = new Date("2026-12-01T15:00:00.000Z")

const usuario = (id: string, extra: Partial<PanelUsuario> = {}): PanelUsuario => ({
  id,
  full_name: `Usuario ${id}`,
  email: null,
  rol: "caficultor",
  plan_codigo: null,
  plan_nombre: null,
  suscripcion_estado: null,
  termina_en: null,
  fotos_count: 0,
  ...extra,
})

function tablero(dias: PeriodoDias, opciones: { faltaZona?: boolean; recortado?: boolean } = {}) {
  return construirDashboard({
    dias,
    users: [
      usuario("a", { plan_codigo: "prueba_30", suscripcion_estado: "activa", termina_en: "2026-12-10" }),
      usuario("b", { plan_codigo: "premium_mensual", suscripcion_estado: "activa", termina_en: "2026-12-28" }),
      usuario("c"),
    ],
    fotos: [
      { created_at: "2026-12-01T14:00:00.000Z", profile_id: "a", resultado_etiqueta: "rust", confianza: 0.95 },
      { created_at: "2026-11-30T14:00:00.000Z", profile_id: "b", resultado_etiqueta: "healthy", confianza: 0.9 },
    ],
    fotosRecortadas: opciones.recortado ?? false,
    pagos: [{ monto: 12, estado: "aprobado", revisado_en: "2026-12-01T14:00:00.000Z" }],
    semaforo: {
      zonas: [{ id: "z1", nombre: "Saposoa" }, { id: "z2", nombre: "Alto Saposoa" }],
      riesgos: [
        { zona_clima_id: "z1", fecha: "2026-12-01", nivel: "poco_favorable", motivo: "Mucha lluvia", calculado_en: "2026-12-01T11:02:00.000Z" },
        ...(opciones.faltaZona ? [] : [{ zona_clima_id: "z2", fecha: "2026-12-01", nivel: "favorable", motivo: "Humedad", calculado_en: "2026-12-01T11:02:00.000Z" }]),
      ],
      ultimaCorrida: { inicio: "2026-12-01T11:00:00.000Z", fin: "2026-12-01T11:02:00.000Z", estado: "ok" },
    },
    ahora: AHORA,
  })
}

const pagina = async (dias?: string) => render(await PanelPage({ searchParams: Promise.resolve(dias ? { dias } : {}) }))

beforeEach(() => {
  mocks.getPanelDashboard.mockReset().mockImplementation(async (_user: unknown, dias: PeriodoDias) => tablero(dias))
})
afterEach(cleanup)

describe("/panel: resumen", () => {
  it("muestra los 6 indicadores, con Premium activo e ingreso del mes", async () => {
    await pagina()

    for (const titulo of ["Caficultores", "En prueba 30 días", "Premium activo", "Gratis", "Fotos hoy", "Activos 7 días"]) {
      expect(screen.getByRole("heading", { name: titulo })).toBeInTheDocument()
    }
    expect(screen.getByText("ingreso del mes: S/ 12")).toBeInTheDocument()
    expect(screen.getByText("de 3 caficultores")).toBeInTheDocument()
    expect(screen.queryByText(/Premium pagado/)).not.toBeInTheDocument()
  })

  it("usa 14 días por defecto y ?dias=7 marca el selector", async () => {
    await pagina()
    expect(mocks.getPanelDashboard).toHaveBeenLastCalledWith(expect.anything(), 14)
    cleanup()

    await pagina("7")
    expect(mocks.getPanelDashboard).toHaveBeenLastCalledWith(expect.anything(), 7)
    const selector = screen.getByRole("navigation", { name: "Periodo" })
    expect(within(selector).getByRole("link", { name: "7 días" })).toHaveAttribute("aria-current", "page")
    expect(within(selector).getByRole("link", { name: "30 días" })).toHaveAttribute("href", "/panel?dias=30")
  })

  it("el gráfico es accesible y tiene una barra por día, también sin fotos", async () => {
    await pagina("7")
    const grafico = screen.getByRole("img", { name: /Fotos por día de los últimos 7 días: 2 fotos · promedio 0,3 por día/ })

    expect(grafico.children).toHaveLength(7)
    expect(screen.getByText("Ver diagnósticos de todos")).toHaveAttribute("href", "/historial")
  })

  it("lista los planes que vencen pronto con enlace a usuarios", async () => {
    await pagina()
    const bloque = screen.getByRole("heading", { name: "Vencen pronto" }).closest("section") as HTMLElement

    expect(within(bloque).getByText("Usuario a")).toBeInTheDocument()
    expect(within(bloque).getByText("Prueba 30 días")).toBeInTheDocument()
    expect(within(bloque).getByRole("link", { name: /Ver usuarios y planes/ })).toHaveAttribute("href", "/panel/equipo")
  })

  it("si se recortaron los datos lo avisa", async () => {
    mocks.getPanelDashboard.mockResolvedValue(tablero(14, { recortado: true }))
    await pagina()
    expect(screen.getByText(/Datos recortados/)).toBeInTheDocument()
  })

  it("un caficultor es redirigido a acceso denegado", async () => {
    mocks.getPanelDashboard.mockRejectedValue(new PanelAccessError("Acceso denegado", 403))
    await expect(PanelPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("REDIRECT:/acceso-denegado")
  })
})

describe("/panel: estado del semáforo", () => {
  it("todas las zonas con dato: «Todo al día» y sin alerta", async () => {
    await pagina()
    expect(screen.getByText("Todo al día")).toBeInTheDocument()
    expect(screen.getByText("2 de 2")).toBeInTheDocument()
    expect(screen.getByText("Correcta")).toBeInTheDocument()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("si falta una zona muestra la alerta con su nombre", async () => {
    mocks.getPanelDashboard.mockResolvedValue(tablero(14, { faltaZona: true }))
    await pagina()

    expect(screen.getByRole("alert")).toHaveTextContent("Falta 1 zona: Alto Saposoa. Los caficultores de esas zonas verán el dato anterior.")
    expect(screen.queryByText("Todo al día")).not.toBeInTheDocument()
    expect(screen.getByText("1 de 2")).toBeInTheDocument()
  })
})
