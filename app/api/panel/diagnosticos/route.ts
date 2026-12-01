import { NextResponse } from "next/server"
import { authorizePanelAccess } from "@/lib/auth/panel-access"
import { getAuthUser } from "@/lib/auth/session"
import { listDiagnosticosPanel } from "@/lib/panel/data"

export const runtime = "nodejs"

// Los 5xx no devuelven el texto crudo del error (puede traer nombres de variables de entorno).
const ERROR_LISTAR = "No pudimos cargar los diagnósticos. Intenta de nuevo en unos minutos."

/** Diagnósticos de todos los caficultores con su dueño. Solo superadministrador. */
export async function GET() {
  const user = await getAuthUser()
  const access = authorizePanelAccess(user)
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }

  try {
    return NextResponse.json(await listDiagnosticosPanel(user))
  } catch (error) {
    console.error("[api/panel/diagnosticos] No se pudo listar los diagnósticos.", error)
    return NextResponse.json({ error: ERROR_LISTAR }, { status: 500 })
  }
}
