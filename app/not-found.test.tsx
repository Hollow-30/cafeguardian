// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import NotFound from "./not-found"

afterEach(cleanup)

describe("página 404", () => {
  it("muestra la marca, un mensaje corto y el botón para volver al inicio", () => {
    render(<NotFound />)

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("No encontramos esta página")
    expect(screen.getByRole("link", { name: "Café Guardián, inicio" })).toHaveAttribute("href", "/")
    expect(screen.getByRole("link", { name: "Volver al inicio" })).toHaveAttribute("href", "/")
  })
})
