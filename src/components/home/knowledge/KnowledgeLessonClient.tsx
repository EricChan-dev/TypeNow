"use client"

/**
 * 知识库阅读页（/home/knowledge/<channel>/<slug>）。
 *
 * 版式参照 ~/Downloads/音标课程－英式发音.html 的阅读节奏：窄栏、段间距大、
 * 例句做成独立卡片（带朗读按钮）、小贴士用左侧色条区分。
 * 正文是 KnowledgeSection[]，不是 markdown —— 渲染器只认这四种字段。
 */
import Link from "next/link"
import { ArrowLeft, ArrowRight, Clock, Lightbulb, Volume2 } from "lucide-react"
import { globalSpeak } from "@/lib/hooks/useTTSSettings"
import { toast } from "sonner"
import type { KnowledgeChannel } from "@/lib/knowledge-channels"
import type { LessonDetail } from "@/lib/knowledge-lessons"

export function KnowledgeLessonClient({
  channel,
  lesson,
  neighbors,
}: {
  channel: KnowledgeChannel
  lesson: LessonDetail
  neighbors: { prev: { slug: string; title: string } | null; next: { slug: string; title: string } | null }
}) {
  const accent = channel.accent

  async function speak(text: string) {
    const ok = await globalSpeak(text, { count: 1 })
    if (!ok) toast("浏览器未允许自动播放，点击页面后重试")
  }

  return (
    <div className="min-h-full bg-[#f6f8fb] px-[34px] pb-16 pt-8 max-sm:px-3.5 max-sm:pb-10 max-sm:pt-5">
      <div className="mx-auto w-full max-w-[760px]">
        <Link
          href={`/home/knowledge/${channel.key}`}
          className="mb-5 inline-flex items-center gap-1 text-xs font-medium text-[#64748b] transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回{channel.name}
        </Link>

        <article className="rounded-2xl border border-[#e5eaf1] bg-card px-7 py-8 shadow-[0_5px_20px_rgba(15,23,42,0.04)] max-sm:px-5 max-sm:py-6">
          <header className="border-b border-[#f1f5f9] pb-5">
            <small className="text-[11px] font-bold tracking-[0.06em]" style={{ color: accent.fg }}>
              {channel.enTitle}
            </small>
            <h1 className="mt-1.5 text-[26px] font-bold leading-snug text-foreground max-sm:text-[22px]">
              {lesson.title}
            </h1>
            {lesson.summary && (
              <p className="mt-2 text-sm leading-relaxed text-[#64748b]">{lesson.summary}</p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {lesson.tags.map((t) => (
                <span
                  key={t}
                  className="rounded-md border border-[#edf1f5] bg-[#f8fafc] px-[7px] py-[2px] text-[11px] text-[#475569]"
                >
                  {t}
                </span>
              ))}
              <span className="inline-flex items-center gap-1 text-[11px] text-[#94a3b8]">
                <Clock className="h-3 w-3" />
                约 {lesson.minutes} 分钟
              </span>
            </div>
          </header>

          <div className="space-y-7 pt-6">
            {lesson.sections.map((section, i) => (
              <section key={i}>
                {section.heading && (
                  <h2 className="mb-2.5 text-[17px] font-semibold text-foreground">
                    {section.heading}
                  </h2>
                )}

                {section.paragraphs?.map((p, j) => (
                  <p key={j} className="mb-3 text-[15px] leading-[1.85] text-[#334155] last:mb-0">
                    {p}
                  </p>
                ))}

                {section.example && (
                  <div className="mt-4 rounded-xl border border-[#e5eaf1] bg-[#f8fafc] px-4 py-3.5">
                    <div className="flex items-start gap-3">
                      <button
                        onClick={() => void speak(section.example!.en)}
                        title="朗读例句"
                        aria-label="朗读例句"
                        className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#dbe2ec] bg-card text-[#475569] transition-colors hover:border-[#93c5fd] hover:text-[#2563eb]"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>
                      <div className="min-w-0">
                        <p className="text-[15px] font-medium leading-snug text-foreground">
                          {section.example.en}
                        </p>
                        <p className="mt-1 text-[13px] leading-relaxed text-[#64748b]">
                          {section.example.zh}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {section.tip && (
                  <div className="mt-4 flex gap-2.5 rounded-xl border-l-[3px] bg-[#fffbeb] py-3 pl-3.5 pr-4" style={{ borderLeftColor: "#f59e0b" }}>
                    <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-[#d97706]" />
                    <p className="text-[13px] leading-relaxed text-[#78350f]">{section.tip}</p>
                  </div>
                )}
              </section>
            ))}
          </div>
        </article>

        {/* 上一篇 / 下一篇 */}
        <nav className="mt-4 grid gap-3 sm:grid-cols-2">
          {neighbors.prev ? (
            <Link
              href={`/home/knowledge/${channel.key}/${neighbors.prev.slug}`}
              className="group flex items-center gap-2.5 rounded-xl border border-[#e5eaf1] bg-card px-4 py-3 transition-colors hover:border-[#93c5fd]"
            >
              <ArrowLeft className="h-4 w-4 shrink-0 text-[#94a3b8] transition-transform group-hover:-translate-x-0.5" />
              <span className="min-w-0">
                <small className="block text-[11px] text-[#94a3b8]">上一篇</small>
                <span className="block truncate text-[13px] font-medium text-foreground">
                  {neighbors.prev.title}
                </span>
              </span>
            </Link>
          ) : (
            <span />
          )}
          {neighbors.next && (
            <Link
              href={`/home/knowledge/${channel.key}/${neighbors.next.slug}`}
              className="group flex items-center justify-end gap-2.5 rounded-xl border border-[#e5eaf1] bg-card px-4 py-3 text-right transition-colors hover:border-[#93c5fd]"
            >
              <span className="min-w-0">
                <small className="block text-[11px] text-[#94a3b8]">下一篇</small>
                <span className="block truncate text-[13px] font-medium text-foreground">
                  {neighbors.next.title}
                </span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-[#94a3b8] transition-transform group-hover:translate-x-0.5" />
            </Link>
          )}
        </nav>
      </div>
    </div>
  )
}
