import { Suspense } from "react"
import Image from "next/image"
import { headers } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"
import { LoginForm } from "@/components/auth/LoginForm"
import { LoginBanner } from "@/components/auth/LoginBanner"
import { LoginMascots } from "@/components/auth/LoginMascots"
import { LoginMotionShell } from "@/components/auth/LoginMotionShell"
import { LoginSupportLinks } from "@/components/auth/LoginSupportLinks"
import { BRAND } from "@/lib/brand"
import { getUser } from "@/app/actions/auth"
import { isDevBypassSession } from "@/lib/auth/session"
import { bindGatePath, needsPhoneBinding, safeNextPath } from "@/lib/phone-gate"
import { ICP_BEIAN } from "@/lib/site"

/**
 * 登录页。
 *
 * 版面 按验收要求改造（用户 m01483：「登录页也改造一下，
 * 尽量保持一致，主要是样式，业务逻辑保留我们的」）。样式全部在 ./login.css，
 * 作用域是 `.login-ref`，不污染站内其它页面。
 *
 * 品牌相关的位置换成我们的：h3 的锁定标、页脚的版权行与备案号。其余文案与
 * 版式按验收版式 1:1 保留 —— 这与落地页的处理一致，代码注释里记下这个约定，避免以后
 * 有人把「像玩游戏一样组装句子」这类句子当成笔误而"修正"掉。
 *
 * 左栏轮播在 LoginBanner 里（客户端组件，3s 自动切换）。
 */

/**
 * 触屏主设备判定（服务端）。
 *
 * 放在这里而不是客户端 effect 里，是为了**首帧就定死登录方式**：
 * 以前 LoginForm 先按 phone 渲染、挂载后再 matchMedia 切成微信，桌面用户会看到
 * 「先只有验证码表单，然后才冒出微信 tab」的闪烁；微信内置浏览器里更糟 ——
 * 中间那一帧会把二维码面板挂上去，它的自动 OAuth 立刻把人再踢出去，
 * 表现就是「登录页一直在刷新」。
 */
function isTouchPrimaryUserAgent(ua: string): boolean {
  // iPad 的新 UA 伪装成 Macintosh，用 maxTouchPoints 在客户端也判不到（SSR），
  // 这里按常见移动端标识兜底；桌面微信（Windows/Mac）不含这些标识，仍走微信 tab。
  return /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|OpenHarmony/i.test(ua)
}

/**
 * 微信内置浏览器判定（服务端）。
 *
 * 用户 m03849 第二条：「微信内打开的话可以微信登录，微信自动登录后也要填手机号
 * 作为硬闸」。此前 `touchOnly` 一视同仁地把所有手机都当成"只有验证码一条路"，
 * 于是在微信里打开也只能收短信 —— 而微信内恰恰**不需要扫码**：公众号 OAuth
 * 一跳就回来了，比收验证码快得多。所以两个判定必须拆开：
 *
 *   · 微信内置浏览器 → 微信 tab + 自动 OAuth（不用扫码，一跳即回）
 *   · 其它手机/平板    → 只有验证码登录（扫码在手机上反而更麻烦）
 *
 * 判据就是 MicroMessenger，与 lib/device 的 isWechatBrowser() 同一份正则
 * （那份是运行时的，服务端这里必须先按 UA 定死首帧）。
 */
function isWechatInApp(ua: string): boolean {
  return /MicroMessenger/i.test(ua)
}

/** 已登录 → 返回用户；未登录或探测失败 → null。 */
async function currentUserOrNull() {
  try {
    return await getUser()
  } catch {
    // 会话探测失败（如 DB 不可用）：按未登录处理，正常渲染登录页。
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
  /**
   * 触屏"只有验证码一条路"的设备。
   *
   * 微信内置浏览器被**排除在外**（用户 m03849）：那里微信 OAuth 一跳即回，
   * 比收短信快，且不需要扫码。排除之后微信内会渲染微信 tab 并自动 OAuth。
   */
  const touchOnly = !wechatInApp && isTouchPrimaryUserAgent(ua)

  // 遗留绑定链接：2026-10-26 之前发出去的 /login?bind=1 仍在流传。绑定现在由
  // 独立的 /bind-phone 页承担（服务端硬闸），这里把它们转过去，不再让登录页
  // 兼任绑定表单 —— 否则「扫码成功却看到又一张登录表单」的老问题会回来。
  if (bind === "1") redirect(bindGatePath(safeNextPath(rawNext)))

  const user = await currentUserOrNull()
  if (user) {
    const devBypass = await isDevBypassSession()
    // 已登录但没手机号 → 硬闸送去绑定页（页面第一屏写「微信登录成功」）。
    // 绝不能像 2026-10-24 那样把人丢回登录表单：生产数据里用户会在那一步
    // 改用手机号重新注册，一次扫码产出两个账号。
    if (needsPhoneBinding({ phone: user.phone, devBypass })) {
      redirect(bindGatePath(safeNextPath(rawNext)))
    }
    redirect("/home")
  }

  /**
   * 首帧的登录方式。
   *
   * 微信内默认微信（自动 OAuth）；但**带 error 参数时退回验证码**：
   * 微信面板一激活就自动跳授权，若回调又带 error 回到本页，会形成
   * 「跳走 → 回来 → 再跳走」的死循环。用户此时需要的是另一条路。
   */
  const initialTab: "wechat" | "phone" =
    wechatInApp && !error ? "wechat" : touchOnly ? "phone" : "wechat"

  return (
    <LoginMotionShell>
      <div className="login-ref">
        {/* 左：紫色舞台 —— 品牌标 / 轮播文案 / 会追鼠标的小人 / 法务链接 */}
        <section className="login-ref__stage">
          <div className="login-ref__brand">
            <span className="login-ref__logo">
              {/* public/brand/icon.png 是 60×40 的横版图，属性比必须等于实际比，
                  否则 next/image 会按 1:1 预留盒子、图被压扁。 */}
              <Image src="/brand/icon.png" alt="" aria-hidden width={60} height={40} />
            </span>
            <span className="font-brand">{BRAND.lockup}</span>
          </div>

          <LoginBanner />
          <LoginMascots />

          <div className="login-ref__legal">
            <Link href="/privacy">隐私政策</Link>
            <span aria-hidden="true">·</span>
            <Link href="/terms">服务条款</Link>
            <div className="loginBottom">
              © 2026 <span className="font-brand">{BRAND.lockup}</span> &nbsp;·&nbsp;
              {ICP_BEIAN && (
                <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">
                  {ICP_BEIAN}
                </a>
              )}
            </div>
          </div>
        </section>

        {/* 右：白底表单列（固定 420，垂直居中） */}
        <section className="login-ref__panel">
          <div className="main_box login-ref__form-card">
            <div className="login-ref__intro">
              <h1>登录您的账号</h1>
              <p>请输入手机号和验证码</p>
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
              {/* 「帮助中心 / 关于我们」不再是跳转链接 —— 用户要求点击后就地
                  展示公众号/客服二维码（见 LoginSupportLinks 顶部注释）。 */}
              <LoginSupportLinks />
            </div>
          </div>
        </section>
      </div>
    </LoginMotionShell>
  )
}
