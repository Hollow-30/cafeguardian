import { HistoryList } from "@/components/history-list"
import { canAccessPanel, resolveRole } from "@/lib/auth/roles"
import { getAuthUser } from "@/lib/auth/session"

export default async function HistoryPage() {
  const user = await getAuthUser()
  return <HistoryList isAdmin={user ? canAccessPanel(resolveRole(user)) : false} />
}
