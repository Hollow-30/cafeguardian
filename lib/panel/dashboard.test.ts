import { describe, expect, it } from "vitest"
import {
  activos7Dias,
  contarPlanes,
  estadoProcesoSemaforo,
  fotosHoyLima,
  formatearDecimal,
  ingresoDelMes,
  parsePeriodo,
  proximaCorrida,
  resultadoDeFoto,
  resultadosDelPeriodo,
  serieFotosPorDia,
  vencenPronto,
  type DiaSerie,
  type FotoPanel,
  type RiesgoPanel,
} from "./dashboard"
import type { PanelUsuario } from "./users"

// 1 dic 2026, 10:00 a. m. en Lima (15:00 UTC).
const AHORA = new Date("2026-12-01T15:00:00.000Z")

function usuario(id: string, extra: Partial<PanelUsuario> = {}): PanelUsuario {
  return {
    id,
    full_name: `Usuario ${id}`,
    email: `${id}@example.com`,
    rol: "caficultor",
    plan_codigo: null,
    plan_nombre: null,
    suscripcion_estado: null,
    termina_en: null,
    fotos_count: 0,
    ...extra,
  }
}

const prueba = (id: string, termina_en = "2026-12-20") =>
  usuario(id, { plan_codigo: "prueba_30", plan_nombre: "Plan de prueba 30 días", suscripcion_estado: "activa", termina_en })
const premium = (id: string, termina_en = "2027-01-15") =>
  usuario(id, { plan_codigo: "premium_mensual", plan_nombre: "Premium mensual", suscripcion_estado: "activa", termina_en })

const foto = (created_at: string, profile_id = "a", resultado_etiqueta: string | null = "healthy", confianza: number | null = 0.9): FotoPanel => ({
  created_at,
  profile_id,
  resultado_etiqueta,
  confianza,
})

describe("parsePeriodo", () => {
  it("acepta 7, 14 y 30", () => {
    expect(parsePeriodo("7")).toBe(7)
    expect(parsePeriodo("14")).toBe(14)
    expect(parsePeriodo(["30", "7"])).toBe(30)
  })

  it.each(["abc", "0", "90", "", "-7", "14.5", undefined])("un valor inválido (%j) da 14", (valor) => {
    expect(parsePeriodo(valor)).toBe(14)
  })
})

describe("contarPlanes", () => {
  it("separa prueba 30 días, Premium y Gratis, solo entre caficultores", () => {
    const users = [
      prueba("a"),
      prueba("b"),
      premium("c"),
      usuario("d"),
      usuario("e", { plan_codigo: "premium_mensual", suscripcion_estado: "vencida" }),
      usuario("admin", { rol: "superadministrador", plan_codigo: "premium_mensual", suscripcion_estado: "activa" }),
    ]
    expect(contarPlanes(users)).toEqual({ caficultores: 5, prueba: 2, premium: 1, gratis: 2 })
  })
})

describe("Fotos hoy en hora de Lima", () => {
  it("una foto a las 11 p. m. de ayer (Lima) no cuenta; una a la 1 a. m. de hoy (Lima) sí", () => {
    const fotos = [
      foto("2026-12-01T04:00:00.000Z"), // 30 nov, 11:00 p. m. en Lima (ya es 1 dic en UTC)
      foto("2026-12-01T06:00:00.000Z"), // 1 dic, 1:00 a. m. en Lima
    ]
    expect(fotosHoyLima(fotos, AHORA)).toBe(1)
  })
})

describe("activos7Dias", () => {
  it("cuenta caficultores distintos con fotos en los últimos 7 días de Lima", () => {
    const users = [usuario("a"), usuario("b"), usuario("c"), usuario("admin", { rol: "superadministrador" })]
    const fotos = [
      foto("2026-12-01T14:00:00.000Z", "a"),
      foto("2026-11-30T14:00:00.000Z", "a"),
      foto("2026-11-25T14:00:00.000Z", "b"), // hace 6 días: cuenta
      foto("2026-11-23T14:00:00.000Z", "c"), // hace 8 días: no cuenta
      foto("2026-12-01T14:00:00.000Z", "admin"), // no es caficultor
    ]
    expect(activos7Dias(fotos, users, AHORA)).toEqual({ activos: 2, total: 3 })
  })
})

describe("serieFotosPorDia", () => {
  it("incluye los días sin fotos y clasifica por resultado", () => {
    const fotos = [
      foto("2026-12-01T14:00:00.000Z", "a", "rust", 0.95),
      foto("2026-12-01T15:00:00.000Z", "a", "rust", 0.3), // baja confianza = no concluyente
      foto("2026-11-28T14:00:00.000Z", "a", "healthy", 0.9),
      foto("2026-11-01T14:00:00.000Z", "a", "healthy", 0.9), // fuera del periodo
    ]
    const serie = serieFotosPorDia(fotos, 7, AHORA)

    expect(serie.map((dia) => dia.fecha)).toEqual([
      "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01",
    ])
    expect(serie.filter((dia) => dia.total === 0)).toHaveLength(5)
    expect(serie.at(-1)).toEqual({ fecha: "2026-12-01", rust: 1, inconclusive: 1, healthy: 0, total: 2 })
    expect(serie[3]).toMatchObject({ healthy: 1, total: 1 })
  })

  it("usa el mismo resultado que vio el caficultor", () => {
    expect(resultadoDeFoto({ resultado_etiqueta: "rust", confianza: "0.9886" })).toBe("rust")
    expect(resultadoDeFoto({ resultado_etiqueta: "rust", confianza: 0.4 })).toBe("inconclusive")
    expect(resultadoDeFoto({ resultado_etiqueta: null, confianza: null })).toBe("inconclusive")
  })

  it("formatea el promedio con coma decimal", () => {
    expect(formatearDecimal(48 / 14)).toBe("3,4")
  })
})

describe("resultadosDelPeriodo", () => {
  const dia = (rust: number, inconclusive: number, healthy: number): DiaSerie => ({
    fecha: "2026-12-01",
    rust,
    inconclusive,
    healthy,
    total: rust + inconclusive + healthy,
  })

  it.each([
    [[dia(17, 6, 25)]],
    [[dia(1, 1, 1)]],
    [[dia(2, 1, 0), dia(0, 0, 4)]],
  ])("los porcentajes suman 100", (serie) => {
    const resultados = resultadosDelPeriodo(serie)
    expect(resultados.reduce((suma, item) => suma + item.porcentaje, 0)).toBe(100)
  })

  it("sin fotos todo queda en 0", () => {
    expect(resultadosDelPeriodo([dia(0, 0, 0)]).map((item) => item.porcentaje)).toEqual([0, 0, 0])
  })

  it("redondea 17/6/25 como 35/13/52", () => {
    expect(resultadosDelPeriodo([dia(17, 6, 25)]).map((item) => item.porcentaje)).toEqual([35, 13, 52])
  })
})

describe("vencenPronto", () => {
  it("ordena por fecha, respeta la ventana de 14 días y el tope de 5", () => {
    const users = [
      prueba("p1", "2026-12-10"),
      premium("p2", "2026-12-03"),
      prueba("p3", "2026-12-15"), // día 14: entra
      prueba("p4", "2026-12-16"), // día 15: fuera
      prueba("p5", "2026-12-01"), // hoy: entra
      prueba("p6", "2026-12-05"),
      prueba("p7", "2026-12-06"),
      usuario("vencido", { plan_codigo: "prueba_30", suscripcion_estado: "vencida", termina_en: "2026-12-04" }),
      usuario("admin", { rol: "superadministrador", plan_codigo: "prueba_30", suscripcion_estado: "activa", termina_en: "2026-12-02" }),
    ]
    const lista = vencenPronto(users, AHORA)

    expect(lista.map((item) => item.id)).toEqual(["p5", "p2", "p6", "p7", "p1"])
    expect(lista[1]).toMatchObject({ plan: "Premium", terminaEn: "2026-12-03" })
    expect(vencenPronto(users, AHORA, 14, 10).map((item) => item.id)).toContain("p3")
    expect(vencenPronto(users, AHORA, 14, 10).map((item) => item.id)).not.toContain("p4")
  })
})

describe("ingresoDelMes", () => {
  it("suma solo los aprobados del mes en hora de Lima", () => {
    const pagos = [
      { monto: "12.00", estado: "aprobado", revisado_en: "2026-12-01T06:00:00.000Z" }, // 1 dic Lima
      { monto: 12, estado: "aprobado", revisado_en: "2026-12-01T04:00:00.000Z" }, // 30 nov Lima
      { monto: 12, estado: "en_revision", revisado_en: null },
      { monto: 120, estado: "rechazado", revisado_en: "2026-12-01T10:00:00.000Z" },
    ]
    expect(ingresoDelMes(pagos, AHORA)).toBe(12)
  })

  it("sin pagos aprobados devuelve null (no se muestra)", () => {
    expect(ingresoDelMes([{ monto: 12, estado: "en_revision", revisado_en: null }], AHORA)).toBeNull()
  })
})

describe("estadoProcesoSemaforo", () => {
  const zonas = [
    { id: "z1", nombre: "Saposoa" },
    { id: "z2", nombre: "Alto Saposoa" },
    { id: "z3", nombre: "Bajo Saposoa" },
  ]
  const riesgo = (zona_clima_id: string, fecha: string): RiesgoPanel => ({
    zona_clima_id,
    fecha,
    nivel: "poco_favorable",
    motivo: "Mucha lluvia",
    calculado_en: `${fecha}T11:05:00.000Z`,
  })
  const corridaOk = { inicio: "2026-12-01T11:00:00.000Z", fin: "2026-12-01T11:01:00.000Z", estado: "ok" }

  it("todas las zonas con dato de hoy = todo al día, sin alerta", () => {
    const estado = estadoProcesoSemaforo({
      zonas,
      riesgos: zonas.map((zona) => riesgo(zona.id, "2026-12-01")),
      ultimaCorrida: corridaOk,
      ahora: AHORA,
    })
    expect(estado).toMatchObject({ total: 3, calculadas: 3, faltantes: [], fechaDato: "2026-12-01", alerta: null })
    expect(estado.corrida).toEqual({ tipo: "cron", inicio: corridaOk.inicio, estado: "ok" })
  })

  it("si faltan zonas, la alerta dice cuántas y cuáles", () => {
    const estado = estadoProcesoSemaforo({
      zonas,
      riesgos: [riesgo("z1", "2026-12-01"), riesgo("z2", "2026-11-28")],
      ultimaCorrida: corridaOk,
      ahora: AHORA,
    })
    expect(estado.calculadas).toBe(1)
    expect(estado.faltantes).toEqual(["Alto Saposoa", "Bajo Saposoa"])
    expect(estado.alerta).toEqual({
      tono: "amarillo",
      motivos: ["Faltan 2 zonas: Alto Saposoa, Bajo Saposoa. Los caficultores de esas zonas verán el dato anterior."],
    })
    expect(estado.filas[1]).toMatchObject({ nivel: "poco_favorable", fecha: "2026-11-28", alDia: false })
    expect(estado.filas[2]).toMatchObject({ nivel: null, fecha: null, alDia: false })
  })

  it("antes de las 12:00 de Lima vale el dato de ayer; desde las 12:00 ya no", () => {
    const riesgos = zonas.map((zona) => riesgo(zona.id, "2026-11-30"))
    const once = estadoProcesoSemaforo({ zonas, riesgos, ultimaCorrida: null, ahora: new Date("2026-12-01T16:00:00.000Z") })
    const doce = estadoProcesoSemaforo({ zonas, riesgos, ultimaCorrida: null, ahora: new Date("2026-12-01T17:00:00.000Z") })

    expect(once.calculadas).toBe(3)
    expect(doce.calculadas).toBe(0)
    expect(doce.alerta?.motivos[0]).toMatch(/^Faltan 3 zonas/)
  })

  it("corrida parcial = alerta amarilla; error = roja; ambas razones en una sola alerta", () => {
    const riesgos = [riesgo("z1", "2026-12-01"), riesgo("z2", "2026-12-01")]
    const parcial = estadoProcesoSemaforo({ zonas, riesgos, ultimaCorrida: { ...corridaOk, estado: "parcial" }, ahora: AHORA })
    const error = estadoProcesoSemaforo({ zonas: zonas.slice(0, 2), riesgos, ultimaCorrida: { ...corridaOk, estado: "error" }, ahora: AHORA })
    const enCurso = estadoProcesoSemaforo({ zonas: zonas.slice(0, 2), riesgos, ultimaCorrida: { ...corridaOk, estado: "en_curso" }, ahora: AHORA })

    expect(parcial.alerta?.tono).toBe("amarillo")
    expect(parcial.alerta?.motivos).toEqual([
      "La última corrida terminó con zonas sin calcular.",
      "Falta 1 zona: Bajo Saposoa. Los caficultores de esas zonas verán el dato anterior.",
    ])
    expect(error.alerta).toEqual({ tono: "rojo", motivos: ["La última corrida falló."] })
    expect(enCurso.alerta).toBeNull()
  })

  it("sin cron_runs usa el último dato de riesgo_diario como respaldo", () => {
    const estado = estadoProcesoSemaforo({ zonas, riesgos: [riesgo("z1", "2026-11-29")], ultimaCorrida: null, ahora: AHORA })
    expect(estado.corrida).toEqual({ tipo: "ultimo_dato", fecha: "2026-11-29" })
  })

  it("la próxima corrida es hoy antes de las 6:00 de Lima y mañana después", () => {
    expect(proximaCorrida(new Date("2026-12-01T10:00:00.000Z"))).toBe("2026-12-01") // 5:00 a. m. Lima
    expect(proximaCorrida(AHORA)).toBe("2026-12-02")
  })
})
