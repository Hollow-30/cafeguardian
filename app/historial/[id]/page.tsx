import { DiagnosisDetail } from "@/components/diagnosis-detail"
import { canAccessPanel, resolveRole } from "@/lib/auth/roles"
import { getAuthUser } from "@/lib/auth/session"

export default async function DiagnosisDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await getAuthUser()
  return <DiagnosisDetail id={id} isAdmin={user ? canAccessPanel(resolveRole(user)) : false} />
}
