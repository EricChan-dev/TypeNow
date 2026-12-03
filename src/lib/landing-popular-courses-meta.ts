export type AudienceTrackId = "school" | "daily" | "exam"

export interface PopularCourseCard {
  id: string
  title: string
  tag: string
  meta: string
  coverUrl: string
  fallbackGradient: string
}

export interface AudienceTrackMeta {
  id: AudienceTrackId
  label: string
  emoji: string
  subtitle: string
}

export const AUDIENCE_TRACKS: readonly AudienceTrackMeta[] = [
  {
    id: "school",
    label: "中小学课本同步",
    emoji: "🎒",
    subtitle: "覆盖人教 PEP / 外研 / 沪教 / 北师大等 20+ 主流教材版本，课前预习与课后听写一课一清",
  },
  {
    id: "daily",
    label: "零基础口语 & 看动画",
    emoji: "🎬",
    subtitle: "从新概念、850 词开口说，到 Little Fox 与经典影视动画台词跟练，轻松练出地道语感",
  },
  {
    id: "exam",
    label: "中高考 · 四六级 · 考研雅思",
    emoji: "🎯",
    subtitle: "核心高频词汇例句、听力精听与写作翻译高频句型，用中译英听写把提分句练成条件反射",
  },
] as const
