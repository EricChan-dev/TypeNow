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
      <div className="withdraw-dashboard__shell mx-auto px-3 pt-5 flex flex-col gap-4 sm:px-4 sm:pt-8 sm:gap-6">
        <div className="flex items-center justify-between">
          {/* 回路：入口在推广中心的可提现余额卡片，这里给一条明确返回路，
              不依赖浏览器后退（用户可能从模板消息/书签直接进来）。 */}
          <Link
            href="/home/partner"
            className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            返回推广中心
          </Link>
          {/* 步骤说明是**独立静态页**，不是弹层：它要能被收藏/转发，
              也要能在「提现被拒、想知道为什么」时单独打开。
              放右上角而不是塞进正文，是因为主流程（金额 → 提现）必须保持一屏可达。 */}
          <Link
            href="/home/partner/withdraw/guide"
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <CircleHelp className="h-4 w-4" aria-hidden="true" />
            步骤说明
          </Link>
        </div>
        <div className="text-xl font-bold sm:text-2xl">申请提现</div>
        {/*
          一段提示说清三件事：不收服务费、不是自动到账、税自己申报。
          原来是四个分句连成一整段（还带括号补充），手机上一屏字挤成一片灰、
          重点全糊在一起（用户原话：「字体都看不清，字有点多」）。
          现在拆成主句 + 两个短标签，字号也抬到 13px。
        */}
        <div className="rounded-xl border border-brand/30 bg-brand/10 px-3.5 py-3 text-[13px] leading-relaxed text-foreground">
          <div>
            <strong>0 服务费</strong>：平台不收提现手续费。佣金不会自动到账，需要你在这里申请。
          </div>
          <div className="mt-1 text-foreground/70">
            提现属于劳务报酬，个税请自行申报。
          </div>
        </div>
        <WithdrawClient />
      </div>
    </div>
  )
}
