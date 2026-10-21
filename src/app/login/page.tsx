import { Suspense } from "react"
import Image from "next/image"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { LoginForm } from "@/components/auth/LoginForm"
import { LoginBanner } from "@/components/auth/LoginBanner"
import { LoginSupportLinks } from "@/components/auth/LoginSupportLinks"
import { BRAND, brandLockupWithEn } from "@/lib/brand"
import { getUser } from "@/app/actions/auth"
import { isDevBypassSession } from "@/lib/auth/session"
import { needsPhoneBinding } from "@/lib/phone-gate"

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
 * 会话探测：返回「是否为可正常使用的已登录会话」（已登录且不需要绑手机号）。
 *
 * 注意这里**不能直接调 redirect()**：redirect 靠抛 NEXT_REDIRECT 实现跳转，
 * 一旦被本函数的 try/catch 吞掉，跳转就会静默失效（首轮探针实测踩过：
 * 已登录访问 /login 仍然 200 渲染表单）。所以这里只做判断，抛错交给页面顶层。
 */
async function hasUsableSession(): Promise<boolean> {
  try {
    const user = await getUser()
    if (!user) return false
    const mustBind = needsPhoneBinding({ phone: user.phone, devBypass: await isDevBypassSession() })
    return !mustBind
  } catch {
    // 会话探测失败（如 DB 不可用）：按未登录处理，正常渲染登录页。
    return false
  }
}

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

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ bind?: string }>
}) {
  const { bind } = await searchParams
  const ua = (await headers()).get("user-agent") ?? ""
  const touchOnly = isTouchPrimaryUserAgent(ua)
  // 触屏只有验证码一条路；桌面默认微信扫码（一扫即登录）。绑定流由 LoginForm
  // 内部强制 phone，不在这里分叉。
  const initialTab = touchOnly ? "phone" : "wechat"
  // ?bind=1 是「已登录但未绑手机号」的绑定流（home/layout.tsx 会把这类用户送到
  // /login?bind=1，见 lib/phone-gate）——放行渲染，否则两边互相弹成死循环。
  if (bind !== "1" && (await hasUsableSession())) redirect("/home")
  return (
    <div className="login-ref">
      <div className="login">
        <div className="loginMain">
          <LoginBanner />

          <div className="main_box">
 {/* 品牌锁定标。验收版式放的是一张 338×80 的整块位图（图标+品牌名
                烘焙在同一张图里），我们的图标 public/brand/icon.png 是单图形，
                所以用「图标+真实文字」，与落地页顶栏同一种处理。 */}
            <h3>
              {/* m00858：源图紧裁为横版（1.494），高 40 → 宽 60，属性比=实际比。 */}
              <Image src="/brand/icon.png" alt="" aria-hidden width={60} height={40} />
 {/* 验收版式这一块是 338×80 的整块 logo 位图 —— 图标与品牌名烘焙在同一张
                  位图里，用的就是站酷快乐体（字形 IoU 0.907，见 globals.css 的
 @font-face 注释）。所以这里排同一款字体，真实文字部分即同一观感；
                  font-brand 自带 400 字重锁定（该字体只有 Regular）。 */}
              <span className="font-brand">{BRAND.lockup}</span>
            </h3>

            <Suspense
              fallback={
                <div className="loginContent">
                  <div className="content on">
                    <p className="support-tip">加载中…</p>
                  </div>
                </div>
              }
            >
              <LoginForm initialTab={initialTab} touchOnly={touchOnly} />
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
        </div>
      </div>

      <div className="loginBottom">
        © 2026 <span className="font-brand">{brandLockupWithEn()}</span> &nbsp;·&nbsp;
        <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">
          晋ICP备2026006473号
        </a>
      </div>
    </div>
  )
}
