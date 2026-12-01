import { describe, expect, it } from "vitest"
import { FILTROS_INICIALES, SIN_ZONA, filtrarDiagnosticos, zonasDeDiagnosticos, type DiagnosticoPanel } from "./diagnosticos"

const AHORA = new Date("2026-12-01T15:00:00.000Z") // 10:00 en Lima

const item = (id: string, extra: { createdAt?: string; resultado?: DiagnosticoPanel["resultado"]; dueno?: Partial<DiagnosticoPanel["dueno"]> } = {}): DiagnosticoPanel => ({
  id,
  createdAt: extra.createdAt ?? "2026-12-01T14:00:00.000Z",
  resultado: extra.resultado ?? "healthy",
  confianza: 90,
  lote: "",
  nota: null,
  semaforoDia: null,
  semaforoFecha: null,
  imageUrl: `/api/fotos/${id}/archivo`,
  dueno: { id: "u", nombre: "Ana Quispe", email: "ana@ejemplo.pe", plan: "gratis", planEtiqueta: "Gratis", zonaId: null, zona: null, ...extra.dueno },
})

const ids = (lista: DiagnosticoPanel[]) => lista.map((d) => d.id)

describe("filtrarDiagnosticos", () => {
  it("busca por nombre o correo sin importar tildes ni mayúsculas", () => {
    const lista = [item("a"), item("b", { dueno: { nombre: "José Ríos", email: "jose@ejemplo.pe" } })]
    expect(ids(filtrarDiagnosticos(lista, { ...FILTROS_INICIALES, busqueda: "JOSE rios" }, AHORA))).toEqual(["b"])
    expect(ids(filtrarDiagnosticos(lista, { ...FILTROS_INICIALES, busqueda: "ana@" }, AHORA))).toEqual(["a"])
  })

  it("«Hoy» usa el día de Lima: 23:00 de ayer no entra, 01:00 de hoy sí", () => {
    const lista = [
      item("ayer-23h", { createdAt: "2026-12-01T04:00:00.000Z" }),
      item("hoy-01h", { createdAt: "2026-12-01T06:00:00.000Z" }),
    ]
    expect(ids(filtrarDiagnosticos(lista, { ...FILTROS_INICIALES, fecha: "hoy" }, AHORA))).toEqual(["hoy-01h"])
  })

  it("«Últimos 7 días» incluye hoy y excluye hace 7 días", () => {
    const lista = [item("hace6", { createdAt: "2026-11-25T14:00:00.000Z" }), item("hace7", { createdAt: "2026-11-24T14:00:00.000Z" })]
    expect(ids(filtrarDiagnosticos(lista, { ...FILTROS_INICIALES, fecha: "7" }, AHORA))).toEqual(["hace6"])
  })

  it("filtra por zona del semáforo, sin zona, plan y resultado", () => {
    const lista = [
      item("a", { dueno: { zonaId: "z1", zona: "Saposoa", plan: "premium" }, resultado: "rust" }),
      item("b", { dueno: { zonaId: "z2", zona: "Alto Saposoa" } }),
      item("c"),
    ]
    expect(ids(filtrarDiagnosticos(lista, { ...FILTROS_INICIALES, zona: "z1" }, AHORA))).toEqual(["a"])
    expect(ids(filtrarDiagnosticos(lista, { ...FILTROS_INICIALES, zona: SIN_ZONA }, AHORA))).toEqual(["c"])
    expect(ids(filtrarDiagnosticos(lista, { ...FILTROS_INICIALES, plan: "premium" }, AHORA))).toEqual(["a"])
    expect(ids(filtrarDiagnosticos(lista, { ...FILTROS_INICIALES, resultado: "healthy" }, AHORA))).toEqual(["b", "c"])
    expect(zonasDeDiagnosticos(lista).map((z) => z.nombre)).toEqual(["Alto Saposoa", "Saposoa"])
  })
})
