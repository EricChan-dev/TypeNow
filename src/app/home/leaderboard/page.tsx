import { redirect } from "next/navigation"
import { getCurrentUser } from "@/lib/auth/user"
import { LeaderboardClient } from "@/components/home/LeaderboardClient"

export default async function LeaderboardPage() {
  const user = await getCurrentUser()
  if (!user) redirect("/login")

  return <LeaderboardClient />
}
