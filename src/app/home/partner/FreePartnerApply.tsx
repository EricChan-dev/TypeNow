"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"

/**
 * 「申请免费开通推广权益」。
 *
 * 存在的理由不是体验，是合规：现在的产品结构是「付 ¥699 合伙人才有推广资格」，
 * 而《禁止传销条例》第七条(二)禁止「变相交纳费用…取得加入或者发展其他人员加入的
 * 资格」。让这一条不成立的关键，是**真的存在一条不付费也能拿到资格的路径** ——
 * 只要它在，「费用」就不再是取得资格的对价，而是终身会员（真实内容权益）的对价。
 *
 * 所以这个入口不能做成"看起来很便宜"的营销位，也不能藏到用户找不到的地方：
 * 它必须可点、可用、有反馈，运营在后台按 `source='partner-apply'` 处理。
 * 审核通过后由运营把 users.is_partner 置 1（见 api/admin/users/[id] 的 isPartner）。
 *
 * ── 2026-11-02：从「一键申请」改成「提交材料」 ──────────────────────────────
 *
 * 原来点一下就把申请发出去了，后台只有一行"用户申请免费获得推广权益"，运营
 * 没有判断依据，实际只能全批或全拒。现在要求填写推广意愿与推广能力，并可附
 * 截图（`api/partner/apply` 的注释里有完整理由与边界）。
 *
 * 校验在前端做一遍、服务端再做一遍：前端只为即时反馈，**不能**当安全边界
 * （`fetch` 可以绕过这个组件直接打接口）。
 */

/** 与服务端 `lib/partner-apply-files` 的常量保持一致（那边是权威）。 */
const NOTE_MIN = 10
const NOTE_MAX = 2000
const IMAGE_MAX_BYTES = 2 * 1024 * 1024
const IMAGE_MAX_COUNT = 3
const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/gif"]

const labelStyle = { fontSize: 13, color: "var(--ink-3, #8a8f98)" } as const

export function FreePartnerApply() {
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [note, setNote] = useState("")
  const [files, setFiles] = useState<File[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)

  // 样式全部内联：本页 CSS 是抽取产物（partner-recruit.css，选择器收敛在
  // .home-ref-shell 下），为新组件加类名就得改生成物，不值得。
  if (done) {
    return (
      <p style={{ marginTop: 12, fontSize: 13, color: "var(--ink-3, #8a8f98)" }}>
        申请已提交。我们会在 1~3 个工作日内审核，结果以站内通知告知。
      </p>
    )
  }

  const pickFiles = (picked: FileList | null) => {
    if (!picked?.length) return
    const next: File[] = []
    for (const f of Array.from(picked)) {
      if (!ACCEPTED.includes(f.type)) {
        toast.error("截图仅支持 JPEG / PNG / WebP / GIF")
        return
      }
      if (f.size > IMAGE_MAX_BYTES) {
        toast.error("单张截图不能超过 2MB")
        return
      }
      next.push(f)
    }
    const merged = [...files, ...next].slice(0, IMAGE_MAX_COUNT)
    if (files.length + next.length > IMAGE_MAX_COUNT) {
      toast.info(`最多上传 ${IMAGE_MAX_COUNT} 张截图，多余的已忽略`)
    }
    setFiles(merged)
    // 重置原生 input：否则同一个文件再选一次不会触发 change。
    if (fileInputRef.current) fileInputRef.current.value = ""
  }

  const removeAt = (index: number) => setFiles(files.filter((_, i) => i !== index))

  const submit = async () => {
    if (submitting) return
    const trimmed = note.trim()
    if (trimmed.length < NOTE_MIN) {
      toast.error(`请先说明你的推广意愿与推广能力（不少于 ${NOTE_MIN} 个字）`)
      return
    }
    if (trimmed.length > NOTE_MAX) {
      toast.error(`说明不能超过 ${NOTE_MAX} 字`)
      return
    }

    setSubmitting(true)
    try {
      const form = new FormData()
      form.append("note", trimmed)
      for (const f of files) form.append("images", f)

      // 注意：**不要**手动设置 Content-Type —— 浏览器要自己加 multipart 的
      // boundary，手写成 "multipart/form-data" 会导致服务端解析失败。
      const res = await fetch("/api/partner/apply", { method: "POST", body: form })
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; code?: string; attachments?: number }
        | null
      if (res.ok && body?.ok) {
        setDone(true)
        toast.success("申请已提交，审核通过后会通知你")
        return
      }
      if (body?.code === "already_partner") {
        toast.info("你已经拥有推广权益，无需申请")
        setDone(true)
        return
      }
      toast.error(body?.error || "提交失败，请稍后重试")
    } catch {
      toast.error("网络异常，请稍后重试")
    } finally {
      setSubmitting(false)
    }
  }

  if (!open) {
    return (
      <p style={{ marginTop: 12, fontSize: 13, color: "var(--ink-3, #8a8f98)" }}>
        不想付费开通？
        <button
          type="button"
          onClick={() => setOpen(true)}
          style={{
            background: "none",
            border: "none",
            padding: "0 2px",
            font: "inherit",
            color: "inherit",
            textDecoration: "underline",
            textUnderlineOffset: 3,
            cursor: "pointer",
          }}
        >
          申请免费获得推广权益
        </button>
        （人工审核，需要提交简单材料，不影响任何学习权益）
      </p>
    )
  }

  return (
    <div
      style={{
        marginTop: 12,
        padding: 12,
        border: "1px solid rgba(128,128,128,0.28)",
        borderRadius: 10,
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={labelStyle}>
        请说明你的<strong>推广意愿</strong>与<strong>推广能力</strong>：打算在哪个渠道推广
        （社群 / 公众号 / 小红书 / 朋友圈…）、大概能触达多少人、以往有没有类似经验。
        可以附上社群或账号截图（最多 {IMAGE_MAX_COUNT} 张，每张 2MB 以内）。
      </div>

      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={5}
        maxLength={NOTE_MAX}
        placeholder={"例如：我是英语老师，手上有 3 个家长群共约 600 人，平时会分享学习资料；\n计划每周推 1~2 次，可以附群规模截图。"}
        style={{
          width: "100%",
          boxSizing: "border-box",
          padding: 8,
          borderRadius: 8,
          border: "1px solid rgba(128,128,128,0.35)",
          background: "transparent",
          color: "inherit",
          font: "inherit",
          fontSize: 13,
          resize: "vertical",
        }}
      />
      <div style={{ ...labelStyle, textAlign: "right" }}>
        {note.trim().length} / {NOTE_MAX}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED.join(",")}
          multiple
          onChange={(e) => pickFiles(e.target.files)}
          style={{ display: "none" }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={files.length >= IMAGE_MAX_COUNT}
          style={{
            fontSize: 13,
            padding: "4px 10px",
            borderRadius: 8,
            border: "1px solid rgba(128,128,128,0.35)",
            background: "transparent",
            color: "inherit",
            cursor: files.length >= IMAGE_MAX_COUNT ? "not-allowed" : "pointer",
          }}
        >
          添加截图（{files.length}/{IMAGE_MAX_COUNT}）
        </button>
        {files.map((f, i) => (
          <span
            key={`${f.name}-${i}`}
            style={{
              fontSize: 12,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "2px 8px",
              borderRadius: 999,
              background: "rgba(128,128,128,0.14)",
            }}
          >
            {f.name.length > 18 ? `${f.name.slice(0, 18)}…` : f.name}
            <button
              type="button"
              onClick={() => removeAt(i)}
              aria-label={`移除 ${f.name}`}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                color: "inherit",
                cursor: "pointer",
                lineHeight: 1,
              }}
            >
              ×
            </button>
          </span>
        ))}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button
          type="button"
          onClick={submit}
          disabled={submitting}
          style={{
            fontSize: 13,
            padding: "6px 14px",
            borderRadius: 8,
            border: "none",
            background: "var(--accent, #3b82f6)",
            color: "#fff",
            cursor: submitting ? "progress" : "pointer",
          }}
        >
          {submitting ? "提交中…" : "提交申请"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={submitting}
          style={{
            background: "none",
            border: "none",
            padding: 0,
            font: "inherit",
            fontSize: 13,
            color: "inherit",
            opacity: 0.7,
            cursor: "pointer",
          }}
        >
          取消
        </button>
      </div>
    </div>
  )
}
