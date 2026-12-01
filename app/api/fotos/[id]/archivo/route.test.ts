import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const getAuthUser = vi.fn()
const createClient = vi.fn()
const getFotoObject = vi.fn()

vi.mock("@/lib/auth/session", () => ({ getAuthUser: () => getAuthUser() }))
vi.mock("@/lib/supabase/server", () => ({ createClient: () => createClient() }))
vi.mock("@/lib/fotos/access", () => ({ canAccessFoto: () => true }))
vi.mock("@/lib/r2/client", () => ({ getFotoObject: (key: string) => getFotoObject(key) }))

import { GET } from "./route"

const params = { params: Promise.resolve({ id: "f1" }) }

function cliente(lectura: { data: unknown; error: unknown }) {
  return {
    from: () => {
      const cadena = { select: () => cadena, eq: () => cadena, maybeSingle: async () => lectura }
      return cadena
    },
  }
}

describe("/api/fotos/[id]/archivo — errores internos", () => {
  beforeEach(() => {
    getAuthUser.mockReset().mockResolvedValue({ id: "u1" })
    getFotoObject.mockReset()
    vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it("si R2 falla responde 502 genérico, sin el error original", async () => {
    createClient.mockResolvedValue(cliente({ data: { id: "f1", profile_id: "u1", storage_path: "fotos/f1.jpg", content_type: "image/jpeg" }, error: null }))
    getFotoObject.mockRejectedValue(new Error("Falta R2_ACCOUNT_ID"))
    const respuesta = await GET(new Request("http://localhost/api/fotos/f1/archivo"), params)
    const texto = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(502)
    expect(texto).toContain("No pudimos cargar la imagen")
    expect(texto).not.toContain("R2_ACCOUNT_ID")
    expect(console.error).toHaveBeenCalled()
  })

  it("si falla la base responde 500 genérico", async () => {
    createClient.mockResolvedValue(cliente({ data: null, error: { message: "JWT secret SUPABASE_JWT_SECRET" } }))
    const respuesta = await GET(new Request("http://localhost/api/fotos/f1/archivo"), params)
    const texto = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(500)
    expect(texto).not.toContain("SUPABASE_JWT_SECRET")
  })
})
