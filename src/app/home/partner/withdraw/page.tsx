import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { redirect } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, CircleHelp } from "lucide-react"
import WithdrawClient from "./WithdrawClient"
import "./withdraw.css"
// 就地绑定弹窗里复用的是收款支付宝表单，样式与 /home/partner/alipay 同一份
import "../alipay/alipay-bind.css"

/**
 * 申请提现页（从推广中心 dashboard 拆出来的独立页面）。
 *
 * 为什么拆：提现是一个需要专注的操作流（金额、审核口径、到账状态），
 * 挤在推广中心的 stat 卡下面既容易被误触，也放不下完整的记录列表。
 * 可提现余额卡片现在可点击直达本页（PartnerDashboard）。
 *
 * 门禁与推广中心一致：未登录 → 登录页；非合伙人 → 回推广中心（那里有开通引导）。
 *
 * 样式说明：刻意**不** import `./partner-recruit.css` —— 那份样式全部挂在
 * `.home-ref-shell` 作用域下，只在推广中心路由生效；本页直接导航时拿不到它，
 * 所以全部用 Tailwind 原子类，保持视觉语言一致即可。
 */
export default async function PartnerWithdrawPage() {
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
  if (!isPartner) redirect("/home/partner")

  return (
    <div className="withdraw-dashboard min-h-full text-foreground pb-20">
      <div className="withdraw-dashboard__shell mx-auto px-3 pt-5 sm:px-4 sm:pt-8">
        {/* 顶部只留三件事：回路、页名、「0 手续费」这一个卖点。
            原来的四行说明文字（服务费/不自动到账/个税）已下沉到卡片与按钮下方，
            手机上第一屏不必再读一整段灰字。 */}
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {/* 回路：入口在推广中心的可提现余额卡片，不依赖浏览器后退 */}
            <Link
              href="/home/partner"
              aria-label="返回推广中心"
              className="grid h-9 w-9 place-items-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
            <h1 className="text-lg font-bold sm:text-xl">提现</h1>
          </div>
          <div className="flex items-center gap-2">
            {/* 步骤说明是独立静态页：能被收藏/转发，也要在「提现被拒想知道为什么」时单独打开 */}
            <Link
              href="/home/partner/withdraw/guide"
              className="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <CircleHelp className="h-4 w-4" aria-hidden="true" />
              步骤说明
            </Link>
            <span
              title="平台不收提现手续费；佣金不会自动到账，需要你在这里申请。提现属于劳务报酬，个税请自行申报。"
              className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700"
            >
              0 手续费
            </span>
          </div>
        </div>
        <WithdrawClient />
      </div>
    </div>
  )
}
