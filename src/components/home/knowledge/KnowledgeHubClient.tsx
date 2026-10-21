"use client"

/**
 * 知识库 hub（/home/knowledge）。
 *
 * 视觉照 ~/Downloads/知识库 - 句游英语_files/knowledge-home.css 的存档版式复刻：
 * 1120px 容器、#f6f8fb 底、6 张 min-height 342px 的频道卡（radius 16、右下角
 * 水印 emoji、hover 上浮 5px）、左下「NEW」角标与底部会员 CTA 条。
 * 卡片文案、特性、篇数全部自产；音标/时态两卡直接跳既有页面。
 *
 * 这里只用行内 style 传频道强调色：颜色来自注册表（lib/knowledge-channels.ts），
 * 是动态值，写成 Tailwind class 会被静态扫描漏掉。
 */
import Link from "next/link"
import {
  ArrowRight,
  BookOpen,
  Clock3,
  Coffee,
  Library,
  MessageSquare,
  Mic,
  Sparkles,
  Crown,
} from "lucide-react"
import type { KnowledgeChannel } from "@/lib/knowledge-channels"
import { KNOWLEDGE_CHANNELS, lessonBadge } from "@/lib/knowledge-channels"

const ICONS = {
  mic: Mic,
  clock: Clock3,
  book: BookOpen,
  library: Library,
  message: MessageSquare,
  coffee: Coffee,
} as const

export function KnowledgeHubClient({ counts }: { counts: Record<string, number> }) {
  const total = KNOWLEDGE_CHANNELS.length

  return (
    <div className="min-h-full bg-[#f6f8fb] px-[34px] pb-14 pt-[34px] max-sm:px-3.5 max-sm:pb-10 max-sm:pt-[22px]">
      <div className="mx-auto w-full max-w-[1120px]">
        {/* hero：eyebrow + h1 32px + 副文案 + 右侧统计胶囊 */}
        <header className="mb-7 flex items-end justify-between max-sm:flex-col max-sm:items-start max-sm:gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.08em] text-[#64748b]">
              <Sparkles className="h-3.5 w-3.5 text-[#6366f1]" />
              SYSTEMATIC LEARNING
            </span>
            <h1 className="mb-1.5 mt-2 text-[32px] font-bold text-foreground max-sm:text-[26px]">
              知识库
            </h1>
            <p className="m-0 text-sm text-[#64748b]">
              把语法、词汇、句型、日常表达按体系收在一起，练到哪一环就查哪一环
            </p>
          </div>
          <div className="flex items-baseline gap-1.5 rounded-full border border-[#e5eaf1] bg-card px-4 py-[9px] shadow-[0_2px_8px_rgba(15,23,42,0.03)]">
            <strong className="text-xl text-foreground">{total}</strong>
            <span className="text-xs text-[#64748b]">核心模块</span>
          </div>
        </header>

        {/* 6 张频道卡 */}
        <section
          className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))] gap-5 max-sm:grid-cols-1 max-sm:gap-3.5"
          aria-label="知识库频道"
        >
          {KNOWLEDGE_CHANNELS.map((ch) => (
            <ChannelCard
              key={ch.key}
              channel={ch}
              count={ch.kind === "db" ? (counts[ch.key] ?? 0) : 0}
            />
          ))}
        </section>

        {/* 会员 CTA：不自建价格表，只作为升级入口 */}
        <Link
          href="/home/membership"
          className="mt-6 flex items-center justify-between gap-4 rounded-2xl border border-[#e5eaf1] bg-gradient-to-r from-[#eef2ff] to-[#f8fafc] px-5 py-4 transition-shadow hover:shadow-[0_10px_26px_rgba(15,23,42,0.06)]"
        >
          <span className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#e0e7ff] bg-card text-[#4f46e5]">
              <Crown className="h-5 w-5" />
            </span>
            <span>
              <strong className="block text-sm font-semibold text-foreground">
                升级会员解锁全部知识库内容
              </strong>
              <small className="mt-0.5 block text-xs text-[#64748b]">
                会员可完整阅读语法、词汇、句型与日常英文频道
              </small>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-[13px] font-semibold text-[#4f46e5]">
            查看权益
            <ArrowRight className="h-4 w-4" />
          </span>
        </Link>
      </div>
    </div>
  )
}

function ChannelCard({ channel, count }: { channel: KnowledgeChannel; count: number }) {
  const Icon = ICONS[channel.icon]
  const accent = channel.accent
  const href = channel.kind === "external" ? (channel.href ?? "#") : `/home/knowledge/${channel.key}`
  const actionLabel = channel.kind === "external" ? "开始学习" : "进入频道"

  return (
    <Link
      href={href}
      className="group relative flex min-h-[342px] flex-col overflow-hidden rounded-2xl border border-[#e5eaf1] bg-card px-5 py-[22px] shadow-[0_5px_20px_rgba(15,23,42,0.04)] transition-[transform,box-shadow] duration-250 hover:-translate-y-[5px] hover:shadow-[0_16px_30px_rgba(15,23,42,0.08)] max-sm:min-h-[320px] max-sm:px-[17px] max-sm:py-[19px]"
    >
      {/* 右下角水印 */}
      <span
        aria-hidden
        className="pointer-events-none absolute -bottom-[18px] -right-[14px] rotate-[-12deg] text-[150px] leading-none opacity-[0.045]"
      >
        {channel.watermark}
      </span>

      <div className="mb-4 flex items-center justify-between">
        <span
          className="grid h-12 w-12 place-items-center rounded-[13px]"
          style={{ background: accent.iconBg, color: accent.fg }}
        >
          <Icon className="h-6 w-6" />
        </span>
        <span
          className="rounded-full px-2.5 py-1 text-[10px] font-bold"
          style={{ background: accent.pillBg, color: accent.pillFg }}
        >
          {lessonBadge(channel, count)}
        </span>
      </div>

      <h2 className="relative mb-[3px] text-xl font-bold text-foreground">{channel.name}</h2>
      <small
        className="text-[11px] font-bold tracking-[0.06em]"
        style={{ color: accent.fg }}
      >
        {channel.enTitle}
      </small>

      <p className="mb-3 mt-3.5 min-h-[40px] text-[13px] leading-[1.55] text-[#64748b]">
        {channel.description}
      </p>

      <div className="mb-3.5 flex flex-wrap gap-1.5">
        {channel.features.map((f) => (
          <span
            key={f}
            className="rounded-md border border-[#edf1f5] bg-[#f8fafc] px-[7px] py-[3px] text-[11px] text-[#475569]"
          >
            {f}
          </span>
        ))}
      </div>

      <span
        className="relative mt-auto inline-flex items-center gap-1.5 border-t border-[#f1f5f9] pt-3.5 text-[13px] font-semibold"
        style={{ color: accent.fg }}
      >
        {actionLabel}
        <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
      </span>
    </Link>
  )
}
