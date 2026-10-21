"use client"

/**
 * 排行榜（/home/leaderboard）。
 *
 * 竞品没有可直接照搬的排行榜页，这一版按「与 C/D 批复刻页同族」的视觉语言自建：
 * radius 16px、border #e5eaf1、#f6f8fb 底，强调色只用在领奖台（前三名）。
 *
 * 三个刻意的取舍：
 *   1. **切换即请求**，不做本地缓存：榜单随时在变，缓存只会让用户看到上一次
 *      的旧名次而不知道为什么。loading 用骨架而不是整页 spinner，切换不闪白屏。
 *   2. **「我的排名」常驻底部**，即使不在前 50 也显示名次：只给 top50 的话，
 *      绝大多数用户点进来只看到一堆陌生人，没有任何代入感。
 *   3. **只展示 name / avatar / 聚合值**，不暴露手机号等任何身份信息。
 */

/**
 * loading 是**派生值**而不是 state，理由与 lib/admin-fetch.ts 相同：
 * 在 effect 里先 `setLoading(true)` 再发请求，等于挂载/切换时多一轮渲染，
 * 而且会触发 react-hooks/set-state-in-effect。这里记住"已拿到的是哪个 query
 * 的结果"，`loading = 已加载的 key !== 当前 key`，一次渲染到位，
 * 也天然避免"筛选变了却还显示上一批数据"的中间态。
 */
import { useEffect, useMemo, useState } from "react"
import { Crown, Loader2, Medal, Timer, TrendingUp, Trophy } from "lucide-react"
import { toast } from "sonner"
import {
  LEADERBOARD_METRICS,
  LEADERBOARD_PERIODS,
  leaderboardValueLabel,
  type LeaderboardMetric,
  type LeaderboardPeriod,
} from "@/lib/leaderboard"

interface BoardEntry {
  rank: number
  userId: string
  name: string
  avatar: string | null
  value: number
}

interface BoardResponse {
  period: LeaderboardPeriod
  metric: LeaderboardMetric
  generatedAt: string
  windowStart: string
  top: BoardEntry[]
  me: { userId: string; rank: number | null; value: number; inBoard: boolean }
}

const PERIOD_LABEL: Record<LeaderboardPeriod, string> = { week: "周榜", month: "月榜" }
const METRIC_LABEL: Record<LeaderboardMetric, string> = {
  sentences: "练习句数",
  duration: "练习时长",
}

/** 前三名：金 / 银 / 铜。只在领奖台使用。 */
const PODIUM = [
  { bg: "#fffbeb", fg: "#b45309", icon: Crown },
  { bg: "#f1f5f9", fg: "#475569", icon: Medal },
  { bg: "#fff7ed", fg: "#9a5b32", icon: Medal },
]

export function LeaderboardClient() {
  const [metric, setMetric] = useState<LeaderboardMetric>("sentences")
  const [period, setPeriod] = useState<LeaderboardPeriod>("week")

  const query = useMemo(
    () => `/api/leaderboard?period=${period}&metric=${metric}`,
    [period, metric]
  )

  const [loaded, setLoaded] = useState<{ key: string; data: BoardResponse } | null>(null)
  const loading = loaded?.key !== query
  const data = loaded?.key === query ? loaded.data : undefined

  useEffect(() => {
    let cancelled = false
    const key = query

    // 骨架只在"还没有任何结果"时铺满；已有榜面时切换保持旧数据直到新数据到，
    // 避免每次点切换都整屏闪一下（loading 仍然为真，供「我的排名」显示"统计中"）。
    ;(async () => {
      try {
        const res = await fetch(key)
        const json = await res.json().catch(() => ({}))
        if (cancelled) return
        if (!res.ok) {
          toast.error(json?.error ?? "排行榜加载失败")
          return
        }
        setLoaded({ key, data: json as BoardResponse })
      } catch {
        if (!cancelled) toast.error("排行榜加载失败")
      }
    })()

    return () => {
      cancelled = true
    }
  }, [query])

  const top = data?.top ?? []
  const podium = top.slice(0, 3)
  const rest = top.slice(3)
  const me = data?.me

  // 领奖台按 2-1-3 站位，但 DOM 顺序保持 1-2-3：读屏与 Tab 顺序才对
  const podiumOrder = [1, 0, 2]

  return (
    <div className="min-h-full bg-[#f6f8fb] px-[34px] pb-14 pt-8 max-sm:px-3.5 max-sm:pb-10 max-sm:pt-5">
      <div className="mx-auto w-full max-w-[880px]">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.08em] text-[#64748b]">
              <TrendingUp className="h-3.5 w-3.5 text-[#6366f1]" />
              LEADERBOARD
            </span>
            <h1 className="mb-1 mt-2 text-[28px] font-bold text-foreground max-sm:text-[24px]">
              排行榜
            </h1>
            <p className="m-0 text-sm text-[#64748b]">
              {PERIOD_LABEL[period]}累计{METRIC_LABEL[metric]}，只显示前 50 名
            </p>
          </div>

          {/* 两组切换：先选"看什么"（指标），再选"看多久"（周期） */}
          <div className="flex flex-col items-end gap-2 max-sm:w-full max-sm:items-start">
            <PillSwitch
              options={LEADERBOARD_METRICS.map((m) => ({
                value: m,
                label: METRIC_LABEL[m],
                icon: m === "sentences" ? Trophy : Timer,
              }))}
              value={metric}
              onChange={setMetric}
            />
            <PillSwitch
              options={LEADERBOARD_PERIODS.map((p) => ({ value: p, label: PERIOD_LABEL[p] }))}
              value={period}
              onChange={setPeriod}
            />
          </div>
        </header>

        {!data ? (
          <BoardSkeleton />
        ) : top.length === 0 ? (
          <EmptyBoard period={period} />
        ) : (
          <>
            {/* 领奖台 */}
            <section className="mb-3 grid grid-cols-3 items-end gap-3 max-sm:grid-cols-1">
              {podiumOrder.map((slot) => {
                const entry = podium[slot]
                if (!entry) return <div key={`gap-${slot}`} aria-hidden />
                return (
                  <PodiumCard
                    key={entry.userId}
                    entry={entry}
                    metric={metric}
                    slot={slot}
                    isMe={me?.userId === entry.userId}
                  />
                )
              })}
            </section>

            {/* 4-50 名 */}
            {rest.length > 0 && (
              <section className="overflow-hidden rounded-2xl border border-[#e5eaf1] bg-card shadow-[0_5px_20px_rgba(15,23,42,0.04)]">
                {rest.map((entry, i) => (
                  <div
                    key={entry.userId}
                    className={`flex items-center gap-3 px-4 py-2.5 ${
                      i > 0 ? "border-t border-[#f1f5f9]" : ""
                    } ${me?.userId === entry.userId ? "bg-[#eff6ff]" : ""}`}
                  >
                    <span className="w-7 shrink-0 text-center text-[13px] font-bold text-[#94a3b8]">
                      {entry.rank}
                    </span>
                    <Avatar name={entry.name} avatar={entry.avatar} size={30} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
                      {entry.name}
                    </span>
                    <span className="shrink-0 text-[13px] font-semibold text-foreground">
                      {leaderboardValueLabel(metric, entry.value)}
                    </span>
                  </div>
                ))}
              </section>
            )}
          </>
        )}

        {/* 我的排名：常驻。未上榜也要把话说清楚，别只给一个空卡片 */}
        <section className="mt-3 flex items-center gap-3 rounded-2xl border border-[#e5eaf1] bg-gradient-to-r from-[#eef2ff] to-[#f8fafc] px-4 py-3.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#e0e7ff] bg-card text-[#4f46e5]">
            <Trophy className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <strong className="block text-[13px] font-semibold text-foreground">我的排名</strong>
            <small className="mt-0.5 block text-xs text-[#64748b]">
              {loading && !data
                ? "正在统计…"
                : me && me.rank !== null
                  ? `${PERIOD_LABEL[period]}第 ${me.rank} 名 · ${leaderboardValueLabel(metric, me.value)}`
                  : "本期还没有记录，练一句就上榜"}
            </small>
          </div>
          {me && me.rank !== null && !me.inBoard && (
            <span className="shrink-0 rounded-full bg-[#e0e7ff] px-2.5 py-1 text-[11px] font-semibold text-[#4f46e5]">
              榜外
            </span>
          )}
        </section>
      </div>
    </div>
  )
}

/** 胶囊切换器。手写而不是 antd Segmented：这一页不在 admin 里，不吃 antd 主题。 */
function PillSwitch<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string; icon?: React.ComponentType<{ className?: string }> }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="inline-flex rounded-full border border-[#e5eaf1] bg-card p-1">
      {options.map((opt) => {
        const active = opt.value === value
        const Icon = opt.icon
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={active}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              active ? "bg-[#2c5af4] text-white" : "text-[#64748b] hover:text-foreground"
            }`}
          >
            {Icon && <Icon className="h-3.5 w-3.5" />}
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

function Avatar({ name, avatar, size }: { name: string; avatar: string | null; size: number }) {
  if (avatar) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatar}
        alt=""
        width={size}
        height={size}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    )
  }
  // 无头像用昵称首字符占位，与站内其它地方一致（见 RefSidebar 用户区）
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full bg-[#dbeafe] font-bold text-[#2563eb]"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
      aria-hidden
    >
      {(name || "U")[0].toUpperCase()}
    </span>
  )
}

function PodiumCard({
  entry,
  metric,
  slot,
  isMe,
}: {
  entry: BoardEntry
  metric: LeaderboardMetric
  slot: number
  isMe: boolean
}) {
  const style = PODIUM[slot] ?? PODIUM[2]
  const Icon = style.icon
  // 第一名做得更高、头像更大，领奖台才有层次
  const first = slot === 0

  return (
    <div
      className={`relative flex flex-col items-center rounded-2xl border bg-card px-3 pb-4 transition-shadow hover:shadow-[0_10px_24px_rgba(15,23,42,0.07)] ${
        first ? "pt-7" : "pt-5"
      }`}
      style={{
        borderColor: isMe ? "#2c5af4" : "#e5eaf1",
        boxShadow: isMe ? "0 0 0 1px #2c5af4" : undefined,
      }}
    >
      <span
        className="absolute -top-3 grid place-items-center rounded-full border-2 border-white"
        style={{
          width: first ? 28 : 24,
          height: first ? 28 : 24,
          background: style.bg,
          color: style.fg,
        }}
        aria-hidden
      >
        <Icon className={first ? "h-4 w-4" : "h-3.5 w-3.5"} />
      </span>

      <Avatar name={entry.name} avatar={entry.avatar} size={first ? 56 : 46} />
      <strong className="mt-2 max-w-full truncate text-[13px] font-semibold text-foreground">
        {entry.name}
      </strong>
      <span className="mt-0.5 text-[11px] text-[#94a3b8]">第 {entry.rank} 名</span>
      <span className="mt-1.5 text-[15px] font-bold" style={{ color: style.fg }}>
        {leaderboardValueLabel(metric, entry.value)}
      </span>
    </div>
  )
}

function EmptyBoard({ period }: { period: LeaderboardPeriod }) {
  return (
    <div className="rounded-2xl border border-dashed border-[#e5eaf1] bg-card py-16 text-center">
      <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#f1f5f9] text-[#94a3b8]">
        <Trophy className="h-6 w-6" />
      </span>
      <p className="text-sm font-medium text-[#475569]">
        {PERIOD_LABEL[period]}还没有上榜记录
      </p>
      <p className="mt-1 text-xs text-[#64748b]">成为第一个吧 —— 练完一句就会出现在这里</p>
    </div>
  )
}

function BoardSkeleton() {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 items-end gap-3 max-sm:grid-cols-1">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-40 animate-pulse rounded-2xl border border-[#e5eaf1] bg-card"
            style={{ opacity: 0.7 - i * 0.15 }}
          />
        ))}
      </div>
      <div className="overflow-hidden rounded-2xl border border-[#e5eaf1] bg-card">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3">
            <div className="h-3 w-5 animate-pulse rounded bg-[#f1f5f9]" />
            <div className="h-7 w-7 animate-pulse rounded-full bg-[#f1f5f9]" />
            <div className="h-3 flex-1 animate-pulse rounded bg-[#f1f5f9]" />
            <div className="h-3 w-12 animate-pulse rounded bg-[#f1f5f9]" />
          </div>
        ))}
      </div>
      <div className="flex items-center justify-center gap-2 py-2 text-xs text-[#94a3b8]">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        正在统计榜单…
      </div>
    </div>
  )
}
