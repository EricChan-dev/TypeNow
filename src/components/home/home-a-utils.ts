import type { MemberTier } from "@/lib/pricing"

// 以下接口与工具函数逐行拷贝自 src/components/home/HomeClient.tsx（41-117 行），
// 供套A贴纸版各区块组件（HomeClientA / HomeClientAParts1 / HomeClientAParts2）
// 共享；旧版继续用其文件内私有副本，互不影响。

export interface StatsData {
  streakDays: number
  todayCount: number
  checkedInToday: boolean
  heatmap: Record<string, number>
  heatmapDuration: Record<string, number>
  lastStudied: {
    courseId: string
    lessonId: string
    courseTitle: string
    lessonTitle: string
    studiedAt: string
  } | null
  recentPractices: {
    courseId: string
    lessonId: string
    courseTitle: string
    lessonTitle: string
    sentenceText: string
    studiedAt: string
  }[]
  checkInDatesThisMonth: string[]
  todaySentences: number
  checkInGoal: number
  weekly: { date: string; count: number }[]
  /** 待复习项数量（复习队列 pending），学习数据与词汇卡都要用。 */
  pendingReviews: number
  reviewDueCount: number
  reviewedToday: number
 /* 以下是本次改版新增的真实聚合字段（见 api/home/stats） */
  totalSentences?: number
  totalDurationSeconds?: number
  totalDurationHours?: number
  totalMistakes?: number
  reviewBreakdown?: { mastered: number; almost: number; reviewing: number }
  wordbookCount?: number
  pronunciationToday?: number
  /** 今日 AI 口语对话局数（ai_talk_logs，一局一行） */
  aiTalkToday?: number
}

/** `/api/auth/me` 返回的会员信息（无全局 user context，只能自己 fetch）。 */
export interface MeData {
  id: string
  name: string
  avatar: string | null
  is_pro: boolean
  is_partner: boolean
  trial_available: boolean
  level: number
  member_tier: MemberTier
  diamonds: number
  coins: number
  role: string
}

/** 一千小时 = 首页「千小时进度」的目标常量。 */
export const THOUSAND_HOURS = 1000

// 日期键必须与后端 DATE(created_at) 的上海口径一致，见 lib/practice-stats。
// 不要用 toISOString().slice(0,10) —— 那是 UTC 日期，CST 00:00-08:00 会差一天。

export function relativeTime(isoStr: string): string {
  const diff = Date.now() - new Date(isoStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return "刚刚"
  if (mins < 60) return `${mins}分钟前`
  const hours = Math.floor(diff / 3600000)
  if (hours < 24) return `${hours}小时前`
  const days = Math.floor(diff / 86400000)
  return `${days}天前`
}

/** 小数保留 n 位（时长/百分比统一两位小数口径，如 0.00）。 */
export function fixed(n: number, digits = 2): string {
  return n.toFixed(digits)
}
