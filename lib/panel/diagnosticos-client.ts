import type { DiagnosticoPanel } from "@/lib/panel/diagnosticos"

export type ListaDiagnosticosPanel = { items: DiagnosticoPanel[]; limit: number; truncated: boolean }

async function leerJson<T>(respuesta: Response, porDefecto: string): Promise<T> {
  const cuerpo = (await respuesta.json().catch(() => ({}))) as T & { error?: string }
  if (respuesta.status === 401) throw new Error("Inicia sesión para ver los diagnósticos.")
  if (respuesta.status === 403) throw new Error("Solo el superadministrador puede ver los diagnósticos de todos.")
  if (!respuesta.ok) throw new Error(cuerpo.error ?? porDefecto)
  return cuerpo
}

/** Lista del superadministrador: los diagnósticos más recientes de todos, con su dueño. */
export async function fetchDiagnosticosPanel(): Promise<ListaDiagnosticosPanel> {
  const respuesta = await fetch("/api/panel/diagnosticos", { credentials: "same-origin", cache: "no-store" })
  const cuerpo = await leerJson<Partial<ListaDiagnosticosPanel>>(respuesta, "No pudimos cargar los diagnósticos.")
  return { items: cuerpo.items ?? [], limit: cuerpo.limit ?? 0, truncated: cuerpo.truncated ?? false }
}

/** Un diagnóstico con su dueño (solo superadministrador). `null` si no existe. */
export async function fetchDiagnosticoPanel(id: string): Promise<DiagnosticoPanel | null> {
  const respuesta = await fetch(`/api/panel/diagnosticos/${encodeURIComponent(id)}`, { credentials: "same-origin", cache: "no-store" })
  if (respuesta.status === 404) return null
  const cuerpo = await leerJson<{ item?: DiagnosticoPanel }>(respuesta, "No pudimos cargar este diagnóstico.")
  return cuerpo.item ?? null
}
