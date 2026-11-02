"use client"

import { useEffect } from "react"
import { TRIAL_DAYS } from "@/lib/trial-days"
import { PLANS, formatYuan } from "@/lib/pricing"
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"

/**
 * 免费时长用完后的付费墙。
 *
 * 触发时机由父组件决定：**不是**时长一耗尽就立刻弹，而是用户做出「继续」
 * 动作（Enter / 底栏下一句 / 自动下一句）时由 `finishOrPaywall` 打开。
 * 正练到一半时盖一层收费弹窗会把刚建立的节奏打断；「推进」才是真实意图。
 *
 * 外观复用 practice.css 里既有的 `.custom-modal-*`（作用域在 `.practice-shell`
 * 下，所以本组件必须渲染在练习壳内部，不能 portal 到 body —— 那会一条规则
 * 都命中不了）。样式是抽取产物、不能手改，所以额外排版一律走 inline style。
 */
export function FreeTimePaywallModal({
  open,
  trialAvailable,
  onClose,
  onClaimTrial,
}: {
  open: boolean
  /** 还能领体验会员吗（未领过且当前不是会员） */
  trialAvailable: boolean
  onClose: () => void
  onClaimTrial: () => void
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        onClose()
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open, onClose])

  /** 弹窗期间锁背景滚动：壳本身可滚，不锁的话滚轮会带着弹窗后的页面跑。 */
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  if (!open) return null

  /**
   * 价格从 lib/pricing 取，不在文案里写死。
   *
   * 用户反馈（2026-11）：小咪被反复问「月卡多少钱 / 免费能练多少 / 怎么领体验」——
   * 说明这些信息在**决策那一刻**没出现在眼前。付费墙正是那个时刻：时长刚用完、
   * 意愿最高，但它原来只说了免费额度，一句价格都没有，用户只能跳出去问。
   */
  const monthly = PLANS.find((p) => p.key === "monthly")
  const lifetime = PLANS.find((p) => p.lifetime)

  return (
    <div
      className="custom-modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="custom-modal" role="dialog" aria-modal="true" aria-label="今日免费时长已用完">
        <div className="custom-modal-title">今日免费时长已用完</div>
        <div className="custom-modal-message">
          {[
            `免费档每天可练 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟，全站课程完整可用，次日自动重置。`,
            "开通会员即可不限时长畅练。",
            monthly && lifetime
              ? `月卡 ${formatYuan(monthly.firstAmount)} 起，也可以 ${formatYuan(lifetime.firstAmount)} 一次买断（合伙人版，终身）。`
              : "",
          ]
            .filter(Boolean)
            .join("\n")}
        </div>
        <div
          className="custom-modal-buttons"
          style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}
        >
          <button
            type="button"
            className="custom-modal-button custom-modal-button-cancel"
            onClick={onClose}
          >
            稍后再说
          </button>
          {trialAvailable && (
            <button
              type="button"
              className="custom-modal-button custom-modal-button-cancel"
              onClick={onClaimTrial}
            >
              免费领取 {TRIAL_DAYS} 天体验会员
            </button>
          )}
          {/*
            用 <a> 而不是 router.push：付费墙是**跨产品线**的跳转
            （练习页 → 会员页），整页导航更稳，也避免练习页卸载时
            把未上报的进度丢掉 —— 现在这条路径本来就没上报可丢。
          */}
          <a className="custom-modal-button custom-modal-button-confirm" href="/home/membership">
            开通会员
          </a>
        </div>
      </div>
    </div>
  )
}
