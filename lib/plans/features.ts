import { pricingContent, type PlanComparisonRow } from "@/content/pricing"
import type { PlanId } from "@/lib/plans"

/**
 * ¿El plan incluye las notas? Se lee de la misma tabla de planes que ve el usuario
 * (fila "notes"), así el criterio vive en un solo lugar. La prueba de 30 días llega
 * como plan "premium", por eso también las incluye.
 */
export function planIncludesNotes(plan: PlanId): boolean {
  const row = (pricingContent.comparison as readonly PlanComparisonRow[]).find((item) => item.key === "notes")
  return row ? row[plan] !== "excluded" : false
}
