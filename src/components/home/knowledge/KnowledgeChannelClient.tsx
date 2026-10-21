"use client"

/**
 * 频道页（/home/knowledge/<channel>）：频道头 + 文章列表。
 *
 * 视觉与 hub 同一套卡片语言（radius 16、#e5eaf1 边框、强调色只用在图标与
 * 小标），避免从 hub 点进来像换了个站。空态明确说「还在准备内容」而不是
 * 报错——四个落库频道上线初期确实是空的。
 */
import Link from "next/link"
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Clock,
  Coffee,
  Library,
  MessageSquare,
  Mic,
  Clock3,
} from "lucide-react"
import type { KnowledgeChannel } from "@/lib/knowledge-channels"
import type { LessonListItem } from "@/lib/knowledge-lessons"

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
        <header className="mb-6 flex items-start gap-4 rounded-2xl border border-[#e5eaf1] bg-card px-5 py-[22px] shadow-[0_5px_20px_rgba(15,23,42,0.04)]">
          <span
            className="grid h-12 w-12 shrink-0 place-items-center rounded-[13px]"
            style={{ background: accent.iconBg, color: accent.fg }}
          >
            <Icon className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-foreground">{channel.name}</h1>
              <span
                className="rounded-full px-2.5 py-1 text-[10px] font-bold"
                style={{ background: accent.pillBg, color: accent.pillFg }}
              >
                {lessons.length} 篇已发布
              </span>
            </div>
            <small className="mt-0.5 block text-[11px] font-bold tracking-[0.06em]" style={{ color: accent.fg }}>
              {channel.enTitle}
            </small>
            <p className="mt-2 text-[13px] leading-relaxed text-[#64748b]">{channel.description}</p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {channel.features.map((f) => (
                <span
                  key={f}
                  className="rounded-md border border-[#edf1f5] bg-[#f8fafc] px-[7px] py-[3px] text-[11px] text-[#475569]"
                >
                  {f}
                </span>
              ))}
            </div>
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
          <ul className="grid gap-3">
            {lessons.map((l) => (
              <li key={l.slug}>
                <Link
                  href={`/home/knowledge/${channel.key}/${l.slug}`}
                  className="group flex items-start gap-4 rounded-2xl border border-[#e5eaf1] bg-card px-5 py-4 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(15,23,42,0.07)]"
                >
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[15px] font-semibold text-foreground group-hover:text-[#2c5af4]">
                      {l.title}
                    </h2>
                    {l.summary && (
                      <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-[#64748b]">
                        {l.summary}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {l.tags.map((t) => (
                        <span
                          key={t}
                          className="rounded-md border border-[#edf1f5] bg-[#f8fafc] px-[7px] py-[2px] text-[11px] text-[#475569]"
                        >
                          {t}
                        </span>
                      ))}
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#94a3b8]">
                        <Clock className="h-3 w-3" />
                        约 {l.minutes} 分钟
                      </span>
                    </div>
                  </div>
                  <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-[#94a3b8] transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#2c5af4]" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
