"use client"

/**
 * 知识库阅读页（/home/knowledge/<channel>/<slug>）。
 *
 * 版式参照 ~/Downloads/音标课程－英式发音.html 的阅读节奏：窄栏、段间距大、
 * 例句做成独立卡片（带朗读按钮）、小贴士用左侧色条区分。
 * 正文是 KnowledgeSection[]，不是 markdown —— 渲染器只认这四种字段。
 *
 * 2026-11 表现形式改版（方案A）追加：
 *  · 锚点目录（TOC）——桌面端吸附在右侧，移动端是文章头的可折叠块；
 *    滚动到哪一节，目录就高亮到哪一节（IntersectionObserver）。
 *  · 例句卡强化：accent 色朗读钮 + 「例句 EXAMPLE」小标，视觉上从正文里
 *    站出来 —— 这是知识库里唯一能「听」的东西，值得被看见。
 *  · 打开即登记已读（kb-read，localStorage），频道页卡片角标据此勾选。
 */
import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { ArrowLeft, ArrowRight, Check, Clock, Lightbulb, ListTree, Volume2 } from "lucide-react"
import { globalSpeak } from "@/lib/hooks/useTTSSettings"
import { toast } from "sonner"
import type { KnowledgeChannel } from "@/lib/knowledge-channels"
import type { LessonDetail } from "@/lib/knowledge-lessons"
import { markKbRead } from "./kb-read"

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

  // 目录项：只收有 heading 的节（validateKnowledgeContent 保证 heading 非空）；
  // 全篇都没有 heading 时不渲染目录块，短文不需要目录。
  const toc = useMemo(
    () =>
      lesson.sections
        .map((s, i) => ({ i, heading: s.heading }))
        .filter((x): x is { i: number; heading: string } => Boolean(x.heading)),
    [lesson.sections],
  )
  const [activeSec, setActiveSec] = useState<number | null>(null)
  const [tocOpen, setTocOpen] = useState(false)

  // 打开即登记已读 → 频道页卡片角标变「已读」（跨页生效，storage 事件同步）
  useEffect(() => {
    markKbRead(channel.key, lesson.slug)
  }, [channel.key, lesson.slug])

  // 目录高亮：滚动到哪节亮哪节。rootMargin 上方留 15%、下方截 75%，
  // 即「视口上部 10%–25% 这条带」里出现的节视为当前节。
  useEffect(() => {
    if (toc.length === 0) return
    const targets = toc
      .map((x) => document.getElementById(`kb-sec-${x.i}`))
      .filter((el): el is HTMLElement => Boolean(el))
    if (targets.length === 0) return
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActiveSec(Number(e.target.getAttribute("data-sec-index")))
        }
      },
      { rootMargin: "-15% 0px -75% 0px" },
    )
    for (const el of targets) io.observe(el)
    return () => io.disconnect()
  }, [toc])

  function scrollToSection(i: number) {
    document.getElementById(`kb-sec-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  async function speak(text: string) {
    const ok = await globalSpeak(text, { count: 1 })
    if (!ok) toast("浏览器未允许自动播放，点击页面后重试")
  }

  const tocPanel = (onPick?: () => void) => (
    <ol className="space-y-0.5">
      {toc.map(({ i, heading }) => (
        <li key={i}>
          <button
            type="button"
            onClick={() => {
              scrollToSection(i)
              onPick?.()
            }}
            className="w-full rounded-lg px-2.5 py-1.5 text-left text-[12px] leading-snug transition-colors"
            style={
              activeSec === i
                ? { background: accent.iconBg, color: accent.fg, fontWeight: 600 }
                : { color: "#64748b" }
            }
          >
            {heading}
          </button>
        </li>
      ))}
    </ol>
  )

  return (
    <div className="min-h-full bg-[#f6f8fb] px-[34px] pb-16 pt-8 max-sm:px-3.5 max-sm:pb-10 max-sm:pt-5">
      <div className="mx-auto flex w-full max-w-[1120px] items-start gap-6">
        <div className="min-w-0 flex-1">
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

            {/* 移动端目录：可折叠，默认收起 */}
            {toc.length > 0 && (
              <div className="mt-4 rounded-xl border border-[#e5eaf1] bg-[#f8fafc] xl:hidden">
                <button
                  type="button"
                  onClick={() => setTocOpen((v) => !v)}
                  aria-expanded={tocOpen}
                  className="flex w-full items-center gap-2 px-4 py-3 text-[13px] font-semibold text-[#334155]"
                >
                  <ListTree className="h-4 w-4" style={{ color: accent.fg }} />
                  本文目录（{toc.length} 节）
                  <ArrowRight
                    className={`ml-auto h-3.5 w-3.5 text-[#94a3b8] transition-transform ${tocOpen ? "rotate-90" : ""}`}
                  />
                </button>
                {tocOpen && <div className="px-2 pb-2">{tocPanel(() => setTocOpen(false))}</div>}
              </div>
            )}

            <div className="space-y-7 pt-6">
              {lesson.sections.map((section, i) => (
                <section key={i} id={`kb-sec-${i}`} data-sec-index={i} className="scroll-mt-6">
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
                    <div className="mt-4 overflow-hidden rounded-xl border border-[#e5eaf1]">
                      <div className="flex items-center gap-1.5 px-4 pt-2.5" style={{ color: accent.fg }}>
                        <Volume2 className="h-3.5 w-3.5" />
                        <small className="text-[10px] font-bold tracking-[0.12em]">例句 · EXAMPLE</small>
                      </div>
                      <div className="flex items-start gap-3 px-4 pb-3.5 pt-1.5">
                        <button
                          onClick={() => void speak(section.example!.en)}
                          title="朗读例句"
                          aria-label="朗读例句"
                          className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl transition-transform hover:scale-105 active:scale-95"
                          style={{ background: accent.iconBg, color: accent.fg }}
                        >
                          <Volume2 className="h-5 w-5" />
                        </button>
                        <div className="min-w-0">
                          <p className="text-[16px] font-semibold leading-snug text-foreground">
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

        {/* 桌面端目录：吸附右侧，随滚动高亮 */}
        {toc.length > 0 && (
          <aside className="sticky top-8 hidden w-56 shrink-0 rounded-2xl border border-[#e5eaf1] bg-card px-3 py-3 xl:block">
            <div className="mb-1.5 flex items-center gap-1.5 px-2.5 text-[11px] font-bold tracking-[0.06em] text-[#94a3b8]">
              <ListTree className="h-3.5 w-3.5" />
              本文目录
            </div>
            {tocPanel()}
            <div className="mt-2 flex items-center gap-1.5 border-t border-[#f1f5f9] px-2.5 pt-2.5 text-[11px] text-emerald-600">
              <Check className="h-3 w-3" />
              已自动记为已读
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
