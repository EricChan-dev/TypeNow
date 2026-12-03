import { Suspense } from "react"
import Image from "next/image"
import Link from "next/link"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { LoginForm } from "@/components/auth/LoginForm"
import { LoginBanner } from "@/components/auth/LoginBanner"
import { LoginMotionShell } from "@/components/auth/LoginMotionShell"
import { LoginSupportLinks } from "@/components/auth/LoginSupportLinks"
import { BRAND } from "@/lib/brand"
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"
import { getUser } from "@/app/actions/auth"
import { isDevBypassSession } from "@/lib/auth/session"
import { bindGatePath, needsPhoneBinding, safeNextPath } from "@/lib/phone-gate"

/**
 * 登录页。
 *
 * 2026-12 升级：
 * - 左栏升级为「五大核心练习模式 · 实时微缩动态展台」（LoginBanner → PracticeModeShowcase）
 *   + 小咪伴学品牌元素 + 新纯矢量 BrandLogo；
 * - 手机竖屏（≤767px）采用「上紧凑动态舞台 + 下圆角白底表单卡」布局，兼顾首屏效率与吸引力；
 * - 100% 保留原有登录认证逻辑（微信扫码 / 微信内自动 OAuth / 手机号密码与短信 / 滑块图形验证码）。
 */

function isTouchPrimaryUserAgent(ua: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|OpenHarmony/i.test(ua)
}

function isWechatInApp(ua: string): boolean {
  return /MicroMessenger/i.test(ua)
}

async function currentUserOrNull() {
  try {
    return await getUser()
  } catch {
    return null
  }
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ bind?: string; next?: string; error?: string }>
}) {
  const { bind, next: rawNext, error } = await searchParams
  const ua = (await headers()).get("user-agent") ?? ""
  const wechatInApp = isWechatInApp(ua)
  const touchOnly = !wechatInApp && isTouchPrimaryUserAgent(ua)

  if (bind === "1") redirect(bindGatePath(safeNextPath(rawNext)))

  const user = await currentUserOrNull()
  if (user) {
    const devBypass = await isDevBypassSession()
    if (needsPhoneBinding({ phone: user.phone, devBypass })) {
      redirect(bindGatePath(safeNextPath(rawNext)))
    }
    redirect("/home")
  }

  const initialTab: "wechat" | "phone" =
    wechatInApp ? (error ? "phone" : "wechat") : touchOnly ? "phone" : "wechat"

  return (
    <LoginMotionShell>
      <div className="login-ref">
        {/* 左侧桌面舞台 */}
        <section className="login-ref__stage">
          <div className="login-ref__stage-head">
            <Link href="/" className="login-ref__brand" aria-label={`${BRAND.nameZh} 首页`}>
              <span className="login-ref__logo">
                <Image src="/brand/icon.png" alt="" aria-hidden width={60} height={40} />
              </span>
              <span className="font-brand">{BRAND.lockup}</span>
            </Link>
            <Link href="/" className="login-ref__mobile-back">
              返回首页 →
            </Link>
          </div>

          <LoginBanner />
        </section>

        {/* 右侧登录表单列 */}
        <section className="login-ref__panel">
          <div className="main_box login-ref__form-card">
            <Link href="/" className="login-ref__mobile-logo" aria-label={`${BRAND.nameZh} 首页`}>
              <Image src="/brand/icon.png" alt="" aria-hidden width={54} height={36} />
              <span className="font-brand">{BRAND.lockup}</span>
            </Link>

            <div className="login-ref__intro">
              <span className="login-ref__benefit-pill">
                🐾 登录后自动同步进度 · 每天免费畅练 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟
              </span>
              <h1>登录您的账号</h1>
              <p>
                {touchOnly || (wechatInApp && error)
                  ? "输入手机号即可快速登录，未注册手机号将自动创建学习档案"
                  : wechatInApp
                    ? "使用微信一键登录，或切换手机号登录"
                    : "微信扫码关注公众号即刻开练，也支持手机号密码或验证码登录"}
              </p>
            </div>

            <Suspense
              fallback={
                <div className="loginContent">
                  <div className="content on">
                    <p className="support-tip">加载中…</p>
                  </div>
                </div>
              }
            >
              <LoginForm
                initialTab={initialTab}
                touchOnly={touchOnly}
                autoWechatOAuth={wechatInApp && !error}
              />
            </Suspense>

            <div className="logincopyright">
              <label>
                © 2026 <span className="font-brand">{BRAND.lockup}</span>
              </label>
              <LoginSupportLinks />
            </div>
          </div>
        </section>
      </div>
    </LoginMotionShell>
  )
}
