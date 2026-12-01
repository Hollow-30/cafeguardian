import { beforeEach, describe, expect, it, vi } from "vitest"

const createClient = vi.fn()

vi.mock("@/lib/supabase/server", () => ({ createClient: () => createClient() }))
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ auth: { admin: { listUsers: async () => ({ data: { users: [] }, error: null }) } } }),
}))
vi.mock("@/lib/plans/suscripciones", () => ({ expirePastDueSubscriptions: async () => 0 }))

import { getPanelDashboard, leerPaginado, PanelAccessError, TOPE_FILAS } from "./data"

const SUPERADMIN = { id: "admin", app_metadata: { role: "superadministrador" } }
const CAFICULTOR = { id: "u1", app_metadata: {} }
const AHORA = new Date("2026-12-01T15:00:00.000Z")

// Cliente falso: cada tabla devuelve sus filas; `range` recorta como Supabase.
function clienteFalso(tablas: Record<string, unknown[]>) {
  return {
    from(tabla: string) {
      const filas = tablas[tabla] ?? []
      let rango: [number, number] | null = null
      const consulta: Record<string, unknown> = {}
      Object.assign(consulta, {
        select: () => consulta,
        eq: () => consulta,
        gte: () => consulta,
        order: () => consulta,
        limit: () => consulta,
        range: (a: number, b: number) => {
          rango = [a, b]
          return consulta
        },
        maybeSingle: async () => ({ data: filas[0] ?? null, error: null }),
        then: (ok: (valor: unknown) => void) => ok({ data: rango ? filas.slice(rango[0], rango[1] + 1) : filas, error: null }),
      })
      return consulta
    },
  }
}

const fotos = (n: number) =>
  Array.from({ length: n }, () => ({ created_at: "2026-12-01T14:00:00.000Z", profile_id: "u1", resultado_etiqueta: "healthy", confianza: 0.9 }))

beforeEach(() => createClient.mockReset())

describe("getPanelDashboard: seguridad", () => {
  it.each([
    ["sin sesión", null, 401],
    ["un caficultor", CAFICULTOR, 403],
  ])("rechaza a %s sin consultar la base", async (_nombre, user, status) => {
    const promesa = getPanelDashboard(user, 14, AHORA)
    await expect(promesa).rejects.toBeInstanceOf(PanelAccessError)
    await expect(promesa).rejects.toMatchObject({ status })
    expect(createClient).not.toHaveBeenCalled()
  })
})

describe("leerPaginado", () => {
  const pedirDe = (total: number) => {
    const filas = Array.from({ length: total }, (_, i) => i)
    return vi.fn(async (a: number, b: number) => ({ data: filas.slice(a, b + 1), error: null }))
  }

  it("junta varios tramos de 1000 sin recortar", async () => {
    const pedir = pedirDe(2500)
    const { filas, recortado } = await leerPaginado(pedir)
    expect(filas).toHaveLength(2500)
    expect(recortado).toBe(false)
    expect(pedir).toHaveBeenCalledTimes(3)
  })

  it("se detiene en el tope y avisa que recortó", async () => {
    const { filas, recortado } = await leerPaginado(pedirDe(TOPE_FILAS + 1000))
    expect(filas).toHaveLength(TOPE_FILAS)
    expect(recortado).toBe(true)
  })

  it("si una consulta falla, lanza el error", async () => {
    await expect(leerPaginado(async () => ({ data: null, error: { message: "fallo" } }))).rejects.toThrow("fallo")
  })
})

describe("getPanelDashboard: datos", () => {
  const tablas = {
    profiles: [{ id: "u1", full_name: "Ana", rol: "caficultor" }],
    suscripciones: [],
    pagos: [],
    zonas_clima: [{ id: "z1", nombre: "Saposoa" }],
    riesgo_diario: [{ zona_clima_id: "z1", fecha: "2026-12-01", nivel: "favorable", motivo: "Lluvia", calculado_en: "2026-12-01T11:02:00.000Z" }],
    cron_runs: [{ inicio: "2026-12-01T11:00:00.000Z", fin: "2026-12-01T11:02:00.000Z", estado: "ok" }],
  }

  it("con más fotos que el tope marca los datos como recortados", async () => {
    createClient.mockResolvedValue(clienteFalso({ ...tablas, fotos: fotos(TOPE_FILAS + 10) }))
    const dashboard = await getPanelDashboard(SUPERADMIN, 14, AHORA)

    expect(dashboard.recortado).toBe(true)
    expect(dashboard.fotosHoy).toBe(TOPE_FILAS)
  })

  it("arma el tablero completo para el superadministrador", async () => {
    createClient.mockResolvedValue(clienteFalso({ ...tablas, fotos: fotos(3) }))
    const dashboard = await getPanelDashboard(SUPERADMIN, 7, AHORA)

    expect(dashboard.recortado).toBe(false)
    expect(dashboard.serie).toHaveLength(7)
    expect(dashboard.planes).toEqual({ caficultores: 1, prueba: 0, premium: 0, gratis: 1 })
    expect(dashboard.activos).toEqual({ activos: 1, total: 1 })
    expect(dashboard.ingresoMes).toBeNull()
    expect(dashboard.semaforo).toMatchObject({ total: 1, calculadas: 1, alerta: null, corrida: { tipo: "cron", estado: "ok" } })
  })
})
