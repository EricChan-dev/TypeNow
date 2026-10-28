"use client"

/**
 * 频道页（/home/knowledge/<channel>）：频道头 + 卡片流。
 *
 * 2026-11 表现形式改版（方案A·卡片流，参考多邻国首页/百词斩课程卡）：
 * 旧版是一行一条的文档列表，观感像文档站；改为图文卡片网格 ——
 * 每篇一张卡：accent 色图形区（emoji 大图标）+ 标题 + 摘要 + 标签 +
 * 阅读时长 + 已读勾选，支持标签筛选。emoji 取图见 kb-cards.ts，已读
 * 登记见 kb-read.ts（localStorage，不进库；正式学习进度留给方案B）。
 *
 * 视觉与 hub 同一套卡片语言（radius 16、#e5eaf1 边框、强调色只用在图标与
 * 小标），避免从 hub 点进来像换了个站。空态明确说「还在准备内容」而不是
 * 报错——四个落库频道上线初期确实是空的。
 */
import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Clock,
  Coffee,
  Library,
  MessageSquare,
  Mic,
  Clock3,
} from "lucide-react"
import type { KnowledgeChannel } from "@/lib/knowledge-channels"
import type { LessonListItem } from "@/lib/knowledge-lessons"
import { pickKnowledgeEmoji } from "./kb-cards"
import { getKbReadKeys, onKbReadChange } from "./kb-read"

const ICONS = {
  mic: Mic,
  clock: Clock3,
  book: BookOpen,
  library: Library,
  message: MessageSquare,
  coffee: Coffee,
} as const

export function KnowledgeChannelClient({
  channel,
  lessons,
}: {
  channel: KnowledgeChannel
  lessons: LessonListItem[]
}) {
  const Icon = ICONS[channel.icon]
  const accent = channel.accent

  // 已读集合：进页读一次 + 订阅变化（本页标记/其他标签页读完回来都刷新）
  const [readSet, setReadSet] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    const refresh = () => setReadSet(new Set(getKbReadKeys()))
    refresh()
    return onKbReadChange(refresh)
  }, [])

  // 标签筛选：全部 + 出现过的标签（按出现次数降序，同频按字序稳定排序）
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const tagCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const l of lessons) for (const t of l.tags) map.set(t, (map.get(t) ?? 0) + 1)
    return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh"))
  }, [lessons])
  const visible = activeTag ? lessons.filter((l) => l.tags.includes(activeTag)) : lessons
  const readCount = lessons.filter((l) => readSet.has(`${channel.key}/${l.slug}`)).length

  return (
    <div className="min-h-full bg-[#f6f8fb] px-[34px] pb-14 pt-8 max-sm:px-3.5 max-sm:pb-10 max-sm:pt-5">
      <div className="mx-auto w-full max-w-[1120px]">
        <Link
          href="/home/knowledge"
          className="mb-5 inline-flex items-center gap-1 text-xs font-medium text-[#64748b] transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回知识库
        </Link>

        {/* 频道头 */}
        <header className="mb-5 flex items-start gap-4 rounded-2xl border border-[#e5eaf1] bg-card px-5 py-[22px] shadow-[0_5px_20px_rgba(15,23,42,0.04)]">
          <span
            className="grid h-12 w-12 shrink-0 place-items-center rounded-[13px]"
            style={{ background: accent.iconBg, color: accent.fg }}
          >
            <Icon className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-foreground">{channel.name}</h1>
              <span
                className="rounded-full px-2.5 py-1 text-[10px] font-bold"
                style={{ background: accent.pillBg, color: accent.pillFg }}
              >
                {lessons.length} 篇已发布
              </span>
              {readCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-600">
                  <Check className="h-3 w-3" />
                  已读 {readCount}
                </span>
              )}
            </div>
            <small className="mt-0.5 block text-[11px] font-bold tracking-[0.06em]" style={{ color: accent.fg }}>
              {channel.enTitle}
            </small>
            <p className="mt-2 text-[13px] leading-relaxed text-[#64748b]">{channel.description}</p>
          </div>
        </header>

        {lessons.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#e5eaf1] bg-card py-16 text-center">
            <p className="text-sm font-medium text-[#475569]">这个频道还在准备内容</p>
            <p className="mt-1 text-xs text-[#64748b]">先去其他频道看看，或者在练习里遇到问题随时回来查</p>
            <Link
              href="/home/knowledge"
              className="mt-4 inline-flex items-center gap-1 rounded-lg bg-[#2c5af4] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#2450d8]"
            >
              看看其他频道
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : (
          <>
            {/* 标签筛选（多于 1 个标签才出现，单标签频道不用筛） */}
            {tagCounts.length > 1 && (
              <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="按标签筛选">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTag === null}
                  onClick={() => setActiveTag(null)}
                  className="rounded-full border px-3 py-1.5 text-xs font-medium transition-colors"
                  style={
                    activeTag === null
                      ? { background: accent.iconBg, color: accent.fg, borderColor: "transparent" }
                      : { background: "#fff", color: "#475569", borderColor: "#e5eaf1" }
                  }
                >
                  全部 {lessons.length}
                </button>
                {tagCounts.map(([tag, n]) => (
                  <button
                    key={tag}
                    type="button"
                    role="tab"
                    aria-selected={activeTag === tag}
                    onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                    className="rounded-full border px-3 py-1.5 text-xs font-medium transition-colors"
                    style={
                      activeTag === tag
                        ? { background: accent.iconBg, color: accent.fg, borderColor: "transparent" }
                        : { background: "#fff", color: "#475569", borderColor: "#e5eaf1" }
                    }
                  >
                    {tag} {n}
                  </button>
                ))}
              </div>
            )}

            {/* 卡片流：桌面 3 列 / 平板 2 列 / 手机 1 列 */}
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {visible.map((l) => {
                const read = readSet.has(`${channel.key}/${l.slug}`)
                return (
                  <li key={l.slug}>
                    <Link
                      href={`/home/knowledge/${channel.key}/${l.slug}`}
                      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#e5eaf1] bg-card transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(15,23,42,0.07)]"
                    >
                      {/* 图形区：accent 柔色底 + emoji 大图标 + 已读角标 */}
                      <div
                        className="relative flex h-[92px] items-center justify-center"
                        style={{ background: accent.iconBg }}
                      >
                        <span
                          aria-hidden="true"
                          className="select-none text-[44px] leading-none drop-shadow-sm transition-transform duration-200 group-hover:scale-110"
                        >
                          {pickKnowledgeEmoji({ slug: l.slug, title: l.title, tags: l.tags })}
                        </span>
                        {read && (
                          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-emerald-600 shadow-sm">
                            <Check className="h-3 w-3" />
                            已读
                          </span>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col px-4 pb-3.5 pt-3">
                        <h2 className="text-[15px] font-semibold leading-snug text-foreground group-hover:text-[#2c5af4]">
                          {l.title}
                        </h2>
                        {l.summary && (
                          <p className="mt-1.5 line-clamp-2 flex-1 text-[13px] leading-relaxed text-[#64748b]">
                            {l.summary}
                          </p>
                        )}
                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          {l.tags.slice(0, 2).map((t) => (
                            <span
                              key={t}
                              className="rounded-md border border-[#edf1f5] bg-[#f8fafc] px-[7px] py-[2px] text-[11px] text-[#475569]"
                            >
                              {t}
                            </span>
                          ))}
                          <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-[#94a3b8]">
                            <Clock className="h-3 w-3" />
                            约 {l.minutes} 分钟
                          </span>
                        </div>
                      </div>
                    </Link>
                  </li>
                )
              })}
            </ul>
            {visible.length === 0 && (
              <p className="rounded-2xl border border-dashed border-[#e5eaf1] bg-card py-10 text-center text-sm text-[#64748b]">
                这个标签下暂时没有内容
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}

