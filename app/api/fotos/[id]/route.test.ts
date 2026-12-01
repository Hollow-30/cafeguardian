import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const getAuthUser = vi.fn()
const createClient = vi.fn()
const deleteFotoObject = vi.fn()

vi.mock("@/lib/auth/session", () => ({ getAuthUser: () => getAuthUser() }))
vi.mock("@/lib/supabase/server", () => ({ createClient: () => createClient() }))
vi.mock("@/lib/fotos/access", () => ({ canAccessFoto: () => true }))
vi.mock("@/lib/r2/client", () => ({ deleteFotoObject: (key: string) => deleteFotoObject(key) }))

import { DELETE, GET, PATCH } from "./route"

const params = { params: Promise.resolve({ id: "f1" }) }
const SECRETO = "Falta SUPABASE_SERVICE_ROLE_KEY"

// Cliente falso cuya lectura de la foto devuelve `lectura`.
function cliente(lectura: { data: unknown; error: unknown }) {
  return {
    from: () => {
      const cadena = { select: () => cadena, eq: () => cadena, maybeSingle: async () => lectura }
      return cadena
    },
  }
}

async function cuerpo(respuesta: Response) {
  return JSON.stringify(await respuesta.json())
}

describe("/api/fotos/[id] — errores internos", () => {
  beforeEach(() => {
    getAuthUser.mockReset().mockResolvedValue({ id: "u1" })
    deleteFotoObject.mockReset()
    vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it("GET con error de base responde 500 genérico", async () => {
    createClient.mockResolvedValue(cliente({ data: null, error: { message: SECRETO } }))
    const respuesta = await GET(new Request("http://localhost/api/fotos/f1"), params)
    const texto = await cuerpo(respuesta)

    expect(respuesta.status).toBe(500)
    expect(texto).toContain("No pudimos cargar esta foto")
    expect(texto).not.toContain(SECRETO)
    expect(console.error).toHaveBeenCalled()
  })

  it("PATCH con error de base responde 500 genérico", async () => {
    createClient.mockResolvedValue(cliente({ data: null, error: { message: SECRETO } }))
    const pedido = new Request("http://localhost/api/fotos/f1", { method: "PATCH", body: JSON.stringify({ nota: "hola" }) })
    const respuesta = await PATCH(pedido, params)
    const texto = await cuerpo(respuesta)

    expect(respuesta.status).toBe(500)
    expect(texto).toContain("No pudimos guardar la nota")
    expect(texto).not.toContain(SECRETO)
  })

  it("DELETE con fallo de R2 responde 502 genérico", async () => {
    createClient.mockResolvedValue(cliente({ data: { id: "f1", profile_id: "u1", storage_path: "fotos/f1.jpg" }, error: null }))
    deleteFotoObject.mockRejectedValue(new Error("Falta R2_SECRET_ACCESS_KEY"))
    const respuesta = await DELETE(new Request("http://localhost/api/fotos/f1", { method: "DELETE" }), params)
    const texto = await cuerpo(respuesta)

    expect(respuesta.status).toBe(502)
    expect(texto).toContain("No pudimos eliminar la foto")
    expect(texto).not.toContain("R2_SECRET_ACCESS_KEY")
  })

  it("el 403 de acceso no cambia", async () => {
    createClient.mockResolvedValue(cliente({ data: null, error: null }))
    const respuesta = await GET(new Request("http://localhost/api/fotos/f1"), params)

    expect(respuesta.status).toBe(403)
    expect(await respuesta.json()).toEqual({ error: "Acceso denegado" })
  })
})
