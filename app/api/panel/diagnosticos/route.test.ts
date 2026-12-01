import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const getAuthUser = vi.fn()
const createClient = vi.fn()

vi.mock("@/lib/auth/session", () => ({ getAuthUser: () => getAuthUser() }))
vi.mock("@/lib/supabase/server", () => ({ createClient: () => createClient() }))
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: { admin: { listUsers: async () => ({ data: { users: [{ id: "u1", email: "ana@ejemplo.pe" }] }, error: null }) } },
  }),
}))
vi.mock("@/lib/plans/suscripciones", () => ({ expirePastDueSubscriptions: async () => 0 }))

import { GET } from "./route"
import { GET as GET_UNO } from "./[id]/route"

const SUPERADMIN = { id: "admin", app_metadata: { role: "superadministrador" } }
const CAFICULTOR = { id: "u2", app_metadata: {} }

const foto = (i: number) => ({
  id: `f${i}`,
  profile_id: "u1",
  created_at: `2026-11-${String(30 - (i % 28)).padStart(2, "0")}T14:00:00.000Z`,
  resultado_etiqueta: "rust",
  confianza: 0.9,
  semaforo_dia: "favorable",
  semaforo_fecha: "2026-11-30",
  nota: "Hojas del lote alto",
  zonas: { etiqueta: "Lote 3" },
})

// Cliente falso: cada tabla devuelve sus filas; `limit` recorta como Supabase.
function clienteFalso(tablas: Record<string, unknown[]>) {
  return {
    from(tabla: string) {
      const filas = tablas[tabla] ?? []
      let tope: number | null = null
      const consulta: Record<string, unknown> = {}
      Object.assign(consulta, {
        select: () => consulta,
        eq: () => consulta,
        in: () => consulta,
        order: () => consulta,
        limit: (n: number) => {
          tope = n
          return consulta
        },
        maybeSingle: async () => ({ data: filas[0] ?? null, error: null }),
        then: (ok: (valor: unknown) => void) => ok({ data: tope === null ? filas : filas.slice(0, tope), error: null }),
      })
      return consulta
    },
  }
}

const tablas = (fotos: unknown[]) => ({
  fotos,
  profiles: [{ id: "u1", full_name: "Ana Quispe", rol: "caficultor", zona_clima_id: "z1" }],
  suscripciones: [{ profile_id: "u1", estado: "activa", termina_en: "2099-12-31", planes: { codigo: "premium_mensual", nombre: "Premium mensual" } }],
  zonas_clima: [{ id: "z1", nombre: "Saposoa" }],
})

beforeEach(() => {
  getAuthUser.mockReset()
  createClient.mockReset()
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe("/api/panel/diagnosticos — seguridad", () => {
  it.each([
    ["sin sesión", null, 401],
    ["un caficultor", CAFICULTOR, 403],
  ])("%s recibe %s y no se consulta la base", async (_nombre, user, status) => {
    getAuthUser.mockResolvedValue(user)

    const lista = await GET()
    const uno = await GET_UNO(new Request("http://localhost"), { params: Promise.resolve({ id: "f1" }) })

    expect(lista.status).toBe(status)
    expect(uno.status).toBe(status)
    expect(await lista.json()).not.toHaveProperty("items")
    expect(await uno.json()).not.toHaveProperty("item")
    expect(createClient).not.toHaveBeenCalled()
  })
})

describe("/api/panel/diagnosticos — superadministrador", () => {
  beforeEach(() => getAuthUser.mockResolvedValue(SUPERADMIN))

  it("devuelve cada diagnóstico con su dueño, plan y zona del semáforo", async () => {
    createClient.mockResolvedValue(clienteFalso(tablas([foto(1)])))

    const respuesta = await GET()
    const cuerpo = await respuesta.json()

    expect(respuesta.status).toBe(200)
    expect(cuerpo).toMatchObject({ limit: 100, truncated: false })
    expect(cuerpo.items[0]).toMatchObject({
      id: "f1",
      resultado: "rust",
      confianza: 90,
      lote: "Lote 3",
      nota: "Hojas del lote alto",
      imageUrl: "/api/fotos/f1/archivo",
      dueno: { nombre: "Ana Quispe", email: "ana@ejemplo.pe", plan: "premium", planEtiqueta: "Premium", zonaId: "z1", zona: "Saposoa" },
    })
  })

  it("devuelve como máximo 100 y avisa que hay más", async () => {
    createClient.mockResolvedValue(clienteFalso(tablas(Array.from({ length: 150 }, (_, i) => foto(i)))))

    const cuerpo = await (await GET()).json()

    expect(cuerpo.items).toHaveLength(100)
    expect(cuerpo.truncated).toBe(true)
  })

  it("el detalle trae el dueño; si no existe responde 404", async () => {
    createClient.mockResolvedValue(clienteFalso(tablas([foto(1)])))
    const uno = await GET_UNO(new Request("http://localhost"), { params: Promise.resolve({ id: "f1" }) })
    expect((await uno.json()).item.dueno).toMatchObject({ nombre: "Ana Quispe", planEtiqueta: "Premium" })

    createClient.mockResolvedValue(clienteFalso(tablas([])))
    const falta = await GET_UNO(new Request("http://localhost"), { params: Promise.resolve({ id: "nada" }) })
    expect(falta.status).toBe(404)
  })

  it("si la base falla responde 500 con un mensaje genérico", async () => {
    const SECRETO = "Falta SUPABASE_SERVICE_ROLE_KEY"
    createClient.mockResolvedValue({
      from: () => {
        const cadena: Record<string, unknown> = {}
        Object.assign(cadena, {
          select: () => cadena,
          order: () => cadena,
          limit: () => cadena,
          then: (ok: (v: unknown) => void) => ok({ data: null, error: { message: SECRETO } }),
        })
        return cadena
      },
    })

    const respuesta = await GET()

    expect(respuesta.status).toBe(500)
    expect(JSON.stringify(await respuesta.json())).not.toContain("SUPABASE")
  })
})
