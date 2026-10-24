export interface User {
  id: string
  phone?: string | null
  name?: string | null
  avatar?: string | null
  level: number
  total_score: number
  is_pro: boolean
  pro_expires?: string | null
  created_at: string
}

export interface Word {
  english: string
  chinese: string | null
  phonetic: string | Phonetic | null // 兼容旧格式(string)和新格式({uk,us})
 definition?: string | null // 详细中文释义
  pos: string                         // 词性：VERB/NOUN/PRON... 或中文：动词/名词/代词...
}

export interface Phonetic {
  uk: string
  us: string
}

export interface Chunk {
  order: number
  text: string
  chinese: string
}

export interface Sentence {
  id: string
  chinese: string
  english: string
  words_count: number
  category: string
  difficulty: number // 1=简单 2=中等 3=较难
  tags: string[]
  lesson_id?: string | null
  words?: Word[] | null
  chunks?: Chunk[] | null
  dependencyAnalysis?: DependencyAnalysis | null
  sentenceStructure?: SentenceComponent[] | null
  /**
   * 跟读评分（有道语音评测）。**没有跟读过的句子这个字段不存在** ——
   * 不是 null、不是 0。界面据此决定「显示一个小分数」还是「什么都不显示」。
   */
  pronunciation?: {
    score: number
    /** 三个维度可空（有道没给这个字段时存的是 NULL，不是 0）。 */
    accuracy: number | null
    fluency: number | null
    integrity: number | null
    speed: number | null
    words: { word: string; score: number | null }[]
    comment: string | null
    /** ISO 字符串。界面上的「3 天前」用它。 */
    updatedAt: string
  }
}

export interface DependencyAnalysis {
  root: number
  sentence: string
  edges: Array<{
    label: string
    source: number
    target: number
  }>
  nodes: Array<{
    id: number
    dep: string
    pos: string
    tag: string
    head: string
    word: string
    lemma: string
    phrase: string
    children: number[]
    left_edge: number
    right_edge: number
    start_idx: number
    end_idx: number
    head_id: number
  }>
}

export interface SentenceComponent {
  start: number
  end: number
  role: string         // 主语/谓语/宾语/定语/状语/补语...
  text: string
  type: string         // subject/predicate/object/adverbial...
  explanation: string
  /**
   * 该成分的中文翻译（2026-11 起）。
   *
   * **不保证存在**：老数据没有这个字段；有也是「首次查看时 LLM 生成后写回
   * 本 JSON 列」的结果（`sentence_structure` 是 JSON 列，加字段不需要 DDL）。
   * 不存在时展示层按 `structured-answer.ts` 的 `resolveTranslation()` 回退
   * 到 chunks/words 拼装。
   */
  translation?: string
}

export interface Scene {
  key: string
  label: string
  labelEn: string
  description: string
  icon: string
  color: string
}

export const SCENES: Scene[] = [
  {
    key: "daily",
    label: "日常对话",
    labelEn: "Daily Conversation",
    description: "日常生活常用表达",
    icon: "MessageCircle",
    color: "#6366F1",
  },
  {
    key: "travel",
    label: "出行旅游",
    labelEn: "Travel",
    description: "旅行途中必备英语",
    icon: "Plane",
    color: "#3B82F6",
  },
  {
    key: "workplace",
    label: "职场英语",
    labelEn: "Workplace",
    description: "工作场景专业表达",
    icon: "Briefcase",
    color: "#22C55E",
  },
  {
    key: "social",
    label: "社交媒体",
    labelEn: "Social Media",
    description: "线上聊天常用语",
    icon: "Share2",
    color: "#F59E0B",
  },
  {
    key: "movies",
    label: "影视台词",
    labelEn: "Movie Lines",
    description: "经典影视剧台词",
    icon: "Clapperboard",
    color: "#A855F7",
  },
  {
    key: "exam",
    label: "考试必备",
    labelEn: "Exam Prep",
    description: "四六级考研真题句",
    icon: "GraduationCap",
    color: "#EF4444",
  },
]

export interface PracticeRecord {
  id: string
  user_id: string
  sentence_id: string
  user_input: string
  score: number
  mistakes: number
  is_review: boolean
  created_at: string
}

export interface ReviewItem {
  id: string
  sentence_id: string
  user_wrong: string
  review_count: number
  consecutive_ok: number
  next_review_at: string
  status: "pending" | "graduated"
  chinese?: string
  english?: string
}

export interface PaymentOrder {
  id: string
  user_id: string
  plan: "monthly" | "yearly"
  amount: number
  out_trade_no: string
  transaction_id?: string
  code_url?: string
  status: "pending" | "paid" | "expired" | "cancelled"
  paid_at?: string
  created_at: string
  expires_at?: string
}

export interface Subscription {
  id: string
  user_id: string
  plan: "monthly" | "yearly"
  status: "active" | "cancelled" | "expired"
  payment_order_id?: string
  starts_at: string
  expires_at: string
  cancelled_at?: string
  created_at: string
}
