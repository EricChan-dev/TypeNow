"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { track } from "@/lib/analytics"
import {
  STUDIO_RIGHTS_BASES,
  STUDIO_RIGHTS_LABELS,
  type StudioRightsBasis,
} from "@/lib/studio-rights"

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
    // 版权闸门与服务端同一口径（服务端还会再校验一次，前端这层只是即时反馈）
    if (!rightsBasis) {
      setError("请先选择版权依据")
      return
    }
    if (!rightsClaimed) {
      setError("请先勾选版权声明")
      return
    }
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
        form.append("rightsBasis", rightsBasis)
        form.append("rightsClaimed", "true")
        form.append("file", file)
        setStep("正在解析文档…")
        res = await fetch("/api/studio/projects", { method: "POST", body: form })
      } else {
        setStep("AI 正在拆句、翻译、标注词性…")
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
