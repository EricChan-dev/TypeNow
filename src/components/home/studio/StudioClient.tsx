"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { ExternalLink, Trash2, Upload } from "lucide-react"
import { track } from "@/lib/analytics"
import {
  STUDIO_RIGHTS_BASES,
  STUDIO_RIGHTS_LABELS,
  type StudioRightsBasis,
} from "@/lib/studio-rights"

/** 与服务端 STUDIO_MAX_CHARS / MAX_FILE_BYTES 保持同口径（前端不引入含 node:crypto 的 lib/studio）。 */
const CLIENT_MAX_CHARS = 45_000
const CLIENT_MIN_CHARS = 40
const CLIENT_MAX_FILE_BYTES = 10 * 1024 * 1024
const ACCEPTED_EXT = /\.(pdf|docx?|txt)$/i

function formatShortDate(iso: string): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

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
  /* 版权声明（设计稿 §9.1）。2026-11 用户要求默认「已获授权」并勾选，
     减少每次建课都要点两下的摩擦；用户仍可改成自制/公版或取消勾选，
     服务端校验逻辑不变。 */
  const [rightsBasis, setRightsBasis] = useState<StudioRightsBasis | "">("licensed")
  const [rightsClaimed, setRightsClaimed] = useState(true)
  const [busy, setBusy] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [dragOver, setDragOver] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  /** 解析等待计时器：实时展示耗时与阶段文案，缓解 10–40 秒同步解析的焦虑。 */
  useEffect(() => {
    if (!busy) {
      setElapsedSec(0)
      return
    }
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000)
    return () => window.clearInterval(timer)
  }, [busy])

  const busyStepText = !busy
    ? ""
    : elapsedSec < 5
      ? tab === "file"
        ? `正在提取文档内容…（已用 ${elapsedSec}s）`
        : `正在分段整理素材…（已用 ${elapsedSec}s）`
      : elapsedSec < 16
        ? `AI 正在拆句与翻译…（已用 ${elapsedSec}s）`
        : `正在标注逐词音标与词性，请稍候…（已用 ${elapsedSec}s）`

  function pickFile(f: File | null) {
    if (!f) return
    if (!ACCEPTED_EXT.test(f.name)) {
      setError("仅支持 PDF / Word（.doc/.docx）/ TXT 文件")
      return
    }
    if (f.size > CLIENT_MAX_FILE_BYTES) {
      setError("文件超过 10MB，请拆分后再上传")
      return
    }
    setError(null)
    setFile(f)
  }

  async function removeProject(id: string, projectTitle: string) {
    if (deletingId) return
    if (!window.confirm(`确定删除草稿「${projectTitle}」吗？删除后无法恢复。`)) return
    setDeletingId(id)
    try {
      const res = await fetch(`/api/studio/projects/${id}`, { method: "DELETE" })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        setError(data?.error ?? "删除失败，请重试")
        return
      }
      setProjects((prev) => prev.filter((p) => p.id !== id))
    } catch {
      setError("网络异常，删除失败")
    } finally {
      setDeletingId(null)
    }
  }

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
    // 版权闸门与服务端同一口径（服务端还会再校验一次，前端这层只是即时反馈）
    if (!rightsBasis) {
      setError("请先选择版权依据")
      return
    }
    if (!rightsClaimed) {
      setError("请先勾选版权声明")
      return
    }
    if (tab === "text" && text.trim().length < CLIENT_MIN_CHARS) {
      setError(`素材太短了，至少贴 ${CLIENT_MIN_CHARS} 字以上的完整内容进来`)
      return
    }
    if (tab === "text" && text.trim().length > CLIENT_MAX_CHARS) {
      setError(`单次最多解析 ${CLIENT_MAX_CHARS.toLocaleString()} 字，请拆分后再导入`)
      return
    }
    if (tab === "file" && !file) {
      setError("先选一个 PDF / Word / TXT 文件")
      return
    }
    setBusy(true)
    try {
      let res: Response
      if (tab === "file" && file) {
        const form = new FormData()
        form.append("title", title)
        form.append("rightsBasis", rightsBasis)
        form.append("rightsClaimed", "true")
        form.append("file", file)
        res = await fetch("/api/studio/projects", { method: "POST", body: form })
      } else {
        res = await fetch("/api/studio/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title, text, rightsBasis, rightsClaimed }),
        })
      }
      const data = (await res.json()) as {
        id?: string
        error?: string
        cacheHit?: boolean
        sentenceCount?: number
        llmCalls?: number
      }
      if (!res.ok || !data.id) {
        setError(data.error ?? "解析失败，请稍后重试")
        return
      }
      // 漏斗起点：创建成功才上报（失败不算一次孵化）
      track("studio_created", {
        sentences: data.sentenceCount ?? null,
        cacheHit: data.cacheHit ?? false,
        llmCalls: data.llmCalls ?? 0,
        rightsBasis,
      })
      router.push(`/home/studio/${data.id}`)
    } catch {
      setError("网络异常，请重试")
    } finally {
      setBusy(false)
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
          <div>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="把课文 / 单词表 / 文章粘进来（中英混排也行，AI 会挑出适合练的句子）"
              rows={7}
              className="studio-textarea"
            />
            <div className="studio-char-bar">
              <span
                className={
                  text.trim().length > CLIENT_MAX_CHARS
                    ? "is-over"
                    : text.trim().length > 0 && text.trim().length < CLIENT_MIN_CHARS
                      ? "is-short"
                      : undefined
                }
              >
                已输入 {text.trim().length.toLocaleString()} / {CLIENT_MAX_CHARS.toLocaleString()} 字
                {text.trim().length > 0 && text.trim().length < CLIENT_MIN_CHARS
                  ? `（至少还需 ${CLIENT_MIN_CHARS - text.trim().length} 字）`
                  : text.trim().length > CLIENT_MAX_CHARS
                    ? "（已超出单次上限，请拆分）"
                    : ""}
              </span>
            </div>
          </div>
        ) : (
          <div
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragOver(false)
              pickFile(e.dataTransfer.files?.[0] ?? null)
            }}
            className={`studio-drop${dragOver ? " is-drag" : ""}`}
          >
            <Upload size={20} aria-hidden="true" style={{ opacity: 0.65 }} />
            <b>{file ? file.name : dragOver ? "松手即可上传文件" : "点击选择或拖拽文件到这里"}</b>
            <span>
              {file ? `${(file.size / 1024 / 1024).toFixed(2)} MB · 点击更换` : "支持 PDF / Word / TXT，单文件 ≤ 10MB"}
            </span>
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.doc,.docx,.txt"
              className="hidden"
              onChange={(e) => {
                pickFile(e.target.files?.[0] ?? null)
                e.target.value = ""
              }}
            />
          </div>
        )}

        {/*
          视频课的口子不在孵化间：这里的产物是句子课（Course → Lesson → Sentence），
          视频课是另一种 content_type，得走我们这边上传。写在选择文件的下方，
          是因为用户真正会想「我传个 mp4 行不行」的时刻就是这里。
        */}
        <p className="studio-upload-note">
          课程孵化间暂不支持视频课上传，如有需要请联系客服。
        </p>

        {/*
          版权声明（设计稿 §9.1）。三选一 + 一句必须主动点的声明：
          `select` 而不是默认选中某一项 —— "默认已选"会让用户在没有意识的情况下
          替自己背书，这一格必须是被看见、被点过的。
        */}
        <div className="studio-rights">
          <div className="studio-rights-head">
            <b>素材版权</b>
            <span>必须确认后才能开始孵化</span>
          </div>
          <div className="studio-rights-row">
            <label htmlFor="studioRightsBasis" className="studio-rights-label">
              依据
            </label>
            <select
              id="studioRightsBasis"
              className="studio-select"
              value={rightsBasis}
              onChange={(e) => {
                setRightsBasis(e.target.value as StudioRightsBasis | "")
                // 选了就把上一次的版权报错清掉：否则勾完仍挂着「请先勾选」，
                // 用户会以为没生效。
                setError(null)
              }}
            >
              <option value="">请选择…</option>
              {STUDIO_RIGHTS_BASES.map((basis) => (
                <option key={basis} value={basis}>
                  {STUDIO_RIGHTS_LABELS[basis]}
                </option>
              ))}
            </select>
          </div>
          <label className="studio-rights-check">
            <input
              type="checkbox"
              checked={rightsClaimed}
              onChange={(e) => {
                setRightsClaimed(e.target.checked)
                setError(null)
              }}
            />
            <span>
              我确认我拥有该素材的版权，或已取得权利人授权；如涉及侵权，由我承担全部责任。
            </span>
          </label>
        </div>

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
          {busyStepText && <span className="studio-hint" style={{ marginLeft: 0 }}>{busyStepText}</span>}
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
            {projects.map((p) => {
              const canDelete = p.status !== "review" && p.status !== "approved"
              return (
                <li key={p.id} className="studio-project-item">
                  <Link href={`/home/studio/${p.id}`} className="studio-project-main">
                    <p className="studio-project-title">{p.title}</p>
                    <p className="studio-project-meta">
                      {p.sentenceCount} 句
                      {p.sourceName ? ` · ${p.sourceName}` : ""}
                      {p.updatedAt ? ` · ${formatShortDate(p.updatedAt)}` : ""}
                      {p.status === "rejected" && p.reviewNote ? ` · 驳回：${p.reviewNote}` : ""}
                    </p>
                  </Link>
                  <div className="studio-project-right">
                    <span className={`studio-badge is-${p.status}`}>{STATUS_LABEL[p.status]}</span>
                    {p.status === "approved" && p.courseId && (
                      <Link
                        href={`/home/courses/${p.courseId}`}
                        className="studio-btn is-small"
                        style={{ display: "inline-flex", alignItems: "center", gap: 4, textDecoration: "none" }}
                      >
                        去练习
                        <ExternalLink size={12} aria-hidden="true" />
                      </Link>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        className="studio-icon-btn is-del"
                        disabled={deletingId === p.id}
                        onClick={() => void removeProject(p.id, p.title)}
                        aria-label={`删除项目 ${p.title}`}
                        title="删除草稿"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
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
