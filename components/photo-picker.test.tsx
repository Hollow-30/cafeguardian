// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PhotoPicker } from "./photo-picker"
import { uploadFotoRegistro } from "@/lib/fotos/upload-client"
import { saveDiagnosis } from "@/lib/storage/diagnosesRepo"
import { classifyLeaf } from "@/lib/diagnosis/classifyLeaf"
import { savePhoto } from "@/lib/storage/photosRepo"

vi.mock("@/lib/auth/current-user-client", () => ({ getCurrentUserId: vi.fn(async () => "u1") }))
vi.mock("@/lib/image/compress", () => ({ compressImage: vi.fn(async (file: Blob) => file) }))
vi.mock("@/lib/storage/photosRepo", () => ({ savePhoto: vi.fn(async () => ({ id: "foto-1" })) }))
vi.mock("@/lib/diagnosis/classifyLeaf", () => ({ classifyLeaf: vi.fn(async () => ({ label: "healthy", confidence: 88, isDemo: true })) }))
vi.mock("@/lib/storage/diagnosesRepo", () => ({ saveDiagnosis: vi.fn(async () => ({ id: "diagnostico-1" })) }))
vi.mock("@/lib/fotos/upload-client", () => ({
  uploadFotoRegistro: vi.fn(async () => ({ id: "foto-remota-1" })),
}))

describe("PhotoPicker", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
    Object.defineProperty(globalThis.navigator, "onLine", { value: true, configurable: true })
    class TestURL extends URL {
      static createObjectURL = vi.fn(() => "blob:foto")
      static revokeObjectURL = vi.fn()
    }
    vi.stubGlobal("URL", TestURL)
  })

  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it("permite elegir, previsualizar y guardar una foto", async () => {
    const user = userEvent.setup()
    const { container } = render(<PhotoPicker />)
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(["image"], "hoja.jpg", { type: "image/jpeg" })
    await user.upload(input, file)
    expect(screen.getByAltText("Previsualización de la hoja seleccionada")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Usar esta foto" }))
    await waitFor(() => expect(screen.getByText("Resultado de demostración")).toBeInTheDocument())
    expect(screen.getByText("Es un apoyo para decidir, no reemplaza a tu técnico")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Guardar en historial" }))
    await waitFor(() =>
      expect(screen.getByText("Diagnóstico y foto guardados en tu historial.")).toBeInTheDocument(),
    )
    expect(screen.getByRole("link", { name: "Ver historial" })).toHaveAttribute("href", "/historial")
    expect(uploadFotoRegistro).toHaveBeenCalledWith(
      expect.objectContaining({ resultadoEtiqueta: "healthy", confianza: 88 }),
    )
    expect(saveDiagnosis).toHaveBeenCalledWith(
      expect.objectContaining({
        photoId: "foto-remota-1",
        label: "healthy",
        confidence: 88,
        isDemo: true,
        status: "synced",
        userId: "u1",
      }),
    )
    // El análisis en línea salió bien: no queda nada en el store de fotos pendientes.
    expect(savePhoto).not.toHaveBeenCalled()
  })

  it("si falla la subida tras un análisis en línea, guarda el diagnóstico offline y no una foto pendiente", async () => {
    vi.mocked(uploadFotoRegistro).mockRejectedValueOnce(new Error("No se pudo conectar para guardar la foto."))
    const user = userEvent.setup()
    const { container } = render(<PhotoPicker />)
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement,
      new File(["image"], "hoja.jpg", { type: "image/jpeg" }))
    await user.click(screen.getByRole("button", { name: "Usar esta foto" }))
    await user.click(await screen.findByRole("button", { name: "Guardar en historial" }))

    await waitFor(() => expect(saveDiagnosis).toHaveBeenCalledWith(
      expect.objectContaining({ status: "offline", userId: "u1", blob: expect.any(Blob) }),
    ))
    expect(savePhoto).not.toHaveBeenCalled()
  })

  it("sin conexión deja la foto pendiente con el usuario actual, sin analizarla", async () => {
    Object.defineProperty(globalThis.navigator, "onLine", { value: false, configurable: true })
    const user = userEvent.setup()
    const { container } = render(<PhotoPicker />)
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement,
      new File(["image"], "hoja.jpg", { type: "image/jpeg" }))
    await user.click(screen.getByRole("button", { name: "Usar esta foto" }))

    await waitFor(() => expect(savePhoto).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" })))
    expect(classifyLeaf).not.toHaveBeenCalled()
    expect(screen.getByText("Diagnóstico guardado en este dispositivo.")).toBeInTheDocument()
  })

  it("permite volver al panel", async () => {
    const onBack = vi.fn()
    const user = userEvent.setup()
    render(<PhotoPicker onBack={onBack} />)

    await user.click(screen.getByRole("button", { name: "Volver al panel" }))

    expect(onBack).toHaveBeenCalledOnce()
  })

  it("muestra y guarda un resultado real sin marcarlo como demostración", async () => {
    vi.mocked(classifyLeaf).mockResolvedValueOnce({ label: "rust", confidence: 94.5, isDemo: false })
    const user = userEvent.setup()
    const { container } = render(<PhotoPicker />)
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement,
      new File(["image"], "hoja.png", { type: "image/png" }))
    await user.click(screen.getByRole("button", { name: "Usar esta foto" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Guardar en historial" })).toBeInTheDocument())
    expect(screen.queryByText("Resultado de demostración")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Guardar en historial" }))
    await waitFor(() => expect(saveDiagnosis).toHaveBeenCalledWith(expect.objectContaining({
      label: "rust", confidence: 94.5, isDemo: false,
    })))
  })
})
