"use client"

/**
 * AvatarGate —— 首次登录的默认头像选择遮罩。
 *
 * 产品规则（用户 m00964）：首次登录完必须先选一个默认头像；自定义上传在
 * 设置页仍然支持。挂载条件由服务端 layout 判定：已登录 && avatar 为空。
 * 遮罩故意**不可关闭**（没有跳过按钮）——选完即走 PUT /api/user/profile，
 * 成功后 router.refresh() 让服务端 layout 重取用户，本组件随之卸载。
 *
 * 服务端 layout 已经判定过 avatar 为空才会挂载，所以这里不再请求 /api/auth/me，
 * 也没有"已选过头像还闪一下遮罩"的水合问题。
 */
import { useState } from "react"
import { useRouter } from "next/navigation"
import { Cat } from "lucide-react"
import { DEFAULT_AVATARS } from "@/lib/avatars"

/**
 * 头像遮罩收场事件：TrialWelcomeModal 等首屏弹窗靠它让位 —— 新用户第一次进站
 * 「选头像」是强制的，体验弹窗是软的，两个全屏遮罩不能相撞（见 TrialWelcomeModal）。
 */
export const AVATAR_GATE_SETTLED_EVENT = "typenow:avatar-gate:settled"

export function AvatarGate() {
  const router = useRouter()
  const [selected, setSelected] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function confirm() {
    if (!selected || saving) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch("/api/user/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar: selected }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(data.error ?? "保存失败，请重试")
      }
      // 服务端 layout 重取用户（此时 avatar 已有值）→ 本遮罩卸载。
      // 先广播收场事件再 refresh：等着的体验弹窗要靠它知道「现在可以弹了」。
      window.dispatchEvent(new Event(AVATAR_GATE_SETTLED_EVENT))
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败，请重试")
      setSaving(false)
    }
  }

  return (
    <div
      data-avatar-gate
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="选择默认头像"
    >
      <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center mb-3">
            <Cat className="w-6 h-6 text-white" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">选择你的猫咪头像</h2>
          <p className="mt-1 text-[12px] text-slate-500">
            挑一只喜欢的猫咪作为默认头像，之后可以在「设置」中随时更换或上传自定义头像
          </p>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-3">
          {DEFAULT_AVATARS.map((a) => {
            const active = selected === a.src
            return (
              <button
                key={a.src}
                type="button"
                onClick={() => setSelected(a.src)}
                aria-pressed={active}
                className={`group flex flex-col items-center gap-1.5 rounded-2xl p-2 transition-all ${
                  active
                    ? "bg-orange-50 ring-2 ring-orange-400"
                    : "hover:bg-slate-50 ring-1 ring-transparent"
                }`}
              >
                {/* 站内自产 SVG 静态资源，用 <img> 直出（不走优化器） */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={a.src}
                  alt={a.label}
                  draggable={false}
                  className="w-16 h-16 rounded-full transition-transform group-hover:scale-105 group-active:scale-95"
                />
                <span
                  className={`text-[11px] leading-none ${active ? "text-orange-600 font-semibold" : "text-slate-500"}`}
                >
                  {a.label}
                </span>
              </button>
            )
          })}
        </div>

        {error && <p className="mt-3 text-center text-[12px] text-red-500">{error}</p>}

        <button
          type="button"
          onClick={confirm}
          disabled={!selected || saving}
          className={`mt-5 w-full py-3 rounded-2xl text-sm font-semibold text-white transition-all ${
            selected && !saving
              ? "bg-gradient-to-r from-amber-500 to-orange-500 hover:opacity-90 active:scale-[0.98]"
              : "bg-slate-200 text-slate-400 cursor-not-allowed"
          }`}
        >
          {saving ? "保存中…" : selected ? "就用它！" : "先选一只猫"}
        </button>
      </div>
    </div>
  )
}
