import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const createAdminClient = vi.fn()

vi.mock("@/lib/auth/session", () => ({ getAuthUser: async () => ({ id: "u1", email: "caficultor@example.com" }) }))
vi.mock("@/lib/payments/culqi/charge", () => ({ createCulqiCharge: vi.fn() }))
vi.mock("@/lib/plans/suscripciones", () => ({ activarPremiumPerfil: vi.fn() }))
vi.mock("@/lib/r2/client", () => ({ uploadFotoObject: vi.fn() }))
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => createAdminClient() }))

import { POST } from "./route"

const pedir = (token: string) =>
  new Request("http://localhost/api/pagos/culqi", { method: "POST", body: JSON.stringify({ token_id: token }) })

describe("/api/pagos/culqi — errores internos", () => {
  beforeEach(() => {
    createAdminClient.mockReset()
    vi.stubEnv("CULQI_SECRET_KEY", "")
    vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it("sin CULQI_SECRET_KEY responde 500 sin nombrar la variable", async () => {
    const respuesta = await POST(pedir("tkn_prueba"))
    const texto = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(500)
    expect(texto).toContain("No pudimos completar el pago")
    expect(texto).not.toContain("CULQI_SECRET_KEY")
    expect(console.error).toHaveBeenCalled()
  })

  it("sin service role responde 500 sin nombrar la variable", async () => {
    createAdminClient.mockImplementation(() => {
      throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY")
    })
    const respuesta = await POST(pedir("tok_test_prueba"))
    const texto = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(500)
    expect(texto).not.toContain("SUPABASE_SERVICE_ROLE_KEY")
  })

  it("el 400 de token inválido no cambia", async () => {
    const respuesta = await POST(pedir("otro"))

    expect(respuesta.status).toBe(400)
    expect(await respuesta.json()).toEqual({ error: "Token Culqi inválido." })
  })
})
