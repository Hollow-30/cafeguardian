// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AppNavigation } from "./app-navigation"

const mocks = vi.hoisted(() => ({
  pathname: "/historial/diagnostico-1",
  replace: vi.fn(),
  refresh: vi.fn(),
  signOut: vi.fn(),
  deleteSyncedForUser: vi.fn(),
}))

afterEach(cleanup)

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }),
}))
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { signOut: mocks.signOut } }),
}))
vi.mock("@/lib/storage/diagnosesRepo", () => ({ deleteSyncedForUser: mocks.deleteSyncedForUser }))

describe("AppNavigation", () => {
  beforeEach(() => {
    mocks.pathname = "/historial/diagnostico-1"
    mocks.replace.mockReset()
    mocks.refresh.mockReset()
    mocks.signOut.mockReset().mockResolvedValue({ error: null })
    mocks.deleteSyncedForUser.mockReset().mockResolvedValue(0)
  })

  it("no muestra la navegación antes de iniciar sesión", () => {
    const { container } = render(<AppNavigation role={null} />)

    expect(container).toBeEmptyDOMElement()
  })

  it("ofrece navegación a las funcionalidades de una sesión y marca la sección activa", () => {
    render(<AppNavigation role="superadministrador" user={{ email: "ana@example.com", user_metadata: { full_name: "Ana" } }} />)

    expect(screen.getByRole("link", { name: "Inicio" })).toHaveAttribute("href", "/")
    expect(screen.getByRole("link", { name: "Historial" })).toHaveAttribute("aria-current", "page")
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú de usuario" }))
    expect(screen.getByRole("link", { name: "Mi cuenta" })).toHaveAttribute("href", "/account")
    expect(screen.getByRole("link", { name: "Panel del equipo" })).toHaveAttribute("href", "/panel")
    expect(screen.queryByRole("link", { name: "Ingresar" })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Crear cuenta" })).not.toBeInTheDocument()
  })

  it("el superadministrador no ve «Planes» ni «Mis pagos» en su menú", () => {
    render(<AppNavigation role="superadministrador" user={{ email: "ana@example.com" }} />)
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú de usuario" }))

    expect(screen.queryByRole("link", { name: "Planes" })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Mis pagos" })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Centro de ayuda" })).toHaveAttribute("href", "/ayuda")
  })

  it("el caficultor sí ve «Planes» y «Mis pagos» en su menú", () => {
    render(<AppNavigation role="caficultor" user={{ email: "ana@example.com" }} />)
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú de usuario" }))

    expect(screen.getByRole("link", { name: "Planes" })).toHaveAttribute("href", "/planes")
    expect(screen.getByRole("link", { name: "Mis pagos" })).toHaveAttribute("href", "/mis-pagos")
  })

  const enlacesPrincipales = () =>
    within(screen.getByRole("navigation", { name: "Navegación principal" }))
      .getAllByRole("link")
      .map((enlace) => enlace.textContent)

  it("el caficultor ve Inicio · Semáforo · Historial, en ese orden y sin el panel", () => {
    render(<AppNavigation role="caficultor" />)

    expect(enlacesPrincipales()).toEqual(["Inicio", "Semáforo", "Historial"])
    expect(screen.getByRole("link", { name: "Semáforo" })).toHaveAttribute("href", "/semaforo")
  })

  it("el superadministrador NO ve «Semáforo»: su menú sigue siendo Inicio · Historial · Panel del equipo", () => {
    render(<AppNavigation role="superadministrador" />)

    expect(enlacesPrincipales()).toEqual(["Inicio", "Historial", "Panel del equipo"])
    expect(screen.queryByRole("link", { name: "Semáforo" })).not.toBeInTheDocument()
  })

  it("marca «Semáforo» como la sección activa en /semaforo", () => {
    mocks.pathname = "/semaforo"
    render(<AppNavigation role="caficultor" />)

    expect(screen.getByRole("link", { name: "Semáforo" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Inicio" })).not.toHaveAttribute("aria-current")
    expect(screen.getByRole("link", { name: "Historial" })).not.toHaveAttribute("aria-current")
  })

  it("abre el menú con opciones de cuenta, suscripción y ayuda, y lo cierra con Escape", () => {
    render(<AppNavigation role="caficultor" user={{ email: "ana@example.com", user_metadata: { full_name: "Ana" } }} />)

    fireEvent.click(screen.getByRole("button", { name: "Abrir menú de usuario" }))

    expect(screen.getByText("ana@example.com")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Mi cuenta" })).toHaveAttribute("href", "/account")
    expect(screen.getByRole("link", { name: "Planes" })).toHaveAttribute("href", "/planes")
    expect(screen.getByRole("link", { name: "Contacto" })).toHaveAttribute("href", "/contacto")
    expect(screen.getByRole("link", { name: "Soporte" })).toHaveAttribute("href", "/soporte")
    expect(screen.getByRole("link", { name: "Centro de ayuda" })).toHaveAttribute("href", "/ayuda")

    fireEvent.keyDown(document, { key: "Escape" })
    expect(screen.queryByRole("link", { name: "Mi cuenta" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Abrir menú de usuario" })).toHaveFocus()
  })

  it("cierra el menú al hacer clic fuera", () => {
    render(<AppNavigation role="caficultor" />)

    fireEvent.click(screen.getByRole("button", { name: "Abrir menú de usuario" }))
    fireEvent.pointerDown(document.body)

    expect(screen.queryByRole("link", { name: "Mi cuenta" })).not.toBeInTheDocument()
  })

  it("cierra la sesión y redirige al login", async () => {
    render(<AppNavigation role="caficultor" />)
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú de usuario" }))
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }))

    await waitFor(() => {
      expect(mocks.signOut).toHaveBeenCalledOnce()
      expect(mocks.replace).toHaveBeenCalledWith("/login")
      expect(mocks.refresh).toHaveBeenCalledOnce()
    })
    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeEnabled()
  })

  it("al cerrar sesión limpia del dispositivo lo ya sincronizado del usuario saliente", async () => {
    render(<AppNavigation role="caficultor" user={{ id: "u1", email: "ana@example.com" }} />)
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú de usuario" }))
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }))

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/login"))
    expect(mocks.deleteSyncedForUser).toHaveBeenCalledWith("u1")
  })

  it("si la limpieza local falla, igual termina de cerrar sesión", async () => {
    mocks.deleteSyncedForUser.mockRejectedValueOnce(new Error("IndexedDB no disponible"))
    render(<AppNavigation role="caficultor" user={{ id: "u1" }} />)
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú de usuario" }))
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }))

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/login"))
  })

  it("no borra nada local si falla el cierre de sesión", async () => {
    mocks.signOut.mockResolvedValueOnce({ error: new Error("offline") })
    render(<AppNavigation role="caficultor" user={{ id: "u1" }} />)
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú de usuario" }))
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }))

    expect(await screen.findByRole("alert")).toBeInTheDocument()
    expect(mocks.deleteSyncedForUser).not.toHaveBeenCalled()
  })

  it("permite volver a intentar si falla el cierre de sesión", async () => {
    mocks.signOut.mockResolvedValueOnce({ error: new Error("offline") })
    render(<AppNavigation role="caficultor" />)
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú de usuario" }))
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo cerrar la sesión")
    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeEnabled()
  })
})
