"use client"

import { useState } from "react"
import { usePathname } from "next/navigation"
import { sourceFromPathname } from "@/lib/feedback"
import { X, MessageSquarePlus } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"

const CATEGORIES = [
  { value: "bug", label: "🐛 Bug 反馈" },
  { value: "feature", label: "✨ 功能建议" },
  { value: "suggestion", label: "💡 使用建议" },
  { value: "other", label: "📝 其他" },
] as const

interface FeedbackModalProps {
  open: boolean
  onClose: () => void
  /**
   * 可选：自动附带的上下文文本（练习页传入：课程 / 课时 / 模式 / 当前句）。
   *
   * 提交时**原样拼在用户正文之后**，一起计入接口的 500 字上限 —— 所以
   * 输入框的可用字数要相应收紧（`500 - context.length`），计数器显示的
   * 是「用户输入 + 上下文」的总长，让用户看到的数字和后端校验的一致。
   * 有上下文时在输入框上方用只读小卡展示，用户知道随反馈带上了什么。
   */
  context?: string
}

export function FeedbackModal({ open, onClose, context }: FeedbackModalProps) {
  const pathname = usePathname()
  const [category, setCategory] = useState<string>("suggestion")
  const [content, setContent] = useState("")
  const [submitting, setSubmitting] = useState(false)

  /** 上下文长度（0 = 无附带）。输入框可用字数 = 500 - contextLen。 */
  const contextLen = context?.length ?? 0
  const remaining = Math.max(0, 500 - contextLen)

  if (!open) return null

  async function handleSubmit() {
    if (!content.trim()) { toast.error("请填写反馈内容"); return }
    setSubmitting(true)
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // 来源按当前路由推断（门户端 / 学习中心），后台据此分组；
        // 上下文（当前练习信息）原样拼在正文后一起提交，后台看到的是完整一条
        body: JSON.stringify({
          category,
          content: context ? `${content}${context}` : content,
          source: sourceFromPathname(pathname),
        }),
      })
      if (res.ok) {
        toast.success("感谢您的反馈！我们会认真改进 🙏")
        setContent("")
        onClose()
      } else {
        const data = await res.json()
        toast.error(data.error ?? "提交失败，请稍后重试")
      }
    } catch {
      toast.error("网络错误，请稍后重试")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    /**
     * `data-feedback-overlay` / `data-feedback-card` 是给练习页的样式钩子。
     *
     * 本组件六个入口共用，站点主题是浅色；练习页自己的主题是深色（practice_theme）。
     * 练习页在 `practice-ui-tuning.css` 里用 `.practice-shell [data-feedback-card]`
     * 覆盖卡片底色与描边，让弹窗跟着练习页走 —— 所以这里只需要一对稳定的钩子，
     * 不必知道自己在哪个主题里。
     */
    <div
      data-feedback-overlay
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
    >
      <div
        data-feedback-card
        className="relative w-full max-w-md rounded-2xl bg-card border border-border p-6 shadow-2xl"
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3 mb-5">
          <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-brand/15">
            <MessageSquarePlus className="h-5 w-5 text-brand" />
          </div>
          <h2 className="text-base font-semibold text-foreground">问题反馈</h2>
        </div>

        {/* Category */}
        <div className="flex flex-wrap gap-2 mb-4">
          {CATEGORIES.map((c) => (
            <button
              key={c.value}
              onClick={() => setCategory(c.value)}
              className={cn(
                "px-3 py-1.5 rounded-full text-xs font-medium transition-colors border",
                category === c.value
                  ? "bg-brand/20 text-brand border-brand/40"
                  : "bg-muted text-muted-foreground border-transparent hover:border-border"
              )}
            >
              {c.label}
            </button>
          ))}
        </div>

        {/* 自动附带的上下文（练习页）：只读展示，让用户知道会随反馈一起提交什么 */}
        {contextLen > 0 && (
          <div className="mb-3 rounded-xl bg-muted/60 border border-dashed border-border px-3 py-2">
            <p className="text-[11px] font-medium text-muted-foreground">
              将自动附带当前练习信息（帮我们更快定位问题）
            </p>
            <pre className="mt-1 whitespace-pre-wrap break-all font-sans text-[11px] leading-relaxed text-muted-foreground/80">
              {context}
            </pre>
          </div>
        )}

        {/* Text area */}
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value.slice(0, remaining))}
          placeholder="请描述您的问题或建议，我们会认真阅读每一条反馈…"
          className="w-full h-32 resize-none rounded-xl bg-muted border border-border px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-brand/50 transition"
        />
        <p className="text-xs text-muted-foreground/50 text-right mt-1">
          {content.length + contextLen}/500
        </p>

        <button
          onClick={handleSubmit}
          disabled={submitting || !content.trim()}
          className="mt-4 w-full py-2.5 rounded-xl text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
          style={{ background: "linear-gradient(135deg, var(--brand-strong), var(--brand))" }}
        >
          {submitting ? "提交中…" : "提交反馈"}
        </button>
      </div>
    </div>
  )
}
