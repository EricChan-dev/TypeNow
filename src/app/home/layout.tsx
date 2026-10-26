// 首页改版样式（对齐验收版式）。沿用登录页的先例（app/login/layout.tsx
// 导入 ./login.css）：全部规则挂在 `.home-ref` / `.home-ref-shell` 作用域下，
// 所以放在 /home 的 layout 里不会波及站内其它页面，也不需要额外包一层组件。
//
// 两个文件分工：
// · home-ref.css —— 内容区（`.home-ref` 作用域），对应 .bgwhite / .col3 等区块
// · home-shell.css —— 外框骨架（`.home-ref-shell` 作用域），对应
//                       .container-fuild / .sidebar-wrapper / .main-wrapper / .mainBox
import "./home-ref.css"
import "./home-shell.css"
// 站内深色主题层（生成物，见 scripts/build-site-theme-dark.py）。
// 必须排在 home-ref/home-shell 之后：它是纯增量覆盖，靠 `html[data-site-theme="dark"]`
// 前缀的特异性压过浅色规则；顺序放在前面会让个别同特异性规则反被浅色覆盖。
import "./site-theme-dark.css"
import "./home-tokens.css"
import "./theme-switch.css"
// 移动端密度层：必须排在最后（同特异性时后加载者生效），只含 @media (≤768px) 的收紧规则
import "./mobile-tuning.css"

import { redirect } from "next/navigation"
import { getUser, isDbConfigured } from "@/app/actions/auth"
import { isDevBypassSession } from "@/lib/auth/session"
import { getActiveSubscription } from "@/lib/subscription"
import { HomeShell } from "@/components/home/HomeShell"
import { ExpiryWarningModal } from "@/components/home/ExpiryWarningModal"
import { AvatarGate } from "@/components/home/AvatarGate"
import { BindPromptGate } from "@/components/home/BindPromptGate"
import { CHECK_IN_GOAL_DEFAULT, clampCheckInGoal } from "@/lib/coins"
import { buildBootScript } from "@/lib/site-theme"

export default async function HomeLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const dbReady = await isDbConfigured()
  const user = await getUser()

  if (dbReady && !user) {
    redirect("/login")
  }

  // 手机号绑定从「硬拦截」改成「软引导」（2026-10-26 用户决定）。
  //
  // 原先这里会把没绑手机号的用户硬送回登录页的绑定表单（/login?bind=1）：微信扫码/授权登录
  // 成功后，人被丢回登录页看又一张手机号表单 —— 生产数据里，两个扫码用户都是
  // 在这一步停下来，改用手机号**重新注册**，一次扫码产出两个账号
  // （9eec663a→6b07d5f7、d7447ecb→b19074cc）。
  //
  // 现在绑定不再强制：未绑手机号的用户正常进站使用，需要绑定时由
  // BindPromptGate 弹一次可跳过的引导（OAuth 回调带 ?bind_prompt=1 时触发；
  // 扫码登录那一路在登录页就地弹窗，见 components/auth/WeChatBindModal）。
  // 补绑入口永远在 /home/settings 的「账号安全」里。
  //
  // dev 旁路会话（本地开发夹具）没有手机号，也不该被引导打断。
  const devBypass = await isDevBypassSession()
  const bindPromptNeeded = !!user && !user.phone && !devBypass

  let memberTier: "trial" | "monthly" | "yearly" | "partner" | "free" = "free"
  if (user) {
    if (user.isPartner) {
      memberTier = "partner"
    } else if (user.isPro) {
      const sub = await getActiveSubscription(user.id)
      memberTier = (sub?.plan as "monthly" | "yearly") ?? "trial"
    }
  }

  const serverUser = user
    ? {
        name: user.name || null,
        avatar: user.avatar || null,
        email: user.email || null,
        is_pro: !!user.isPro,
        is_partner: !!user.isPartner,
        level: user.level,
        member_tier: memberTier,
        pro_expires: user.proExpires?.toISOString() ?? null,
        // 与 /api/auth/me 同口径：非会员且从未领过才能领（trial_claimed_at IS NULL）
        trial_available: memberTier === "free" && user.trialClaimedAt == null,
        diamonds: user.diamonds ?? 0,
        coins: user.coins ?? 0,
        // 打卡目标＝当日练习句数（语义见 lib/coins.ts）。
        // 默认值必须与后端同源，否则「还没设置过目标的用户」在前端会看到一个
        // 与接口判定不一致的门槛。clamp 的作用是让库里的历史值（< 新下限 20）
        // 一进来就收敛到合法区间，SSR 首屏与 /api/home/stats 完全同口径。
        check_in_goal: clampCheckInGoal(user.checkInGoal ?? CHECK_IN_GOAL_DEFAULT),
      }
    : null

  // 不再包一层 flex 容器：外框根节点 `.home-ref-shell` 自己就是 100dvh 的固定外壳
 // （body 同样是 overflow:hidden 的固定外壳）。多包一层只会让根布局的
  // `body.flex.flex-col` 参与进来，把 100dvh 撑成 100% + 兄弟节点高度。
  return (
    <>
      {/* 站内主题首屏防闪。
          纯 localStorage 读取要等 React 挂载（HomeShell 的 effect），会先画一帧
          浅色再翻黑 —— 深色用户每次进站都被闪一下。
          这段脚本在**解析到这里时就同步执行**，早于下面 HomeShell 的任何内容绘制，
          所以属性在首帧之前就位。
          为什么不放根 layout：那段属性只在 /home 有样式意义（site-theme-dark.css
          只在本 layout 引入），放根上会让落地页/后台也带上一个无人消费的属性。
          `suppressHydrationWarning` 不需要：这里只写 <html> 的属性，不参与 React 树。 */}
      <script
        // 内容是 buildBootScript() 生成的固定字符串（无用户输入），可安全内联
        dangerouslySetInnerHTML={{ __html: buildBootScript() }}
      />
      <HomeShell serverUser={serverUser}>{children}</HomeShell>
      {serverUser && (
        <ExpiryWarningModal
          memberTier={serverUser.member_tier}
          proExpires={serverUser.pro_expires}
        />
      )}
      {/* 首次登录（还没有头像）先强制选一个默认猫咪头像；选过/微信已带头像的不挂载。
          组件内部成功后 router.refresh()，服务端重取用户后此遮罩自然消失。 */}
      {serverUser && !serverUser.avatar && <AvatarGate />}
      {/* 手机号绑定软引导（可跳过）。enabled 在服务端算好（已登录 && 没有手机号 &&
          非 dev 旁路）；弹不弹还取决于 URL 上有没有 bind_prompt=1（见 BindPromptGate）。 */}
      <BindPromptGate enabled={bindPromptNeeded} />
    </>
  )
}
