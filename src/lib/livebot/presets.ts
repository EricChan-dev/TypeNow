export type LiveStage = "cold_start" | "traffic_convert"
export type LivePersona = "mom" | "teacher" | "buddy" | "story" | "leader"
export type WelcomePresetId = "minimal" | "friendly" | "curious" | "custom"
export type WarmupPresetId = "real_short" | "cold_question" | "convert_guide" | "custom"
export type CarouselOrderMode = "random" | "sequential"

export interface PersonaMeta {
  id: LivePersona
  label: string
  hint: string
  aiRolePrompt: string
}

export const PERSONAS: Record<LivePersona, PersonaMeta> = {
  mom: {
    id: "mom",
    label: "示弱宝妈（推荐新人）",
    hint: "温和接地气，像陪娃学英语的过来人聊家常",
    aiRolePrompt: "你是直播间里陪孩子练英语的热心宝妈助播，语气亲切自然、像真实观众打字",
  },
  teacher: {
    id: "teacher",
    label: "专业英语老师",
    hint: "重方法论，简短点出连词成句与错题复习逻辑",
    aiRolePrompt: "你是直播间里的英语教学助播老师，语气温和专业，回复极简干练",
  },
  buddy: {
    id: "buddy",
    label: "真诚学习搭子",
    hint: "零基础重拾英语、互相鼓励坚持打卡",
    aiRolePrompt: "你是和大家一起打卡学英语的学习搭子助播，真诚自然、口语化短句",
  },
  story: {
    id: "story",
    label: "真实经验学友",
    hint: "分享动手敲句子的真实练习体验",
    aiRolePrompt: "你是直播间里的老学友助播，结合实际练习体验简短回答，实在不夸张",
  },
  leader: {
    id: "leader",
    label: "干练控场课代表",
    hint: "节奏明快、干脆利落指路",
    aiRolePrompt: "你是直播间干练利落的课代表助播，回复极简清晰、几字说重点",
  },
}

export interface StageConfig {
  label: string
  summary: string
  globalMinIntervalMs: number
  maxPerMinute: number
  welcomeEnabled: boolean
  welcomeCooldownMs: number
  likeEnabled: boolean
  likeCooldownMs: number
  giftEnabled: boolean
  giftCooldownMs: number
  carouselIntervalMs: number
}

export const STAGE_CONFIGS: Record<LiveStage, StageConfig> = {
  cold_start: {
    label: "🌱 新号起号期（第 1–7 天）",
    summary: "低频真人短句互动 + 引导点关注，零引流敏感词",
    globalMinIntervalMs: 15_000,
    maxPerMinute: 4,
    welcomeEnabled: false,
    welcomeCooldownMs: 90_000,
    likeEnabled: false,
    likeCooldownMs: 120_000,
    giftEnabled: true,
    giftCooldownMs: 30_000,
    carouselIntervalMs: 120_000,
  },
  traffic_convert: {
    label: "🚀 稳定引流期（老号转化）",
    summary: "短句秒回软件/教材/费用提问，合规引导左上角进粉丝群",
    globalMinIntervalMs: 10_000,
    maxPerMinute: 5,
    welcomeEnabled: true,
    welcomeCooldownMs: 60_000,
    likeEnabled: false,
    likeCooldownMs: 90_000,
    giftEnabled: true,
    giftCooldownMs: 30_000,
    carouselIntervalMs: 90_000,
  },
}

export interface TextPresetMeta<T extends string> {
  id: T
  label: string
  hint: string
  lines: string[]
}

// 欢迎语超短预设（默认 4–9 字，贴合真实抖音公屏习惯）
export const WELCOME_PRESETS: Record<Exclude<WelcomePresetId, "custom">, TextPresetMeta<Exclude<WelcomePresetId, "custom">>> = {
  minimal: {
    id: "minimal",
    label: "极简短句（默认）",
    hint: "4–8 字，自然礼貌不刷屏",
    lines: ["欢迎{昵称}👋", "{昵称}来啦✨", "欢迎新朋友😊", "{昵称}好呀👋"],
  },
  friendly: {
    id: "friendly",
    label: "亲切熟人",
    hint: "6–10 字，像老粉招呼",
    lines: ["欢迎{昵称}，一起看呀", "{昵称}来啦，坐会儿～", "欢迎{昵称}一起练✨", "{昵称}来啦😊"],
  },
  curious: {
    id: "curious",
    label: "互动开场",
    hint: "7–11 字，顺手拉互动",
    lines: ["欢迎{昵称}，娃几年级呀", "{昵称}来啦，也在练英语？", "欢迎{昵称}，看看键盘👀"],
  },
}

// 暖场 / 氛围超短话术预设（3–10 字真人公屏风格，含直播间常用短句黑话）
export const WARMUP_PRESETS: Record<Exclude<WarmupPresetId, "custom">, TextPresetMeta<Exclude<WarmupPresetId, "custom">>> = {
  real_short: {
    id: "real_short",
    label: "真人短句互动（默认）",
    hint: "3–9 字超短公屏弹幕，含键盘/方法/玩法/赚米等真实互动词",
    lines: [
      "键盘好好看",
      "键盘哪里买的",
      "这个学习方法好",
      "这个适合孩子",
      "怎么玩呢",
      "怎么领取呢",
      "怎么赚米呀",
      "声音好好听",
      "孩子几年级能用",
      "这个好有意思",
      "平板能用吗",
      "大人能练吗",
      "看着好解压",
      "记单词快多了",
    ],
  },
  cold_question: {
    id: "cold_question",
    label: "新号拉停留短问",
    hint: "零引流词，纯好奇提问帮主号起互动",
    lines: [
      "键盘好好看",
      "这个学习方法好",
      "这个适合孩子",
      "怎么玩呢",
      "小学生能用吗",
      "初中生适合吗",
      "声音好解压",
      "大人能学吗",
      "每天练多久呀",
      "看着挺顺手",
    ],
  },
  convert_guide: {
    id: "convert_guide",
    label: "稳定期转化短句",
    hint: "短句自然带出玩法与左上角粉丝群入口",
    lines: [
      "键盘好好看",
      "怎么领取呢",
      "怎么玩呢",
      "点左上角头像进粉丝群✨",
      "这个适合孩子",
      "进粉丝群看资料哦😊",
      "键盘哪里买的",
      "怎么赚米呀",
      "电脑平板都能练",
      "这个学习方法好",
    ],
  },
}

export const DEFAULT_GIFT_TEMPLATES = [
  "谢谢{昵称}的{礼物}💖",
  "感谢{昵称}送的{礼物}🎉",
]

export const DEFAULT_LIKE_TEMPLATES = [
  "谢谢{昵称}点赞❤️",
  "感谢{昵称}支持✨",
]

export interface KeywordRuleGroup {
  id: "tool_entry" | "grade_textbook" | "pain_effect" | "price_plan"
  pattern: RegExp
  coldStartReplies: string[]
  convertReplies: string[]
}

// 精简版高频问答库（12–24 字短句，本地毫秒级匹配，零服务器请求）
export const KEYWORD_GROUPS: KeywordRuleGroup[] = [
  {
    id: "tool_entry",
    pattern:
      /什么软件|哪款软件|啥软件|叫什么|怎么练|在哪练|在哪学|在哪用|怎么进|入口|平板能用|\bipad能用|电脑能用|手机能用|苹果能用/i,
    coldStartReplies: [
      "看中文敲英文练句子，点个关注一起练✨",
      "中译英闯关练语感，点关注不迷路👋",
    ],
    convertReplies: [
      "电脑平板都能练，点左上角头像进粉丝群看✨",
      "点左上角主播头像进粉丝群，群里有入口😊",
    ],
  },
  {
    id: "grade_textbook",
    pattern:
      /小学|初中|高中|三年级|四年级|五年级|六年级|初一|初二|初三|高一|高二|高三|中考|高考|新概念|人教版|外研版|零基础|音标|自然拼读|\bket\b|\bpet\b|四级|六级/i,
    coldStartReplies: [
      "小初高和新概念都能练，娃几年级呀？",
      "各年级同步句子都有，点关注慢慢看🌟",
    ],
    convertReplies: [
      "小初高同步教材都有，娃几年级呀？点头像进粉丝群看😊",
      "全学段句子同步都有，点左上角进粉丝群领资料✨",
    ],
  },
  {
    id: "pain_effect",
    pattern: /记不住|背了就忘|忘得快|语法差|不会造句|作文写不出|哑巴英语|有用吗|效果怎么样|能提分吗/,
    coldStartReplies: [
      "边听边敲整句，比干背单词牢多啦💪",
      "亲手敲几遍句子，印象会深很多✨",
    ],
    convertReplies: [
      "敲句子+错题复习记得牢，点头像进粉丝群看看💫",
      "动手敲比光看牢多了，点左上角进粉丝群了解😊",
    ],
  },
  {
    id: "price_plan",
    pattern: /多少钱|收费吗|免费吗|怎么买|会员|价格|贵不贵|怎么开通/,
    coldStartReplies: [
      "先看方法合不合适，喜欢点个关注呀❤️",
    ],
    convertReplies: [
      "性价比挺高的，点左上角头像进粉丝群看详情😊",
    ],
  },
]

// 保留双阶段默认轮播池（均经过违禁词安全盾自检）
export const CAROUSEL_POOLS: Record<LiveStage, string[]> = {
  cold_start: WARMUP_PRESETS.cold_question.lines,
  traffic_convert: WARMUP_PRESETS.real_short.lines,
}

export interface CustomKeywordRule {
  keywords: string[]
  reply: string
}

export function parseCustomKeywordRules(raw: string): CustomKeywordRule[] {
  const lines = String(raw || "").split(/\r?\n/)
  const rules: CustomKeywordRule[] = []
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const sepMatch = line.match(/^(.*?)(?:=>|->|＝>|：|:)(.+)$/)
    if (!sepMatch) continue
    const left = (sepMatch[1] ?? "").trim()
    const reply = (sepMatch[2] ?? "").trim().slice(0, 48)
    if (!left || !reply) continue
    const keywords = left
      .split(/[|｜/／,，、]+/)
      .map((k) => k.trim())
      .filter((k) => k.length > 0)
      .slice(0, 12)
    if (keywords.length > 0) {
      rules.push({ keywords, reply })
    }
    if (rules.length >= 40) break
  }
  return rules
}

export function splitTemplateLines(raw: string, maxLines = 40): string[] {
  return String(raw || "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, maxLines)
}
