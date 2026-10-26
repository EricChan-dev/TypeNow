/**
 * 体验会员首屏弹窗（TrialWelcomeModal）的契约。
 *
 * 2026-11 用户要求恢复 2026-10-21 撤下的进站弹窗（当时改为常驻横幅）：
 * 「登录到主页后，先展示体验会员领取的弹窗，不强制，要美观一些」。
 * 这个文件守四件事：
 *   · 只挂 /home 这一层，不进练习页（layout 不挂）；
 *   · 扫码后 ?bind_prompt=1 的那一轮让位给绑定手机号软引导；
 *   · 不强制：能关（X / 暂不 / 遮罩），且展示与关闭都打点（量得出转化率）；
 *   · 首次登录的 AvatarGate（强制选头像）在场时先等它收场，两个遮罩不相撞。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

describe("体验会员首屏弹窗", () => {
  it("只挂在 /home 页面层，layout 不挂（练习页不被营销弹窗打断）", () => {
    const page = read("src/app/home/page.tsx")
    expect(page).toContain("<TrialWelcomeModal />")
    const layout = read("src/app/home/layout.tsx")
    expect(layout).not.toContain("TrialWelcomeModal")
  })

  it("扫码进站（?bind_prompt=1）那一轮让位给绑定软引导", () => {
    const page = read("src/app/home/page.tsx")
    expect(page).toContain('bind_prompt === "1"')
    expect(page).toContain("!bindPromptRound &&")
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

  it("AvatarGate 在场时先等它收场（新用户两个全屏遮罩不相撞）", () => {
    const modal = read("src/components/home/TrialWelcomeModal.tsx")
    expect(modal).toContain('[data-avatar-gate]')
    expect(modal).toContain("AVATAR_GATE_SETTLED_EVENT")
    const gate = read("src/components/home/AvatarGate.tsx")
    expect(gate).toContain("data-avatar-gate")
    expect(gate).toContain("dispatchEvent(new Event(AVATAR_GATE_SETTLED_EVENT))")
  })

  it("两个事件已进白名单与字典（category=payment）", () => {
    const events = read("src/lib/analytics-events.ts")
    expect(events).toContain('"trial_popup_shown"')
    expect(events).toContain('"trial_popup_dismissed"')
    expect(events).toMatch(/trial_popup_shown: \{[^}]*category: "payment"/)
    expect(events).toMatch(/trial_popup_dismissed: \{[^}]*props: \["method"\]/)
  })
})
