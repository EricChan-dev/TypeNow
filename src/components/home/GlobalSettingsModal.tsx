"use client"

import { useState } from "react"
import { X, Target } from "lucide-react"
import { toast } from "sonner"
import { CHECK_IN_GOAL_DEFAULT, CHECK_IN_GOAL_MIN } from "@/lib/coins"

interface Props {
  open: boolean
  onClose: () => void
  initialGoal?: number
  onSaved?: (newGoal: number) => void
}

/**
 * 预设档位。**只是快捷按钮**，不是取值范围 —— 用户可以填任意 ≥ 下限的整数。
 * 「最高不设限」是产品口径（2026-11），所以这里刻意不放「挑战 = 上限」那种暗示。
 */
const GOAL_PRESETS = [
  { label: "轻松", value: CHECK_IN_GOAL_MIN },
  { label: "日常", value: CHECK_IN_GOAL_DEFAULT },
  { label: "认真", value: 100 },
  { label: "挑战", value: 200 },
] as const

/**
 * 打卡目标设置弹窗。
 *
 * 2026-10：全局设置弹窗里的「声音」Tab 已删除 —— 声音类设置全部收敛到
 * 练习页的设置面板（键盘音效 / 发音偏好 / 自动播放次数都在那里），
 * 这里只保留签到打卡目标。个人设置入口也已改为跳转 /home/settings 页，
 * 本弹窗只剩「签到规则弹窗 → 修改目标」这一条入口。
 *
 * 2026-11：原来的 range 滑杆换成数字输入框 —— 上限取消后滑杆没有终点可画，
 * 硬给个 max 等于偷偷把上限加回来。
 */
export function GlobalSettingsModal({ open, onClose, initialGoal = CHECK_IN_GOAL_DEFAULT, onSaved }: Props) {
  if (!open) return null
  // 关闭时整个表单卸载，输入值天然复位 —— 不需要 useEffect 去同步 initialGoal
  //（那正是 react-hooks/set-state-in-effect 报的错）。
  return <GoalForm initialGoal={initialGoal} onClose={onClose} onSaved={onSaved} />
}

function GoalForm({
  initialGoal,
  onClose,
  onSaved,
}: {
  initialGoal: number
  onClose: () => void
  onSaved?: (newGoal: number) => void
}) {
  // 用字符串存输入值：type=number 在清空时是 ""，直接绑定 number 会让光标卡住。
  const [goalText, setGoalText] = useState(() => String(initialGoal))
  const [saving, setSaving] = useState(false)

  const goalValue = Number(goalText)
  const goalValid = goalText.trim() !== "" && Number.isInteger(goalValue) && goalValue >= CHECK_IN_GOAL_MIN

  async function saveGoal() {
    if (!goalValid) {
      toast.error(`目标值不能低于 ${CHECK_IN_GOAL_MIN} 句`)
      return
    }
    setSaving(true)
    try {
      const res = await fetch("/api/user/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkInGoal: goalValue }),
      })
      if (!res.ok) {
        const d = await res.json()
        toast.error(d.error ?? "保存失败")
      } else {
        toast.success("签到目标已更新")
        onSaved?.(goalValue)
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
                <span className="text-2xl font-black text-violet-400">
                  {goalText.trim() === "" ? "—" : goalText} 句
                </span>
              </div>

              {/* 预设档位只是快捷按钮；真正的取值范围只有下限（lib/coins.ts）。
                  用普通按钮而不是 range：上限取消后滑杆没有终点可画。 */}
              <div className="flex flex-wrap gap-2">
                {GOAL_PRESETS.map((p) => {
                  const active = goalValue === p.value
                  return (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => setGoalText(String(p.value))}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-violet-500/15 text-violet-400 ring-1 ring-violet-500/40"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                      style={{ border: "1px solid var(--border)" }}
                    >
                      {p.label} ({p.value})
                    </button>
                  )
                })}
              </div>

              <input
                type="number"
                min={CHECK_IN_GOAL_MIN}
                step={1}
                inputMode="numeric"
                aria-label="每日打卡目标（练习句数）"
                value={goalText}
                onChange={(e) => setGoalText(e.target.value)}
                className="w-full rounded-lg bg-transparent px-3 py-2 text-sm text-foreground outline-none focus:ring-1 focus:ring-violet-500/50"
                style={{ border: "1px solid var(--border)" }}
              />

              <p className="text-[11px] text-muted-foreground/60">
                最低 {CHECK_IN_GOAL_MIN} 句，上不封顶（默认 {CHECK_IN_GOAL_DEFAULT} 句）
              </p>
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
