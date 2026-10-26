"use client"

/**
 * TrialWelcomeModal —— 进站首屏的体验会员领取弹窗（每会话一次，不强制）。
 *
 * 背景：旧版 WelcomeTrialModal（sessionStorage 每会话一次）在 2026-10-21 被撤下、
 * 改成 TrialPromoBanner 常驻横幅；2026-11 用户要求恢复弹窗（横幅仍在，两者并存：
 * 弹窗管「第一次进站的高触达」，横幅管「之后逛着逛着还能看到」）。
 *
 * 三个让位/去重规则，缺一都会变成骚扰：
 *   · 每个浏览器会话最多弹一次 —— sessionStorage（沿用旧弹窗的 key，语义相同）；
 *   · 扫码后带 ?bind_prompt=1 进站时，这一轮先让绑定手机号的软引导弹 ——
 *     由 home/page.tsx 在服务端决定不挂本组件（URL 参数在客户端改写之前就能读到，
 *     没有竞态）；
 *   · AvatarGate（首次登录选头像的强制遮罩）在场时先等它收场 —— 新用户第一次
 *     进站两个全屏遮罩相撞最难看，listen 到 AvatarGate 的收场事件再弹。
 *
 * 领取流程与 TrialClaimButton 完全同源（POST /api/trial/claim → markTrialClaimed →
 * router.refresh），弹窗只多一个「关闭要打点」：没有 shown/dismissed 这一对，
 * 量不出弹窗是「触达了没转化」还是「压根没弹出来」。
 *
 * 额度数字全部来自 lib 常量（free-time / membership-benefits），不手写数字。
 */
import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Cat, Gem, Gift, MessagesSquare, Timer, X } from "lucide-react"
import { TRIAL_DAYS } from "@/lib/trial-days"
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"
import {
  FREE_AI_CHAT_PER_DAY,
  MEMBER_DAILY_DIAMONDS,
  PRO_AI_CHAT_PER_DAY,
} from "@/lib/membership-benefits"
import { track, trackTrialClaimed } from "@/lib/analytics"
import { markTrialClaimed, useTrialStatus } from "@/lib/trial-status-client"
import { AVATAR_GATE_SETTLED_EVENT } from "@/components/home/AvatarGate"

/** 沿用旧版 WelcomeTrialModal 的 key：同为「每会话一次」语义。 */
const SHOWN_KEY = "welcome_trial_offer_shown"

/**
 * 弹窗里「能练什么」的课程标签（运营文案，手写）。
 *
 * 为什么不用数据派生：这行字要的是**用户能一眼认出的品类名**，而不是后台分类树
 * 的原值 —— 分类里叫「背单词」「大学四六级」「应试考试」，用户嘴里是「单词课」
 * 「四六级」「中考高考」。派生就得先做一层映射表，收益只是省两行常量，还多一处
 * 会随分类改名漂移的地方。
 *
 * 约束：只写**真实已上线**的品类（对应 COURSE_CATEGORIES 的 school_sync /
 * beginner / vocabulary / exam_prep / graded_reading）。上了新的大类再回来加；
 * 下掉某个品类时这里必须同步删，否则是「文案承诺了练不到的内容」。
 */
export const TRIAL_COURSE_TAGS = [
  "中小学教材同步",
  "零基础",
  "单词课",
  "四六级",
  "雅思托福",
  "中考高考",
  "考研",
  "分级阅读",
] as const

export function TrialWelcomeModal() {
  const router = useRouter()
  const status = useTrialStatus()
  const [open, setOpen] = useState(false)
  const openedRef = useRef(false)

  useEffect(() => {
    if (!status?.trialAvailable || openedRef.current) return
    try {
      if (window.sessionStorage.getItem(SHOWN_KEY)) return
    } catch {
      /* 隐私模式等场景读不到就算了：弹一次总比永不弹好 */
    }
    const openNow = () => {
      openedRef.current = true
      try {
        window.sessionStorage.setItem(SHOWN_KEY, "1")
      } catch {
        /* 同上，去重失败可接受 */
      }
      track("trial_popup_shown", { surface: "home_welcome" })
      setOpen(true)
    }
    if (document.querySelector("[data-avatar-gate]")) {
      // 头像选择遮罩（强制）还在：等它收场再弹，两个全屏遮罩不打架
      let timer = 0
      const onSettled = () => {
        window.removeEventListener(AVATAR_GATE_SETTLED_EVENT, onSettled)
        timer = window.setTimeout(openNow, 250)
      }
      window.addEventListener(AVATAR_GATE_SETTLED_EVENT, onSettled)
      return () => {
        window.removeEventListener(AVATAR_GATE_SETTLED_EVENT, onSettled)
        if (timer) window.clearTimeout(timer)
      }
    }
    // 下一拍再弹：首帧先画完页面（与 BindPromptGate 同一套舞步，也避开
    // set-state-in-effect lint）
    const t = window.setTimeout(openNow, 0)
    return () => window.clearTimeout(t)
  }, [status])

  if (!open) return null

  function dismiss(method: "close" | "skip" | "backdrop") {
    track("trial_popup_dismissed", { method })
    setOpen(false)
  }

  async function claim() {
    try {
      const res = await fetch("/api/trial/claim", { method: "POST" })
      if (res.ok) {
        trackTrialClaimed(TRIAL_DAYS)
        // 让页面上所有「免费领 / 开通会员」引导立刻切成已开通态
        markTrialClaimed()
        toast.success(`已领取 ${TRIAL_DAYS} 天体验会员`)
        // 会员身份由服务端 layout 计算，refresh 让横幅/按钮同时让位
        router.refresh()
        setOpen(false)
      } else {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? "领取失败，请稍后再试")
        if (res.status === 409) {
          // 已领过 / 已是会员：本地状态过时了，照 TrialClaimButton 的口径刷新
          markTrialClaimed()
          router.refresh()
          setOpen(false)
        }
      }
    } catch {
      toast.error("网络异常，请稍后再试")
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="领取体验会员"
      onClick={() => dismiss("backdrop")}
    >
      <div
        className="relative w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label="关闭"
          onClick={() => dismiss("close")}
          className="absolute right-4 top-4 rounded-full p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500">
            <Gift className="h-6 w-6 text-white" />
          </div>
          <h2 className="mt-3 text-lg font-bold text-slate-900">
            免费领 {TRIAL_DAYS} 天，全站随便练
          </h2>
          <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
            不限时长、不限课程；到期自动回免费档，不会自动扣费
          </p>
        </div>

        <ul className="mt-4 space-y-2.5">
          {/*
            第一条是**主张**（不限时 + 练什么），不是又一条功能点：
            2026-11 用户要求把「三天不限时随便练、覆盖哪些考试与教材」说清楚 ——
            原先把「不限时长」写成一行小字、课程范围完全没提，用户记不住能练什么，
            自然也不觉得这份体验值得领。

            课程标签是**运营文案**而非数据派生：它按类目标签手写，量级随课程库增长
            不需要改动。写的时候只摆真实已上线的品类（与 lib 的 COURSE_CATEGORIES
            对齐：中小学同步 / 零基础 / 背单词 / 应试考试 / 分级阅读），
            不能写还没上线的（如「商务口语专项」）。
          */}
          <li className="rounded-2xl bg-orange-50/70 p-3 ring-1 ring-orange-100">
            <div className="flex items-start gap-3">
              <Timer className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold leading-snug text-slate-700">
                  不限时长，想练多久练多久
                </p>
                {/*
                  免费档的对照单独一行：挤在同一行时「30 分/钟）」会在卡片宽度下
                  被拆到两行（实测 384px 宽就断在「分」和「钟」之间）。
                */}
                <p className="mt-0.5 text-[12px] leading-snug text-slate-500">
                  免费档每天 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟，体验期内不打断
                </p>
                <p className="mt-1.5 text-[12px] leading-snug text-slate-600">
                  全站课程都能练：
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {TRIAL_COURSE_TAGS.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-orange-700 ring-1 ring-orange-200"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </li>
          <li className="flex items-start gap-3 rounded-2xl bg-slate-50 p-3">
            <MessagesSquare className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" />
            <p className="text-[13px] leading-snug text-slate-700">
              <span className="font-semibold">AI 小咪提问 {FREE_AI_CHAT_PER_DAY} → {PRO_AI_CHAT_PER_DAY} 次/天</span>
              <span className="text-slate-500">，讲解更尽兴</span>
            </p>
          </li>
          <li className="flex items-start gap-3 rounded-2xl bg-slate-50 p-3">
            <Gem className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" />
            <p className="text-[13px] leading-snug text-slate-700">
              <span className="font-semibold">每天领 {MEMBER_DAILY_DIAMONDS} 钻石</span>
              <span className="text-slate-500">，额度用完也能继续用 AI</span>
            </p>
          </li>
        </ul>

        <button
          type="button"
          onClick={claim}
          className="mt-5 w-full rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 py-3 text-sm font-semibold text-white transition-all hover:opacity-90 active:scale-[0.98]"
        >
          立即领取（{TRIAL_DAYS} 天免费）
        </button>
        <button
          type="button"
          onClick={() => dismiss("skip")}
          className="mt-2 w-full rounded-2xl py-2.5 text-[13px] text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700"
        >
          暂不领取，先逛逛
        </button>

        <p className="mt-3 flex items-center justify-center gap-1 text-[11px] text-slate-400">
          <Cat className="h-3.5 w-3.5" />
          领取仅用于确认资格，不需要填任何信息
        </p>
      </div>
    </div>
  )
}
