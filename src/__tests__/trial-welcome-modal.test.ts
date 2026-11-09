/**
 * 体验会员首屏弹窗（TrialWelcomeModal）的契约。
 *
 * 2026-11 用户要求恢复 2026-10-21 撤下的进站弹窗（当时改为常驻横幅）：
 * 「登录到主页后，先展示体验会员领取的弹窗，不强制，要美观一些」。
 * 这个文件守四件事：
 *   · 只挂 /home 这一层，不进练习页（layout 不挂）；
 *   · 不需要给绑定弹窗让位 —— 手机号已是硬闸（/bind-phone），没绑的人在 layout
 *     就被 redirect 走，走不到这里（bind-prompt-soft.test.ts 已由
 *     bind-phone-hard-gate.test.ts 接替）；
 *   · 不强制：能关（X / 暂不 / 遮罩），且展示与关闭都打点（量得出转化率）；
 *   · 首次登录的强制选头像遮罩已移除（2026-11 改为开箱默认猫咪头像）。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")
/** 断言"不含有"之前先剥注释 —— 沿革注释里会提到旧方案的名字。 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("体验会员首屏弹窗", () => {
  it("只挂在 /home 页面层，layout 不挂（练习页不被营销弹窗打断）", () => {
    const page = read("src/app/home/page.tsx")
    expect(page).toContain("<TrialWelcomeModal />")
    const layout = read("src/app/home/layout.tsx")
    expect(layout).not.toContain("TrialWelcomeModal")
  })

  it("不再有 ?bind_prompt=1 让位分支（硬闸在 layout 拦人，这里恒渲染）", () => {
    const page = stripComments(read("src/app/home/page.tsx"))
    expect(page).not.toContain("bind_prompt")
    expect(page).not.toContain("bindPromptRound")
    expect(page).toContain("<TrialWelcomeModal />")
  })

  it("每会话最多一次（sessionStorage 去重，沿用旧弹窗语义）", () => {
    const src = read("src/components/home/TrialWelcomeModal.tsx")
    expect(src).toContain("welcome_trial_offer_shown")
    expect(src).toContain("useTrialStatus()")
  })

  it("不强制：三种关闭方式 + 展示/关闭都打点", () => {
    const src = read("src/components/home/TrialWelcomeModal.tsx")
    expect(src).toContain('dismiss("close")')
    expect(src).toContain('dismiss("skip")')
    expect(src).toContain('dismiss("backdrop")')
    expect(src).toContain('track("trial_popup_shown"')
    expect(src).toContain('track("trial_popup_dismissed"')
  })

  it("领取流程与 TrialClaimButton 同源，409 时本地状态也切已领取", () => {
    const src = read("src/components/home/TrialWelcomeModal.tsx")
    expect(src).toContain('fetch("/api/trial/claim", { method: "POST" })')
    expect(src).toContain("trackTrialClaimed(")
    expect(src).toContain("markTrialClaimed()")
    expect(src).toContain("router.refresh()")
    expect(src).toContain("409")
  })

  it("额度数字全部来自 lib 常量，不手写数字", () => {
    const src = read("src/components/home/TrialWelcomeModal.tsx")
    expect(src).toContain("TRIAL_DAYS")
    expect(src).toContain("FREE_PRACTICE_MINUTES_PER_DAY")
    expect(src).toContain("PRO_AI_CHAT_PER_DAY")
    expect(src).toContain("MEMBER_DAILY_DIAMONDS")
  })

  it("文案说清「三天不限时」+ 能练哪些课（2026-11 用户要求）", () => {
    const src = read("src/components/home/TrialWelcomeModal.tsx")
    // 主张：不限时长、不限课程（「3 天」在标题里，由 TRIAL_DAYS 渲染）
    expect(src).toContain("不限时长")
    expect(src).toContain("不限课程")
    expect(src).toContain("全站课程都能练")
    // 课程范围必须真列品类，不能只写「会员功能随便用」这种空话
    expect(src).toContain("TRIAL_COURSE_TAGS")
    for (const tag of [
      "中小学教材同步",
      "零基础",
      "单词课",
      "四六级",
      "雅思托福",
      "中考高考",
      "考研",
      "分级阅读",
    ]) {
      expect(src).toContain(tag)
    }
  })

  it("首次登录不再强塞选头像遮罩：欢迎弹窗直接弹，头像由服务端开箱回填", () => {
    const modal = read("src/components/home/TrialWelcomeModal.tsx")
    // 2026-11 产品改口：AvatarGate 已移除，弹窗不再等它的收场事件
    expect(modal).not.toContain("AVATAR_GATE_SETTLED_EVENT")
    expect(modal).not.toContain("[data-avatar-gate]")

    // 头像在 layout 里回填（条件更新，只在 avatar 为空时写一次）
    const layout = read("src/app/home/layout.tsx")
    expect(layout).toContain("ensureDefaultAvatar")
    expect(layout).not.toContain("<AvatarGate />")

    // 默认头像必须是真实存在的猫咪位图，不能是 null/emoji
    const avatars = read("src/lib/avatars.ts")
    expect(avatars).toContain("export const DEFAULT_AVATAR = DEFAULT_AVATARS[0].src")
  })

  it("两个事件已进白名单与字典（category=payment）", () => {
    const events = read("src/lib/analytics-events.ts")
    expect(events).toContain('"trial_popup_shown"')
    expect(events).toContain('"trial_popup_dismissed"')
    expect(events).toMatch(/trial_popup_shown: \{[^}]*category: "payment"/)
    expect(events).toMatch(/trial_popup_dismissed: \{[^}]*props: \["method"\]/)
  })
})
