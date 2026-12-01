import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const createClient = vi.fn()
const getFotoObject = vi.fn()

vi.mock("@/lib/auth/session", () => ({ getAuthUser: async () => ({ id: "u1" }) }))
vi.mock("@/lib/supabase/server", () => ({ createClient: () => createClient() }))
vi.mock("@/lib/payments/access", () => ({ canAccessPago: () => true }))
vi.mock("@/lib/r2/client", () => ({ getFotoObject: (key: string) => getFotoObject(key) }))

import { GET } from "./route"

const params = { params: Promise.resolve({ id: "p1" }) }

function cliente(lectura: { data: unknown; error: unknown }) {
  return {
    from: () => {
      const cadena = { select: () => cadena, eq: () => cadena, maybeSingle: async () => lectura }
      return cadena
    },
  }
}

describe("/api/pagos/[id]/archivo — errores internos", () => {
  beforeEach(() => {
    getFotoObject.mockReset()
    vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it("si R2 falla responde 502 genérico, sin el error original", async () => {
    createClient.mockResolvedValue(cliente({ data: { id: "p1", profile_id: "u1", storage_path: "pagos/p1.png", content_type: "image/png", receipt_name: "pago.png" }, error: null }))
    getFotoObject.mockRejectedValue(new Error("Falta R2_ACCOUNT_ID"))
    const respuesta = await GET(new Request("http://localhost/api/pagos/p1/archivo"), params)
    const texto = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(502)
    expect(texto).toContain("No pudimos abrir el comprobante")
    expect(texto).not.toContain("R2_ACCOUNT_ID")
    expect(console.error).toHaveBeenCalled()
  })

  it("si falla la base responde 500 genérico", async () => {
    createClient.mockResolvedValue(cliente({ data: null, error: { message: "SUPABASE_URL inválida" } }))
    const respuesta = await GET(new Request("http://localhost/api/pagos/p1/archivo"), params)
    const texto = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(500)
    expect(texto).not.toContain("SUPABASE_URL")
  })
})
