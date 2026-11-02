"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"

/**
 * 课程孵化间 · 审校台。
 *
 * 目标写在设计稿里：**平均 15 秒审完一句**。所以这一屏刻意做得像"表格"而不是
 * "表单" —— 每句一行，英文和中文各一个输入框，纵向滚一遍就能改完；
 * 句子太多时用户不会逐个点开。
 *
 * 三个必须随时可见的信息：
 *   ① 质量关卡（发布前全绿才能提交）—— 放在顶部，不藏在弹窗里；
 *   ② 驳回原因（如果有）—— 用户回来第一眼要知道改什么；
 *   ③ 当前状态 —— 审核中/已上架时整个编辑区锁住，避免"改了但没生效"的误解。
 */

interface StudioWord {
  english: string
  chinese: string
  phonetic: string
  pos: string
}

interface StudioSentence {
  english: string
  chinese: string
  difficulty: number
  words: StudioWord[]
}

interface CheckItem {
  id: string
  label: string
  ok: boolean
  detail: string
}

interface ProjectDetail {
  id: string
  title: string
  status: "draft" | "review" | "approved" | "rejected" | "failed"
  sourceName: string | null
  sentenceCount: number
  sentences: StudioSentence[]
  reviewNote: string | null
  courseId: string | null
  cacheHit: number
  llmCalls: number
}

const STATUS_LABEL: Record<ProjectDetail["status"], string> = {
  draft: "草稿",
  review: "审核中",
  approved: "已上架",
  rejected: "已驳回",
  failed: "解析失败",
}

export function StudioEditor({ id }: { id: string }) {
  const router = useRouter()
  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [checks, setChecks] = useState<CheckItem[]>([])
  const [ready, setReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  /**
   * 取项目详情。
   *
   * 注意这里刻意写成 `.then()` 而不是 `await`：在 effect 里同步 setState 会触发
   * 额外的渲染轮次，项目的 ESLint（react-hooks/set-state-in-effect）会直接报错。
   * 放进回调里就只是"一次异步结果落地"，语义也更贴切。
   */
  const load = useCallback(() => {
    return fetch(`/api/studio/projects/${id}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("项目不存在或无权访问")
        return (await res.json()) as { project: ProjectDetail; ready: boolean }
      })
      .then((data) => {
        setProject(data.project)
        setReady(data.ready)
        setLoading(false)
      })
      .catch(() => {
        setError("项目不存在或无权访问")
        setLoading(false)
      })
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  const locked = project?.status === "review" || project?.status === "approved"

  const editable = useMemo(
    () => (project ? project.sentences : []),
    [project],
  )

  function patchSentence(index: number, patch: Partial<StudioSentence>) {
    setProject((prev) => {
      if (!prev) return prev
      const next = [...prev.sentences]
      next[index] = { ...next[index], ...patch }
      return { ...prev, sentences: next }
    })
  }

  async function save(): Promise<boolean> {
    if (!project) return false
    setSaving(true)
    setError(null)
    setMessage(null)
    try {
      const res = await fetch(`/api/studio/projects/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: project.title, sentences: project.sentences }),
      })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) {
        setError(data.error ?? "保存失败")
        return false
      }
      setMessage("已保存")
      return true
    } catch {
      setError("网络异常，请重试")
      return false
    } finally {
      setSaving(false)
    }
  }

  async function submit() {
    if (!(await save())) return
    setSaving(true)
    try {
      const res = await fetch(`/api/studio/projects/${id}/submit`, { method: "POST" })
      const data = (await res.json()) as { error?: string; checks?: CheckItem[] }
      if (!res.ok) {
        setError(data.error ?? "提交失败")
        if (data.checks) setChecks(data.checks)
        return
      }
      setMessage("已提交审核，通过后会出现在课程库里")
      router.refresh()
      await load()
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="studio studio-hint" style={{ marginLeft: 0 }}>加载中…</div>
  }
  if (!project) {
    return <div className="studio studio-error">{error}</div>
  }

  return (
    <div className="studio">
      <div className="studio-row" style={{ marginBottom: 14 }}>
        <input
          value={project.title}
          disabled={locked}
          onChange={(e) => setProject({ ...project, title: e.target.value })}
          className="studio-input studio-title-input"
        />
        <span className="studio-badge">{STATUS_LABEL[project.status]}</span>
        <span className="studio-hint" style={{ marginLeft: 0 }}>
          {project.sentences.length} 句
          {project.cacheHit ? " · 命中素材缓存" : project.llmCalls ? ` · AI 调用 ${project.llmCalls} 次` : ""}
        </span>
      </div>

      {project.status === "rejected" && project.reviewNote && (
        <div className="studio-card" style={{ borderColor: "#e11d48", padding: "10px 12px" }}>
          审核意见：{project.reviewNote}
        </div>
      )}

      {project.status === "approved" && (
        <div className="studio-card" style={{ borderColor: "#10b981", padding: "10px 12px" }}>
          已上架，可在课程库里看到。要改内容请新建一个项目。
        </div>
      )}

      {/* 质量关卡 */}
      <div className="studio-card" style={{ padding: 12 }}>
        <div className="studio-row" style={{ gap: 8, fontSize: 13, fontWeight: 600 }}>
          发布前检查
          <span className={`text-xs ${ready ? "text-emerald-600" : "text-amber-600"}`}>
            {ready ? "全部通过" : "还有未通过项"}
          </span>
        </div>
        <ul className="studio-check">
          {(checks.length > 0 ? checks : [
            { id: "pending", label: "点「提交审核」后显示逐条检查结果", ok: true, detail: "" },
          ]).map((c) => (
            <li key={c.id}>
              <span className={c.ok ? "ok" : "bad"}>{c.ok ? "✓" : "!"}</span> {c.label}
              {c.detail && <span style={{ color: "var(--s-muted)" }}>（{c.detail}）</span>}
            </li>
          ))}
        </ul>
      </div>

      {/* 句子列表 */}
      <div className="studio-list">
        <div className="studio-list-head">
          <span>#</span>
          <span>英文（原文）</span>
          <span>中文</span>
        </div>
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {editable.map((s, i) => (
            <li key={i} className="studio-list-row">
              <span className="idx">{i + 1}</span>
              <textarea
                value={s.english}
                disabled={locked}
                onChange={(e) => patchSentence(i, { english: e.target.value })}
                rows={2}
                className="studio-textarea"
                style={{ minHeight: 52 }}
              />
              <textarea
                value={s.chinese}
                disabled={locked}
                onChange={(e) => patchSentence(i, { chinese: e.target.value })}
                rows={2}
                className="studio-textarea"
                style={{ minHeight: 52 }}
              />
            </li>
          ))}
        </ul>
      </div>

      {error && <p className="studio-error">{error}</p>}
      {message && <p className="studio-ok">{message}</p>}

      {!locked && (
        <div className="studio-sticky studio-row">
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="studio-btn"
          >
            保存
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void submit()}
            className="studio-btn is-primary"
          >
            保存并提交审核
          </button>
          <span className="studio-hint" style={{ marginLeft: 0 }}>
            提交后由人工审核，通过即上架；被驳回可以在这里改完再提交。
          </span>
        </div>
      )}
    </div>
  )
}
