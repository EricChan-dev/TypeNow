"use client"

/**
 * 知识库 hub（/home/knowledge）。
 *
 * 版式（v2）：不再是 6 张大卡片平铺，改成「学习路径 + 分组列表」：
 *   · 顶部页头：标题 + 一句话 + 两个统计胶囊（频道数 / 课文数）；
 *   · 学习路径：六站横向排开，编号 01–06，从发音打底到开口表达；
 *   · 分组列表：打底（音标/时态/语法）、表达（词汇/句型/日常）两组，
 *     每行左图标 + 中信息 + 右篇数与箭头，比卡片更好扫读；
 *   · 底部会员升级条（不自建价格表，只作为入口）。
 *
 * 频道强调色仍来自注册表（lib/knowledge-channels.ts），用行内 style 传，
 * 因为颜色是动态值，写成 Tailwind class 会被静态扫描漏掉。
 */
import Link from "next/link"
import {
  ArrowRight,
  BookOpen,
  Clock3,
  Coffee,
  Crown,
  Library,
  MessageSquare,
  Mic,
  Sparkles,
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

/** 分组只存 key，文案始终从注册表取，避免两处维护 */
const GROUPS: { key: string; title: string; hint: string; channels: string[] }[] = [
  {
    key: "base",
    title: "打底",
    hint: "先把声音和规则弄准，后面才谈得上用",
    channels: ["phonetics", "tenses", "grammar"],
  },
  {
    key: "express",
    title: "表达",
    hint: "把学到的东西用出去，说得出、写得对",
    channels: ["vocabulary", "phrases", "daily"],
  },
]

const PATH_ORDER = ["phonetics", "tenses", "grammar", "vocabulary", "phrases", "daily"]

export function KnowledgeHubClient({ counts }: { counts: Record<string, number> }) {
  const byKey = new Map(KNOWLEDGE_CHANNELS.map((c) => [c.key, c]))
  const path = PATH_ORDER.map((k) => byKey.get(k)).filter(
    (c): c is KnowledgeChannel => Boolean(c),
  )
  const totalLessons = KNOWLEDGE_CHANNELS.reduce(
    (sum, ch) => sum + (ch.kind === "db" ? (counts[ch.key] ?? 0) : 0),
    0,
  )

  return (
    <div className="min-h-full bg-[#f6f8fb] px-[40px] pb-16 pt-[38px] max-sm:px-3.5 max-sm:pb-10 max-sm:pt-[22px]">
      <div className="mx-auto w-full max-w-[1120px]">
        {/* ── 页头 ── */}
        <header className="mb-[32px] flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.08em] text-[#64748b]">
              <Sparkles className="h-3.5 w-3.5 text-[#6366f1]" />
              SYSTEMATIC LEARNING
            </span>
            <h1 className="mb-2 mt-2.5 text-[32px] font-bold text-foreground max-sm:text-[26px]">
              知识库
            </h1>
            <p className="m-0 text-[14px] leading-[1.75] text-[#64748b]">
              把语法、词汇、句型、日常表达按体系收在一起，练到哪一环就查哪一环
            </p>
          </div>

          <div className="flex items-center gap-2 max-sm:gap-1.5">
            <Stat value={KNOWLEDGE_CHANNELS.length} unit="个频道" label="覆盖" />
            <Stat value={totalLessons} unit="篇课文" label="已上线" />
          </div>
        </header>

        {/* ── 学习路径 ── */}
        <section className="mb-8 rounded-2xl border border-[#e5eaf1] bg-card px-6 py-[24px] max-sm:px-4 max-sm:py-[18px]">
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <span className="text-[11px] font-bold tracking-[0.08em] text-[#64748b]">
              学习路径
            </span>
            <span className="text-[11.5px] text-[#94a3b8] max-sm:hidden">
              从发音打底，到开口表达 —— 六站按顺序走一遍
            </span>
          </div>

          <ol className="grid grid-cols-6 gap-2.5 max-lg:grid-cols-3 max-sm:grid-cols-2">
            {path.map((ch, i) => {
              const href =
                ch.kind === "external" ? (ch.href ?? "#") : `/home/knowledge/${ch.key}`
              return (
                <li key={ch.key}>
                  <Link
                    href={href}
                    className="group flex h-full items-center gap-2.5 rounded-xl border border-[#edf1f5] bg-[#fbfcfe] px-3 py-[11px] transition-[border-color,background] duration-150 hover:border-[#d7e2f5] hover:bg-card"
                  >
                    <span
                      className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[11px] font-bold"
                      style={{ background: ch.accent.iconBg, color: ch.accent.fg }}
                    >
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="min-w-0">
                      <em className="block truncate text-[12.5px] font-semibold not-italic text-foreground">
                        {ch.name}
                      </em>
                      <small className="block truncate text-[10px] text-[#94a3b8]">
                        {lessonBadge(ch, ch.kind === "db" ? (counts[ch.key] ?? 0) : 0)}
                      </small>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ol>
        </section>

        {/* ── 分组列表 ── */}
        <div className="space-y-9">
          {GROUPS.map((group) => (
            <section key={group.key}>
              <div className="mb-3.5 flex items-baseline gap-2.5">
                <h2 className="m-0 text-[16px] font-bold text-foreground">{group.title}</h2>
                <span className="text-[11.5px] text-[#94a3b8]">{group.hint}</span>
              </div>

              <div className="overflow-hidden rounded-2xl border border-[#e5eaf1] bg-card">
                {group.channels
                  .map((k) => byKey.get(k))
                  .filter((c): c is KnowledgeChannel => Boolean(c))
                  .map((ch) => (
                    <ChannelRow
                      key={ch.key}
                      channel={ch}
                      count={ch.kind === "db" ? (counts[ch.key] ?? 0) : 0}
                    />
                  ))}
              </div>
            </section>
          ))}
        </div>

        {/* ── 会员升级条 ── */}
        <Link
          href="/home/membership"
          className="mt-8 flex items-center justify-between gap-4 rounded-2xl border border-[#e5eaf1] bg-gradient-to-r from-[#eef2ff] to-[#f8fafc] px-6 py-[19px] transition-shadow hover:shadow-[0_10px_26px_rgba(15,23,42,0.06)]"
        >
          <span className="flex min-w-0 items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[#e0e7ff] bg-card text-[#4f46e5]">
              <Crown className="h-[18px] w-[18px]" />
            </span>
            <span className="min-w-0">
              <strong className="block truncate text-[13.5px] font-semibold text-foreground">
                升级会员解锁全部知识库内容
              </strong>
              <small className="mt-0.5 block truncate text-[11.5px] text-[#64748b]">
                会员可完整阅读语法、词汇、句型与日常英文频道
              </small>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-[12.5px] font-semibold text-[#4f46e5]">
            查看权益
            <ArrowRight className="h-4 w-4" />
          </span>
        </Link>
      </div>
    </div>
  )
}

function Stat({ value, unit, label }: { value: number; unit: string; label: string }) {
  return (
    <span className="flex items-baseline gap-1.5 rounded-full border border-[#e5eaf1] bg-card px-3.5 py-[7px]">
      <small className="text-[10.5px] text-[#94a3b8]">{label}</small>
      <strong className="text-[15px] font-bold text-foreground">{value}</strong>
      <span className="text-[11px] text-[#64748b]">{unit}</span>
    </span>
  )
}

function ChannelRow({ channel, count }: { channel: KnowledgeChannel; count: number }) {
  const Icon = ICONS[channel.icon]
  const accent = channel.accent
  const href = channel.kind === "external" ? (channel.href ?? "#") : `/home/knowledge/${channel.key}`

  return (
    <Link
      href={href}
      className="group flex items-start gap-5 border-t border-[#f1f5f9] px-6 py-[22px] transition-colors duration-150 first:border-t-0 hover:bg-[#f8fafc] max-sm:gap-3 max-sm:px-4 max-sm:py-4"
    >
      <span
        className="grid h-12 w-12 shrink-0 place-items-center rounded-[13px] max-sm:h-10 max-sm:w-10"
        style={{ background: accent.iconBg, color: accent.fg }}
      >
        <Icon className="h-[22px] w-[22px]" />
      </span>

      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <strong className="text-[16px] font-bold text-foreground">{channel.name}</strong>
          <small className="text-[10.5px] font-bold tracking-[0.06em]" style={{ color: accent.fg }}>
            {channel.enTitle}
          </small>
        </span>

        <span className="mt-1.5 block text-[13px] leading-[1.75] text-[#64748b]">
          {channel.description}
        </span>

        <span className="mt-3 flex flex-wrap gap-1.5 max-sm:hidden">
          {channel.features.map((f) => (
            <span
              key={f}
              className="rounded-md border border-[#edf1f5] bg-[#f8fafc] px-2 py-[3px] text-[11px] text-[#475569]"
            >
              {f}
            </span>
          ))}
        </span>
      </span>

      <span className="flex shrink-0 flex-col items-end gap-2 pt-0.5">
        <span
          className="rounded-full px-2.5 py-[3px] text-[10px] font-bold"
          style={{ background: accent.pillBg, color: accent.pillFg }}
        >
          {lessonBadge(channel, count)}
        </span>
        <span
          className="flex items-center gap-1 text-[12px] font-semibold max-sm:hidden"
          style={{ color: accent.fg }}
        >
          {channel.kind === "external" ? "开始学习" : "进入频道"}
          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1" />
        </span>
      </span>
    </Link>
  )
}
