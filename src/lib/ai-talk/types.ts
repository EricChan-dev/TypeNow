/**
 * AI 口语对练 —— 类型契约。
 *
 * 这套类型同时被服务端（api/ai-talk/*）与客户端（components/home/ai-talk/*）引用，
 * 所以只放纯数据形状，不 import 任何运行时依赖。
 *
 * 设计背景：站内已有的 AI 能力是「AI 小咪」（单轮问答 + 站内知识库，见 lib/ai-chat.ts
 * 与 api/chat/route.ts）。那是一个**问答助手**，不是**对话陪练**：它不会扮演场景、
 * 不会推进剧情、不会给下一句该说什么、也不会按难度控制语言复杂度。
 * 这里要补的正是后者，所以单独建一套引擎，不复用 api/chat。
 */

/** 助教音色 + 人设：决定「谁在跟你说话」 */
export interface TalkPersona {
  id: string
  /** 展示名（中文） */
  name: string
  /** 英文名，AI 自我介绍时用 */
  enName: string
  /** 头像 emoji。没有真人图时兜底用，保证新加人设不必先出图 */
  avatar: string
  /** 真人形象图（public 下路径）。有图时优先用图，emoji 只作兜底 */
  avatarImage?: string
  /** 有道音色名，朗读用；取自 lib/hooks/useTTSSettings 的 YOUDAO_EN_VOICES */
  voice: string
  /** 音色展示标签，如「美式 · 女声」 */
  voiceLabel: string
  /** 口音：浏览器试听时决定用 en-US 还是 en-GB 的嗓门 */
  accent?: "en-US" | "en-GB"
  /** 试听句：切人设时念这一句，四个老师各不一样 */
  sampleLine?: string
  /** 一句话人设，展示在选择卡上 */
  tagline: string
  /** 给模型的性格/说话风格约束 */
  style: string
  /** 建议语速，1 = 正常，0.9 = 稍慢 */
  rate: number
  /** 适配的目的（用于推荐，不强制） */
  bestFor: TalkPurposeId[]
}

export type TalkTopicId =
  | "cafe"
  | "airport"
  | "restaurant"
  | "interview"
  | "hospital"
  | "shopping"
  | "hotel"
  | "campus"
  | "travel"
  | "gym"
  | "rent"
  | "tech"

/** 对话主题：决定「在什么场景里说话」 */
/** 用户自己输入的场景；其余字段由 synthesizeTopic 补齐 */
export interface TalkCustomTopic {
  name: string
}

export interface TalkTopic {
  id: TalkTopicId
  name: string
  icon: string
  /** 场景英文名，进提示词 */
  sceneEn: string
  /** 场景交代（中文，给用户看） */
  brief: string
  /** 用户在这类场景里最该会的表达，展示在准备卡上 */
  keyPhrases: { en: string; zh: string }[]
  /** 本主题的三个通用目标（难度无关，结算时用来判定） */
  goals: string[]
}

export type TalkLevelId = "a1" | "a2" | "b1" | "b2"

/** 对话难度：决定「AI 说多难」 */
export interface TalkLevel {
  id: TalkLevelId
  name: string
  /** 一句话描述，展示在选择卡上 */
  desc: string
  /** 给模型的语言复杂度约束 */
  rule: string
  /** 回复长度上限（词数），用于约束模型别长篇大论 */
  maxWords: number
  /**
   * 纠错强度：none = 不纠正只示范；light = 只纠影响理解的错；
   * normal = 每轮至多一条；strict = 每轮指出所有主要问题
   */
  correction: "none" | "light" | "normal" | "strict"
}

export type TalkPurposeId = "daily" | "exam" | "business" | "pronunciation" | "interview" | "travel"

/** 对话目的：决定「AI 怎么带节奏」 */
export interface TalkPurpose {
  id: TalkPurposeId
  name: string
  icon: string
  desc: string
  /** 给模型的行为约束（节奏策略） */
  strategy: string
}

/** 回复长度：短 = 一句 10 词以内，长 = 允许两三句 */
export type TalkReplyLength = "short" | "normal" | "long"

/** 这一轮主要盯什么 */
export type TalkFocus = "fluency" | "accuracy" | "pronunciation"

/** 跑题时：拉回来，还是先顺着聊两句 */
export type TalkOffTopic = "pull" | "follow"

/** 一次对话的配置（四个维度 + 五个体验开关） */
export interface TalkConfig {
  personaId: string
  topicId: TalkTopicId
  levelId: TalkLevelId
  purposeId: TalkPurposeId
  /** 助教每句多长 */
  replyLength: TalkReplyLength
  /** 本轮侧重：流利 / 准确 / 发音 */
  focus: TalkFocus
  /** 跑题处理 */
  offTopic: TalkOffTopic
  /** 优先复用本节场景的句型，不引入超纲词 */
  useCourse: boolean
  /** 把这次说错的地方隔两轮再考一遍 */
  useMistakes: boolean
  /** 输入方式：默认按住说话，可切成打字（纯 UI 偏好，不进提示词） */
  inputMode: "voice" | "text"
  /** 语速倍率：0.5–3，1 = 助教默认语速。只影响朗读，不影响提示词 */
  speed?: number
  /** 用户自定义场景。给了它就不用 topicId 对应的预设 */
  customTopic?: TalkCustomTopic | null
}

/** 一条消息 */
export interface TalkMessage {
  id: string
  role: "user" | "assistant"
  /** 英文正文（用户消息也可能是中文，按原样存） */
  text: string
  /** 助手消息的中文翻译 */
  translation?: string
  /** 助手给出的「下一句可以这么说」 */
  suggestions?: string[]
  /** 助手对用户上一句的纠正 */
  correction?: TalkCorrection | null
  /** 中文小贴士 */
  tip?: string
  /** 剧情阶段（仅助手消息）：场景类方案据此显示「第几幕」 */
  phase?: "start" | "middle" | "end"
  /** 时间戳（毫秒） */
  at: number
}

export interface TalkCorrection {
  /** 用户原句片段 */
  original: string
  /** 更自然的说法 */
  fixed: string
  /** 一句话说明原因（中文） */
  note: string
}

/** 目标完成度（每轮由模型回填） */
export interface TalkGoalState {
  id: string
  label: string
  done: boolean
}

/** 模型一轮的结构化输出 */
export interface TalkTurnResult {
  reply: string
  translation: string
  suggestions: string[]
  correction: TalkCorrection | null
  goals: TalkGoalState[]
  /** 剧情阶段：开场 / 推进 / 收尾 */
  phase: "start" | "middle" | "end"
  /** 中文小贴士，可空 */
  tip: string
}

/** 结算报告 */
export interface TalkSummary {
  /** 0-100 */
  score: number
  /** 一句话总评（中文） */
  verdict: string
  strengths: string[]
  improvements: string[]
  /** 值得记住的表达 */
  phrases: { en: string; zh: string }[]
}

/** 会话快照（localStorage 持久化用） */
export interface TalkSession {
  /** 会话唯一 id，用于续聊与埋点 */
  id: string
  config: TalkConfig
  messages: TalkMessage[]
  goals: TalkGoalState[]
  /** 已进行轮数（用户发言次数） */
  rounds: number
  /** 每次进入的时间戳，用于「继续上次对话」 */
  updatedAt: number
}
