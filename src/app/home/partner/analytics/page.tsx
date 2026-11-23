import Link from "next/link"
import { redirect } from "next/navigation"
import { eq } from "drizzle-orm"
import { ArrowLeft } from "lucide-react"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { PartnerAnalyticsView } from "@/components/home/partner-analytics/PartnerAnalyticsView"

export default async function PartnerAnalyticsPage() {
  const session = await getSession()
  if (!session) redirect("/login")
  if (!db) redirect("/home/partner")
  const [user] = await db.select({ isPartner: users.isPartner }).from(users).where(eq(users.id, session.userId)).limit(1)
  if (!user?.isPartner) redirect("/home/partner")

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-3 py-5 text-foreground sm:px-6 sm:py-8">
      <header className="space-y-4">
        <Link href="/home/partner" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft aria-hidden="true" className="h-4 w-4" />返回推广中心</Link>
        <div><p className="text-xs text-muted-foreground">推广中心</p><h1 className="mt-1 text-2xl font-semibold">数据分析</h1></div>
      </header>
      <PartnerAnalyticsView />
    </div>
  )
}
