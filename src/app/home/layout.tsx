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
// 奶油贴纸皮肤层（2026-11 正式版）：把外框 + 侧边栏 + 底栏的观感换成奶油贴纸，
// 颜色全部走 --cr-* 令牌。
// 位置很关键 —— 必须在 home-shell.css 之后（覆写它的观感规则），
// 又必须在 site-theme-dark.css 之前：深色下由后者以更高特异性把颜色拉回原主题，
// 而 home-cream.css 里的圆角/贴纸投影等形状属性仍然生效（一套布局两种配色）。
import "./home-cream.css"
// 站内深色主题层（生成物，见 scripts/build-site-theme-dark.py）。
// 必须排在 home-ref/home-shell/home-cream 之后：它是纯增量覆盖，靠
// `html[data-site-theme="dark"]` 前缀的特异性压过浅色规则；顺序放在前面会让
// 个别同特异性规则反被浅色覆盖。
import "./site-theme-dark.css"
import "./home-tokens.css"
import "./theme-switch.css"
// 首页内容区（HomeClientA / HomeClientAParts1 / HomeClientAParts2 的 .ha-* / .hac-* 类）。
// 选择器全部以 .ha-root 或 .ha-* 前缀限定，不外溢到站内其它页面。
import "./home-a.css"
import "./home-a-parts.css"
// 移动端密度层：必须排在最后（同特异性时后加载者生效），只含 @media (≤768px) 的收紧规则
import "./mobile-tuning.css"

import { redirect } from "next/navigation"
import { getUser, isDbConfigured } from "@/app/actions/auth"
import { isDevBypassSession } from "@/lib/auth/session"
import { getActiveSubscription } from "@/lib/subscription"
import { HomeShell } from "@/components/home/HomeShell"
import { ExpiryWarningModal } from "@/components/home/ExpiryWarningModal"
import { AvatarGate } from "@/components/home/AvatarGate"
import { needsPhoneBinding } from "@/lib/phone-gate"
import { CHECK_IN_GOAL_DEFAULT, clampCheckInGoal } from "@/lib/coins"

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

  // 手机号绑定：**硬闸**（2026-11 用户决定，取代 2026-10-26 的可跳过软引导）。
  //
  // 沿革，三次都不是随手改的：
  //   1. 2026-10-24 硬拦截到 `/login?bind=1` —— 微信扫码/授权成功后，人被丢回
  //      登录页看又一张手机号表单，没有"已经登上"的确定感。生产数据里两个扫码
  //      用户都在这一步停下来改用手机号**重新注册**，一次扫码产出两个账号
  //      （9eec663a→6b07d5f7、d7447ecb→b19074cc）。
  //   2. 2026-10-26 改成软引导（本文件挂 BindPromptGate，弹窗可「暂不绑定」）——
  //      拦不住东西，/home 内容照样渲染进响应，关掉遮罩就能用。
  //   3. 现在（2026-11）：独立页 /bind-phone 硬闸。第一屏就写「微信登录成功」，
  //      把第 1 次失败的那个条件单独修掉；服务端 redirect 保证真拦得住。
  //
  // proxy.ts 里还有一道同样的判定（覆盖 /practice、/profile、/strengthen、/share
  // 这些不在本 layout 下的路径）。两层都留：proxy 保证任何入口都进不来，
  // 这里保证即便是绕过 proxy 的渲染路径（比如 RSC 直连）也拿不到站内数据。
  // dev 旁路会话（本地开发夹具）没有手机号，也不该被拦。
  const devBypass = await isDevBypassSession()
  if (dbReady && user && needsPhoneBinding({ phone: user.phone, devBypass })) {
    redirect("/bind-phone?next=/home")
  }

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
      {/* 站内主题首屏防闪的那段脚本已上移到 app/layout.tsx（2026-11）：
          挂在这里时，应用内跳到 /home 会在客户端渲染这一层，React 19 会报
          "Encountered a script tag while rendering React component"，且脚本
          在客户端渲染路径上不保证执行。详见根 layout 里的注释。 */}
      <HomeShell serverUser={serverUser}>{children}</HomeShell>
      {serverUser && (
        <ExpiryWarningModal
          memberTier={serverUser.member_tier}
          proExpires={serverUser.pro_expires}
        />
      )}
      {/* 首次登录（还没有头像）先强制选一个默认猫咪头像；选过/微信已带头像的不挂载。
          组件内部成功后 router.refresh()，服务端重取用户后此遮罩自然消失。
          注：手机号没绑的人根本走不到这里 —— 上面的 redirect 已经把请求送走了。 */}
      {serverUser && !serverUser.avatar && <AvatarGate />}
    </>
  )
}
