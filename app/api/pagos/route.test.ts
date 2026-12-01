import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const createClient = vi.fn()
const uploadFotoObject = vi.fn()

vi.mock("@/lib/auth/session", () => ({ getAuthUser: async () => ({ id: "u1" }) }))
vi.mock("@/lib/supabase/server", () => ({ createClient: () => createClient() }))
vi.mock("@/lib/r2/client", () => ({ uploadFotoObject: (input: unknown) => uploadFotoObject(input) }))

import { GET, POST } from "./route"

const GENERICO = "No pudimos registrar tu pago. Intenta de nuevo en unos minutos."

function pedir(receipt: File = new File(["pago"], "pago.png", { type: "image/png" })) {
  const form = new FormData()
  form.append("receipt", receipt)
  form.append("method", "yape")
  form.append("amount", "12")
  return new Request("http://localhost/api/pagos", { method: "POST", body: form })
}

// Cliente falso cuyo insert o listado termina con `resultado`.
function cliente(resultado: { data: unknown; error: unknown }) {
  return {
    from: () => {
      const cadena: Record<string, unknown> = {}
      Object.assign(cadena, {
        select: () => cadena,
        insert: () => cadena,
        eq: () => cadena,
        order: () => cadena,
        single: async () => resultado,
        then: (ok: (v: unknown) => void) => ok(resultado),
      })
      return cadena
    },
  }
}

describe("/api/pagos — errores internos", () => {
  beforeEach(() => {
    uploadFotoObject.mockReset().mockResolvedValue(undefined)
    createClient.mockReset()
    vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it("si R2 falla responde 500 genérico, sin el error original", async () => {
    uploadFotoObject.mockRejectedValue(new Error("Falta R2_BUCKET"))
    const respuesta = await POST(pedir())
    const texto = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(500)
    expect(JSON.parse(texto)).toEqual({ error: GENERICO })
    expect(texto).not.toContain("R2_BUCKET")
    expect(console.error).toHaveBeenCalled()
  })

  it("si falla el insert responde 500 genérico", async () => {
    createClient.mockResolvedValue(cliente({ data: null, error: { message: "violates policy SUPABASE_SERVICE_ROLE_KEY" } }))
    const respuesta = await POST(pedir())
    const texto = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(500)
    expect(texto).toContain(GENERICO)
    expect(texto).not.toContain("SUPABASE_SERVICE_ROLE_KEY")
  })

  it("GET con error de base responde 500 genérico", async () => {
    createClient.mockResolvedValue(cliente({ data: null, error: { message: "permission denied SUPABASE_URL" } }))
    const respuesta = await GET()
    const texto = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(500)
    expect(texto).toContain("No pudimos cargar tus pagos")
    expect(texto).not.toContain("SUPABASE_URL")
  })

  it("los 400 de validación no cambian", async () => {
    const respuesta = await POST(pedir(new File(["x"], "x.txt", { type: "text/plain" })))

    expect(respuesta.status).toBe(400)
    expect(await respuesta.json()).toEqual({ error: "Usa una imagen JPG, PNG, WEBP o un PDF." })
  })
})
