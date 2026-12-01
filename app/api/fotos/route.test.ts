import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const getAuthUser = vi.fn()
const createClient = vi.fn()
const uploadFotoObject = vi.fn()

vi.mock("@/lib/auth/session", () => ({ getAuthUser: () => getAuthUser() }))
vi.mock("@/lib/supabase/server", () => ({ createClient: () => createClient() }))
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }))
vi.mock("@/lib/plans/suscripciones", () => ({
  expirePastDueSubscriptions: async () => 0,
  ensurePruebaRegistro: async () => null,
}))
vi.mock("@/lib/plans/estado", () => ({
  buildPlanEstado: async () => ({
    user: { plan: "premium", photosUsedThisMonth: 0 },
    status: { plan: "premium", isTrial: true, trialDaysRemaining: 30, premiumActive: true },
    remaining: null,
    quota: 10,
    planCodigo: "prueba_30",
    endsOn: "2026-12-18",
  }),
}))
vi.mock("@/lib/r2/client", () => ({ uploadFotoObject: (input: unknown) => uploadFotoObject(input) }))

import { GET, POST } from "./route"

const ZONA_ID = "11111111-1111-4111-8111-111111111111"

// Cliente falso: devuelve la zona del usuario y guarda cada insert por tabla.
function clienteFalso() {
  const inserts: Array<{ tabla: string; valores: Record<string, unknown> }> = []
  const from = (tabla: string) => {
    let insertado: Record<string, unknown> = {}
    const cadena: Record<string, unknown> = {
      select: () => cadena,
      eq: () => cadena,
      maybeSingle: async () => ({ data: { id: ZONA_ID, profile_id: "u1", etiqueta: "Lote A" }, error: null }),
      insert: (valores: Record<string, unknown>) => {
        insertado = valores
        inserts.push({ tabla, valores })
        return cadena
      },
      single: async () => ({ data: { ...insertado, created_at: "2026-11-30T12:00:00Z" }, error: null }),
    }
    return cadena
  }
  return { cliente: { from }, inserts }
}

const pedir = (confianza?: string) => {
  const form = new FormData()
  form.append("file", new File(["hoja"], "hoja.jpg", { type: "image/jpeg" }))
  form.append("zona_id", ZONA_ID)
  form.append("resultado_etiqueta", "rust")
  if (confianza !== undefined) form.append("confianza", confianza)
  return new Request("http://localhost/api/fotos", { method: "POST", body: form })
}

const confianzaInsertada = (inserts: ReturnType<typeof clienteFalso>["inserts"], tabla: string) =>
  inserts.find((i) => i.tabla === tabla && (tabla !== "resultados" || i.valores.tipo === "diagnostico"))?.valores
    .confianza

describe("POST /api/fotos — confianza", () => {
  let inserts: ReturnType<typeof clienteFalso>["inserts"]

  beforeEach(() => {
    getAuthUser.mockReset()
    createClient.mockReset()
    uploadFotoObject.mockReset()
    getAuthUser.mockResolvedValue({ id: "u1" })
    uploadFotoObject.mockResolvedValue(undefined)
    const falso = clienteFalso()
    inserts = falso.inserts
    createClient.mockResolvedValue(falso.cliente)
  })

  it("convierte el porcentaje del clasificador a fracción (98.86 → 0.9886)", async () => {
    const respuesta = await POST(pedir("98.86"))
    expect(respuesta.status).toBe(201)
    expect(confianzaInsertada(inserts, "fotos")).toBe(0.9886)
    expect(confianzaInsertada(inserts, "resultados")).toBe(0.9886)
  })

  it("deja igual una confianza que ya es fracción (0.5)", async () => {
    const respuesta = await POST(pedir("0.5"))
    expect(respuesta.status).toBe(201)
    expect(confianzaInsertada(inserts, "fotos")).toBe(0.5)
    expect(confianzaInsertada(inserts, "resultados")).toBe(0.5)
  })

  it.each(["150", "-5"])("400 con confianza %s, sin subir a R2 ni guardar nada", async (valor) => {
    const respuesta = await POST(pedir(valor))
    expect(respuesta.status).toBe(400)
    expect(await respuesta.json()).toEqual({ error: "Confianza fuera de rango." })
    expect(uploadFotoObject).not.toHaveBeenCalled()
    expect(inserts).toHaveLength(0)
  })

  it.each([undefined, ""])("guarda null si la confianza falta o viene vacía (%j)", async (valor) => {
    const respuesta = await POST(pedir(valor))
    expect(respuesta.status).toBe(201)
    expect(confianzaInsertada(inserts, "fotos")).toBeNull()
    expect(confianzaInsertada(inserts, "resultados")).toBeNull()
  })
})

describe("/api/fotos — errores internos", () => {
  const GENERICO = "No pudimos guardar tu foto. Intenta de nuevo en unos minutos."

  beforeEach(() => {
    getAuthUser.mockReset().mockResolvedValue({ id: "u1" })
    uploadFotoObject.mockReset().mockResolvedValue(undefined)
    createClient.mockReset().mockResolvedValue(clienteFalso().cliente)
    vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it("si R2 falla responde 502 con el mensaje genérico, sin el error original", async () => {
    uploadFotoObject.mockRejectedValue(new Error("Falta R2_ACCOUNT_ID"))
    const respuesta = await POST(pedir("98.86"))
    const cuerpo = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(502)
    expect(JSON.parse(cuerpo)).toEqual({ error: GENERICO })
    expect(cuerpo).not.toContain("R2_ACCOUNT_ID")
    expect(console.error).toHaveBeenCalled()
  })

  it("si falla leer la zona responde 500 genérico", async () => {
    createClient.mockResolvedValue({
      from: () => {
        const cadena = { select: () => cadena, eq: () => cadena, maybeSingle: async () => ({ data: null, error: { message: "relation zonas: SUPABASE_URL inválida" } }) }
        return cadena
      },
    })
    const respuesta = await POST(pedir("0.5"))
    const cuerpo = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(500)
    expect(cuerpo).toContain(GENERICO)
    expect(cuerpo).not.toContain("SUPABASE_URL")
  })

  it("GET con error de base responde 500 genérico", async () => {
    createClient.mockResolvedValue({
      from: () => {
        const cadena: Record<string, unknown> = {}
        Object.assign(cadena, {
          select: () => cadena,
          order: () => cadena,
          eq: () => cadena,
          then: (ok: (v: unknown) => void) => ok({ data: null, error: { message: "permission denied for SUPABASE_SERVICE_ROLE_KEY" } }),
        })
        return cadena
      },
    })
    const respuesta = await GET(new Request("http://localhost/api/fotos"))
    const cuerpo = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(500)
    expect(cuerpo).toContain("No pudimos cargar tus fotos")
    expect(cuerpo).not.toContain("SUPABASE_SERVICE_ROLE_KEY")
  })
})
