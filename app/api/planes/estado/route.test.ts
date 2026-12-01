import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth/session", () => ({ getAuthUser: async () => ({ id: "u1" }) }))
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }))
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/lib/plans/suscripciones", () => ({
  expirePastDueSubscriptions: async () => 0,
  ensurePruebaRegistro: async () => null,
}))
vi.mock("@/lib/plans/estado", () => ({
  buildPlanEstado: async () => {
    throw new Error("Falta NEXT_PUBLIC_SUPABASE_URL")
  },
}))

import { GET } from "./route"

afterEach(() => vi.restoreAllMocks())

describe("/api/planes/estado — errores internos", () => {
  it("responde 500 genérico, sin el error original", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const respuesta = await GET()
    const texto = JSON.stringify(await respuesta.json())

    expect(respuesta.status).toBe(500)
    expect(texto).toContain("No pudimos cargar tu plan")
    expect(texto).not.toContain("NEXT_PUBLIC_SUPABASE_URL")
    expect(console.error).toHaveBeenCalled()
  })
})
