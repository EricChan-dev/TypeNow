/**
 * 排行榜（/home/leaderboard）。
 *
 * 2026-10：**暂未开放**。当前练习数据量还太少，榜单撑不起来 ——
 * 上线反而会让绝大多数用户只看到一片空白或一堆陌生人名，体验为负。
 * 等数据量上来后再放开；原周/月 × 句数/时长的完整实现见 git 历史
 * （本文件被替换前的版本），后端 /api/leaderboard 仍保留可用。
 *
 * 文案按需求只保留「暂未开放」。
 */

import { Hourglass, TrendingUp } from "lucide-react"

export function LeaderboardClient() {
  return (
    <div className="min-h-full bg-[#f6f8fb] px-[34px] pb-14 pt-8 max-sm:px-3.5 max-sm:pb-10 max-sm:pt-5">
      <div className="mx-auto w-full max-w-[880px]">
        <header className="mb-5">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.08em] text-[#64748b]">
            <TrendingUp className="h-3.5 w-3.5 text-[#6366f1]" />
            LEADERBOARD
          </span>
          <h1 className="mb-1 mt-2 text-[28px] font-bold text-foreground max-sm:text-[24px]">
            排行榜
          </h1>
        </header>

        <div className="rounded-2xl border border-dashed border-[#e5eaf1] bg-card py-16 text-center max-sm:py-12">
          <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#f1f5f9] text-[#94a3b8]">
            <Hourglass className="h-6 w-6" />
          </span>
          <p className="text-[15px] font-semibold text-[#475569]">暂未开放</p>
        </div>
      </div>
    </div>
  )
}
