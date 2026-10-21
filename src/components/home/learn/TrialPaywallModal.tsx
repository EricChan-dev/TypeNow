"use client"

import { useEffect } from "react"
import { TRIAL_DAYS } from "@/lib/trial-days"

/**
 * 试学用尽后的付费墙。
 *
 * 触发时机由父组件决定：**不是**第 N 句一答完就弹，而是用户做出「继续」
 * 动作（Enter / 底栏下一句 / 自动下一句）时由 `finishOrPaywall` 打开。
 * 答完最后一句时用户还在回顾本句（听原音、看结构），立刻盖一层收费弹窗
 * 会把刚建立的成就感打断；「推进」才是真实意图。
 *
 * 外观复用 practice.css 里既有的 `.custom-modal-*`（作用域在 `.practice-shell`
 * 下，所以本组件必须渲染在练习壳内部，不能 portal 到 body —— 那会一条规则
 * 都命中不了）。样式是抽取产物、不能手改，所以额外排版一律走 inline style。
 */
export function TrialPaywallModal({
  open,
  total,
  limit,
  trialAvailable,
  onClose,
  onClaimTrial,
}: {
  open: boolean
  /** 本课真实句数（截断之前），用于告诉用户「你差了多少」 */
  total: number
  /** 每课免费句数（FREE_TRIAL_SENTENCES） */
  limit: number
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

  return (
    <div
      className="custom-modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="custom-modal" role="dialog" aria-modal="true" aria-label="免费试学结束">
        <div className="custom-modal-title">免费试学结束</div>
        <div className="custom-modal-message">
          {`本课共 ${total} 句，免费账户每课可试学 ${limit} 句。\n开通会员即可解锁全部 ${total} 句。`}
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
