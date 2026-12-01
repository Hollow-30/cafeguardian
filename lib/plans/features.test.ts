import { describe, expect, it } from "vitest"
import { pricingContent } from "@/content/pricing"
import { planIncludesNotes } from "./features"

describe("planIncludesNotes", () => {
  it("sigue la fila «Notas en tus registros» de la tabla de planes", () => {
    const fila = pricingContent.comparison.find((item) => item.label === "Notas en tus registros")
    expect(fila).toMatchObject({ key: "notes", free: "excluded", premium: "included" })
  })

  it("Gratis no incluye notas; Premium (y la prueba, que llega como premium) sí", () => {
    expect(planIncludesNotes("free")).toBe(false)
    expect(planIncludesNotes("premium")).toBe(true)
  })
})
