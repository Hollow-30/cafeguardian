import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { DiagnosisResult, NextStepCard } from "./diagnosis-result"
import { createLeafClassifier } from "@/lib/diagnosis/classifyLeaf"
import { createMockProvider, type MockScenario } from "@/lib/diagnosis/mock"

describe("Siguiente paso", () => {
  it("no muestra el marcador interno de validación", () => {
    const html = renderToStaticMarkup(<NextStepCard inconclusive={false} />)
    expect(html).toContain("Siguiente paso")
    expect(html).toContain("vuelve a revisar tus hojas bajas en unos días")
    expect(html).not.toMatch(/por validar/i)
    expect(html).not.toContain("[")
  })
})

describe("classification consumer compatibility", () => {
  it("redondea la confianza mostrada y accesible a dos decimales", () => {
const html = renderToStaticMarkup(
  <DiagnosisResult
    label="rust"
    confidence={91.23789}
    isDemo={false}
    src="/leaf.jpg"
    consentimientoAnonimo={false}
    onConsentimientoChange={() => {}}
    consentLabel="Consentimiento de prueba"
    onSave={() => {}}
    onAnother={() => {}}
  />
)    
    expect(html).toContain("91.24%")
    expect(html).toContain('aria-label="Confianza 91.24%"')
  })
  it.each([
    ["healthy", "Sana"],
    ["rust", "Roya"],
    ["healthy-low-confidence", "No concluyente"],
    ["rust-low-confidence", "No concluyente"],
  ] as [MockScenario, string][])("renders mock scenario %s", async (scenario, expected) => {
    const classify = createLeafClassifier(createMockProvider(scenario))
    const result = await classify(new Blob(["leaf"], { type: "image/jpeg" }))
    const html = renderToStaticMarkup(
      <DiagnosisResult
        {...result}
        src="/leaf.jpg"
        consentimientoAnonimo={false}
        onConsentimientoChange={() => {}}
        consentLabel="Consentimiento de prueba"
        onSave={() => {}}
        onAnother={() => {}}
      />,
    )
    expect(html).toContain(expected)
    expect(html).toContain("Resultado de demostración")
    expect(html).not.toContain("Ojo de gallo")
  })

  it("renders a replacement provider with the same props and no demo marker", async () => {
    const classify = createLeafClassifier(async () => ({ label: "rust", confidence: 60, isDemo: false }))
    const result = await classify(new Blob(["leaf"], { type: "image/jpeg" }))
    const html = renderToStaticMarkup(
      <DiagnosisResult
        {...result}
        src="/leaf.jpg"
        consentimientoAnonimo={false}
        onConsentimientoChange={() => {}}
        consentLabel="Consentimiento de prueba"
        onSave={() => {}}
        onAnother={() => {}}
      />,
    )
    expect(html).toContain("Roya")
    expect(html).toContain("60%")
    expect(html).not.toContain("Resultado de demostración")
    expect(html).not.toContain("No concluyente")
  })
})
