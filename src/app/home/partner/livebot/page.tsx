import { redirect } from "next/navigation"
import Link from "next/link"
import { eq } from "drizzle-orm"
import { ArrowLeft } from "lucide-react"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import PartnerGate from "../PartnerGate"
import { LivebotConsole } from "./LivebotConsole"

export default async function PartnerLivebotPage() {
  const session = await getSession()
  if (!session) redirect("/login")

  let isPartner = false
  if (db) {
    const [user] = await db
      .select({ isPartner: users.isPartner })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1)
    isPartner = !!user?.isPartner
  }

  if (!isPartner) {
    return <PartnerGate />
  }

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 py-6 max-sm:px-3">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/home/partner"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          返回推广中心
        </Link>
        <span className="text-xs text-slate-400">
          建议用法：手机 4G 开播主号 · 电脑用老抖音号扫码助播
        </span>
      </div>
      <LivebotConsole />
    </div>
  )
}
