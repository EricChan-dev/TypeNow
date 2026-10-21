"use client"

import { useState, useEffect } from "react"
import { X, Target } from "lucide-react"
import { toast } from "sonner"
import { CHECK_IN_GOAL_MAX, CHECK_IN_GOAL_MIN } from "@/lib/coins"

interface Props {
  open: boolean
  onClose: () => void
  initialGoal?: number
  onSaved?: (newGoal: number) => void
}

/**
 * 打卡目标设置弹窗。
 *
 * 2026-10：全局设置弹窗里的「声音」Tab 已删除 —— 声音类设置全部收敛到
 * 练习页的设置面板（键盘音效 / 发音偏好 / 自动播放次数都在那里），
 * 这里只保留签到打卡目标。个人设置入口也已改为跳转 /home/settings 页，
 * 本弹窗只剩「签到规则弹窗 → 修改目标」这一条入口。
 */
export function GlobalSettingsModal({ open, onClose, initialGoal = 50, onSaved }: Props) {
  const [goal, setGoal] = useState(initialGoal)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) setGoal(initialGoal)
  }, [open, initialGoal])

  if (!open) return null

  async function saveGoal() {
    const val = Math.round(goal)
    if (val < 10 || val > 300) {
      toast.error("目标值须在 10~300 之间")
      return
    }
    setSaving(true)
    try {
      const res = await fetch("/api/user/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkInGoal: val }),
      })
      if (!res.ok) {
        const d = await res.json()
        toast.error(d.error ?? "保存失败")
      } else {
        toast.success("签到目标已更新")
        onSaved?.(val)
      }
    } catch {
      toast.error("网络错误，请重试")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
      <div
        className="relative w-full max-w-[420px] rounded-2xl overflow-hidden shadow-2xl flex flex-col"
        style={{ background: "var(--card)", border: "1px solid var(--border)", maxHeight: "90vh" }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4 shrink-0"
          style={{ borderBottom: "1px solid var(--border)" }}
        >
          <h2 className="flex items-center gap-2 text-[16px] font-bold text-foreground">
            <Target className="h-4 w-4 text-violet-400" />
            打卡设置
          </h2>
          <button
            onClick={onClose}
            className="text-foreground/30 hover:text-foreground/60 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="flex flex-col gap-5">
            <div>
              <h3 className="font-semibold text-foreground mb-1">每日打卡目标（练习句数）</h3>
              <p className="text-sm text-muted-foreground">
                当天练习的句子数达到此数量后，即可完成签到打卡
              </p>
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">目标值</span>
                <span className="text-2xl font-black text-violet-400">{goal} 句</span>
              </div>

              {/* 区间取自 lib/coins.ts：旧范围 10~300 是"钻石数"时代的口径，
                  在新语义（练习句数）下 300 句等于把打卡关掉。 */}
              <input
                type="range"
                min={CHECK_IN_GOAL_MIN}
                max={CHECK_IN_GOAL_MAX}
                step={1}
                value={goal}
                onChange={(e) => setGoal(Number(e.target.value))}
                className="w-full accent-violet-500"
              />

              <div className="flex justify-between text-[11px] text-muted-foreground/60">
                <span>轻松 ({CHECK_IN_GOAL_MIN})</span>
                <span>日常 (10)</span>
                <span>认真 (25)</span>
                <span>挑战 ({CHECK_IN_GOAL_MAX})</span>
              </div>
            </div>

            <div
              className="rounded-xl px-4 py-3"
              style={{ background: "rgba(99,102,241,0.08)", border: "1px solid rgba(99,102,241,0.2)" }}
            >
              <p className="text-[13px] text-foreground/70 leading-relaxed">
                💡 打卡要求的是**当天练习的句子数**（同一句重复练不重复计数）。
                打卡成功可获得金币奖励，连续打卡每天更多。
              </p>
            </div>

            <button
              onClick={saveGoal}
              disabled={saving}
              className="w-full py-3 rounded-xl text-sm font-semibold text-white transition-opacity disabled:opacity-50"
              style={{ background: "linear-gradient(135deg, #7c3aed, #a855f7)" }}
            >
              {saving ? "保存中…" : "保存设置"}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
