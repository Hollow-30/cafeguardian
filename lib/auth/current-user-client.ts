import { createClient } from "@/lib/supabase/client"

/**
 * Id del usuario con sesión en este navegador, leído de la sesión local (funciona sin conexión).
 * Solo sirve para separar los registros locales por usuario, no como control de acceso.
 */
export async function getCurrentUserId(): Promise<string | null> {
  try {
    const { data } = await createClient().auth.getSession()
    return data.session?.user.id ?? null
  } catch {
    return null
  }
}
