import { redirect } from "next/navigation"
import { getUser, isDbConfigured } from "@/app/actions/auth"
import { isDevBypassSession } from "@/lib/auth/session"
import { needsPhoneBinding, safeNextPath } from "@/lib/phone-gate"
import { BindPhoneForm } from "./BindPhoneForm"

/**
 * 绑定手机号（**硬闸**，2026-11 用户决定）。
 *
 * ── 这一页为什么存在 ────────────────────────────────────────────────────────
 * 微信登录拿不到手机号，而手机号是唯一能把「微信注册的号」与「手机号注册的号」
 * 认成同一个人的凭据。不拦的话同一个人会有两个账号、各带一半学习记录，
 * 而系统没有自助合并能力（32 张表按 user_id 挂载，见
 * docs/account-identity-merge-analysis.md）。
 *
 * ── 为什么不是登录页、也不是弹窗 ────────────────────────────────────────────
 * · 登录页（2026-10-24 那版）：扫码成功后把人丢回登录页，用户看到又一张手机号
 *   表单，没有"已经登上"的确定感 → 1~4 分钟内改用手机号重新注册，
 *   一次扫码产出两个账号（9eec663a→6b07d5f7、d7447ecb→b19074cc）；
 * · 弹窗（2026-10-26 那版）：拦不住 —— /home 内容照样进响应，关掉遮罩就能用；
 * · 独立页：服务端 redirect 真拦得住，第一屏就能写「微信登录成功」，
 *   把当年失败的那个条件单独修掉。
 *
 * ── 服务端守卫 ──────────────────────────────────────────────────────────────
 * 三种情况在这里分流，页面永远不会渲染出"没登录也能填"的假表单：
 *   1. 没登录 → 回登录页，并把本页地址作为 redirect 带上；
 *   2. 已有手机号 → 直接放行到 next（用户手输 /bind-phone 不该被拦）；
 *   3. 其余 → 渲染绑定表单。
 * 这一层不能省：客户端路由跳转可以被绕过，服务端判定才是闸。
 */
export default async function BindPhonePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const rawNext = typeof params.next === "string" ? params.next : null
  // next 是用户可控输入，必须收敛成站内路径（否则就是开放重定向）
  const next = safeNextPath(rawNext)

  if (!(await isDbConfigured())) redirect("/login")
  const user = await getUser()
  if (!user) {
    const back =
      next === "/home" ? "/bind-phone" : `/bind-phone?next=${encodeURIComponent(next)}`
    redirect(`/login?redirect=${encodeURIComponent(back)}`)
  }

  const devBypass = await isDevBypassSession()
  if (!needsPhoneBinding({ phone: user.phone, devBypass })) redirect(next)

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#f8fafc] px-5 py-10">
      <BindPhoneForm next={next} />
      <div className="mt-8 text-center text-[11px] leading-5 text-slate-400">
        手机号仅用于账号登录与找回，不会出现在公开页面。
        <br />
        未成年人须由监护人代为注册并同意《儿童隐私保护政策》。
      </div>
    </div>
  )
}
