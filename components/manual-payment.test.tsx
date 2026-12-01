// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { hasPendingPaymentData, paymentDetails, type PaymentDetails } from "@/content/payments"
import { ManualPayment } from "./manual-payment"

vi.mock("@/lib/payments/api-client", () => ({ fetchMisPagos: vi.fn(async () => []), sendPaymentToServer: vi.fn() }))
vi.mock("@/lib/payments/outbox", () => ({ enqueuePayment: vi.fn(), retryOutbox: vi.fn(async () => undefined) }))
vi.mock("@/lib/payments/paymentsRepo", () => ({
  listPayments: vi.fn(async () => []),
  markPaymentSynced: vi.fn(),
  savePayment: vi.fn(),
}))

afterEach(cleanup)

// Datos inventados solo para la prueba.
const datosReales: PaymentDetails = {
  yapeNumero: "999 888 777",
  yapeQr: "Disponible en la app",
  banco: "Banco de prueba",
  cuenta: "000-0000000-0-00",
  titular: "Titular de prueba",
}

describe("hasPendingPaymentData", () => {
  it("detecta cualquier dato con placeholder o vacío", () => {
    expect(hasPendingPaymentData(paymentDetails)).toBe(true)
    expect(hasPendingPaymentData({ ...datosReales, titular: "[Por definir]" })).toBe(true)
    expect(hasPendingPaymentData({ ...datosReales, cuenta: "  " })).toBe(true)
    expect(hasPendingPaymentData(datosReales)).toBe(false)
  })
})

describe("ManualPayment: datos de pago", () => {
  it("con placeholders muestra el aviso y deshabilita Continuar", () => {
    render(<ManualPayment initialMethod="yape" />)

    expect(screen.getByText("Los datos de pago se publicarán pronto")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Continuar" })).toBeDisabled()
    expect(screen.queryByText(/\[Por definir\]/)).not.toBeInTheDocument()
  })

  it("con datos reales los muestra y habilita Continuar", () => {
    render(<ManualPayment initialMethod="transfer" details={datosReales} />)

    expect(screen.queryByText("Los datos de pago se publicarán pronto")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Continuar" })).toBeEnabled()
    expect(screen.getByText("999 888 777")).toBeInTheDocument()
    expect(screen.getByText(/Cuenta: 000-0000000-0-00/)).toBeInTheDocument()
  })
})
