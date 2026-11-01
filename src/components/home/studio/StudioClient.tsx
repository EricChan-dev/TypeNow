"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"

/**
 * 课程孵化间 · 工作台（列表 + 新建）。
 *
 * 交互取舍：
 * · 新建与解析合成一次请求 —— 用户点「开始孵化」后要的是草稿，不是一条"解析中"的空项目；
 * · 粘贴文本与上传文件共用同一个入口，用 Tab 切换 —— 老师手上要么是 Word/PDF，
 *   要么是直接复制的一段课文，两种习惯都要照顾；
 * · 解析是同步等待的（几片文本，通常 10–40 秒），期间显示分步文案而不是一个转圈：
 *   用户要知道"卡在哪一步"，否则会在第 20 秒关掉页面。
 */

interface ProjectRow {
  id: string
  title: string
  status: "draft" | "review" | "approved" | "rejected" | "failed"
  sentenceCount: number
  reviewNote: string | null
  courseId: string | null
  sourceName: string | null
  createdAt: string
  updatedAt: string
}

const STATUS_LABEL: Record<ProjectRow["status"], string> = {
  draft: "草稿",
  review: "审核中",
  approved: "已上架",
  rejected: "已驳回",
  failed: "解析失败",
}

export function StudioClient({ tier }: { tier: string }) {
  const router = useRouter()
  const [projects, setProjects] = useState<ProjectRow[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<"text" | "file">("text")
  const [title, setTitle] = useState("")
  const [text, setText] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState("")
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  /** 同 StudioEditor：取数放 .then 里，别在 effect 体内同步 setState。 */
  const load = useCallback(() => {
    return fetch("/api/studio/projects")
      .then(async (res) => (res.ok ? ((await res.json()) as { projects: ProjectRow[] }) : null))
      .then((data) => {
        if (data) setProjects(data.projects)
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function start() {
    setError(null)
    if (tab === "text" && text.trim().length < 40) {
      setError("素材太短了，至少贴一段完整的话进来")
      return
    }
    if (tab === "file" && !file) {
      setError("先选一个 PDF / Word / TXT 文件")
      return
    }
    setBusy(true)
    setStep("正在读取素材…")
    try {
      let res: Response
      if (tab === "file" && file) {
        const form = new FormData()
        form.append("title", title)
        form.append("file", file)
        setStep("正在解析文档…")
        res = await fetch("/api/studio/projects", { method: "POST", body: form })
      } else {
        setStep("AI 正在拆句、翻译、标注词性…")
        res = await fetch("/api/studio/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title, text }),
        })
      }
      const data = (await res.json()) as { id?: string; error?: string; cacheHit?: boolean }
      if (!res.ok || !data.id) {
        setError(data.error ?? "解析失败，请稍后重试")
        return
      }
      router.push(`/home/studio/${data.id}`)
    } catch {
      setError("网络异常，请重试")
    } finally {
      setBusy(false)
      setStep("")
    }
  }

  return (
    <div className="studio">
      <header>
        <h1 className="studio-h1">课程孵化间</h1>
        <p className="studio-lede">
          把一段课文、一份单词表、一篇文章变成能练的课：AI 拆句、翻译、标音标词性，
          你审一遍，提交后由我们上架。
        </p>
      </header>

      {/* 新建 */}
      <section className="studio-card">
        <div className="studio-tabs">
          <button
            type="button"
            onClick={() => setTab("text")}
            className={`studio-tab${tab === "text" ? " is-on" : ""}`}
          >
            粘贴文本
          </button>
          <button
            type="button"
            onClick={() => setTab("file")}
            className={`studio-tab${tab === "file" ? " is-on" : ""}`}
          >
            上传文档
          </button>
          <span className="studio-hint">PDF / Word / TXT，≤ 10MB</span>
        </div>

        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="课程名（可留空，用文件名）"
          className="studio-input"
        />

        {tab === "text" ? (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="把课文 / 单词表 / 文章粘进来（中英混排也行，AI 会挑出适合练的句子）"
            rows={7}
            className="studio-textarea"
          />
        ) : (
          <div
            onClick={() => fileRef.current?.click()}
            className="studio-drop"
          >
            <b>{file ? file.name : "点击选择文件"}</b>
            <span>
              {file ? `${(file.size / 1024 / 1024).toFixed(2)} MB` : "支持 PDF / Word / TXT"}
            </span>
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.doc,.docx,.txt"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
        )}

        {error && <p className="studio-error">{error}</p>}

        <div className="studio-row" style={{ marginTop: 14 }}>
          <button
            type="button"
            disabled={busy}
            onClick={() => void start()}
            className="studio-btn is-primary"
          >
            {busy ? "解析中…" : "开始孵化"}
          </button>
          {step && <span className="studio-hint">{step}</span>}
        </div>
      </section>

      {/* 我的项目 */}
      <section>
        <h2 className="studio-h1" style={{ fontSize: 15 }}>我的孵化项目</h2>
        {loading ? (
          <p className="studio-hint" style={{ marginLeft: 0 }}>加载中…</p>
        ) : projects.length === 0 ? (
          <div className="studio-drop" style={{ cursor: "default", minHeight: 96 }}>
            <span>还没有项目。上面贴一段课文试试。</span>
          </div>
        ) : (
          <ul className="studio-list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {projects.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/home/studio/${p.id}`}
                  className="studio-list-row"
                  style={{ gridTemplateColumns: "1fr auto", textDecoration: "none" }}
                >
                  <div>
                    <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600 }}>{p.title}</p>
                    <p style={{ margin: "2px 0 0", fontSize: 12, color: "var(--s-muted)" }}>
                      {p.sentenceCount} 句
                      {p.sourceName ? ` · ${p.sourceName}` : ""}
                      {p.status === "rejected" && p.reviewNote ? ` · ${p.reviewNote}` : ""}
                    </p>
                  </div>
                  <span className="studio-badge">{STATUS_LABEL[p.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="studio-foot">
        只上传你有权使用的素材（自制、已获授权或公版）。投稿课程会标注「会员投稿」，
        上架前由人工审核；如发现侵权可在课程页反馈，我们会下架处理。
        {tier === "free" ? "" : ""}
      </p>
    </div>
  )
}
