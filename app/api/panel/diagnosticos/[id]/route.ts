import { NextResponse } from "next/server"
import { authorizePanelAccess } from "@/lib/auth/panel-access"
import { getAuthUser } from "@/lib/auth/session"
import { getDiagnosticoPanel } from "@/lib/panel/data"

export const runtime = "nodejs"

type Params = { params: Promise<{ id: string }> }

// Los 5xx no devuelven el texto crudo del error (puede traer nombres de variables de entorno).
const ERROR_LEER = "No pudimos cargar este diagnóstico. Intenta de nuevo en unos minutos."

/** Un diagnóstico con su dueño, su plan y su nota. Solo superadministrador. */
export async function GET(_request: Request, { params }: Params) {
  const user = await getAuthUser()
  const access = authorizePanelAccess(user)
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }

  const { id } = await params
  try {
    const item = await getDiagnosticoPanel(user, id)
    if (!item) return NextResponse.json({ error: "Registro no encontrado." }, { status: 404 })
    return NextResponse.json({ item })
  } catch (error) {
    console.error("[api/panel/diagnosticos/:id] No se pudo leer el diagnóstico.", error)
    return NextResponse.json({ error: ERROR_LEER }, { status: 500 })
  }
}
