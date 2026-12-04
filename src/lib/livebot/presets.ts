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

// 欢迎语超短预设（默认 4–11 字，贴合真实抖音公屏习惯）
export const WELCOME_PRESETS: Record<Exclude<WelcomePresetId, "custom">, TextPresetMeta<Exclude<WelcomePresetId, "custom">>> = {
  minimal: {
    id: "minimal",
    label: "极简短句（默认）",
    hint: "4–9 字，自然礼貌不刷屏",
    lines: [
      "欢迎{昵称}👋",
      "{昵称}来啦✨",
      "欢迎新朋友😊",
      "{昵称}好呀👋",
      "欢迎{昵称}进直播间🌟",
      "{昵称}晚上好呀✨",
    ],
  },
  friendly: {
    id: "friendly",
    label: "亲切熟人",
    hint: "6–11 字，像老粉招呼",
    lines: [
      "欢迎{昵称}，一起看呀",
      "{昵称}来啦，坐会儿～",
      "欢迎{昵称}一起练✨",
      "{昵称}来啦，听听声音😊",
      "欢迎{昵称}，敲句超解压",
    ],
  },
  curious: {
    id: "curious",
    label: "互动开场",
    hint: "7–12 字，顺手拉互动",
    lines: [
      "欢迎{昵称}，娃几年级呀",
      "{昵称}来啦，也在练英语？",
      "欢迎{昵称}，看看键盘👀",
      "{昵称}好呀，一起打卡练句子",
    ],
  },
}

// 暖场 / 氛围真人弹幕预设（涵盖：键盘连平板、啥软件、播多久、怎么变现、引导进抖音群）
export const WARMUP_PRESETS: Record<Exclude<WarmupPresetId, "custom">, TextPresetMeta<Exclude<WarmupPresetId, "custom">>> = {
  real_short: {
    id: "real_short",
    label: "真人全场景互动（默认）",
    hint: "涵盖啥软件/键盘连平板/播多久/怎么变现/进抖音群等多样化弹幕",
    lines: [
      "主播这是啥软件呀",
      "这是什么软件呢",
      "啥软件这么好使",
      "怎么连接在一起的？键盘和平板",
      "键盘和平板怎么连的呀",
      "平板直接连蓝牙键盘就行吗",
      "手机也能连这个键盘敲吗",
      "键盘好好看哪里买的",
      "主播播多久啦",
      "主播坚持播这个多久了",
      "每天都固定播多久呀",
      "主播练这个多久啦",
      "主播怎么变现的呀",
      "播这个是怎么赚米的",
      "普通人也能播同款吗",
      "宝妈在家能跟着做吗",
      "怎么跟着做同款呀",
      "这个在哪可以跟着练",
      "电脑和平板都能用吗",
      "怎么玩呢看着好解压",
      "这个记句子方法真好",
      "孩子几年级能开始练",
      "零基础大人能学吗",
      "边听边敲记单词快多了",
      "点左上角头像进抖音群✨",
      "左上角点主播头像进抖音粉丝群😊",
      "工具和连法都在抖音粉丝群里",
      "想了解的家人点头像进抖音群👋",
      "点头像进抖音群看群公告就有✨",
      "刚进左上角抖音群看到配置啦😊",
    ],
  },
  cold_question: {
    id: "cold_question",
    label: "新号起号拉停留短问",
    hint: "零引流敏感词，围绕键盘连平板/播多久/学习体感拉互动停留",
    lines: [
      "怎么连接在一起的？键盘和平板",
      "键盘和平板怎么连的呀",
      "平板连蓝牙键盘就行吗",
      "手机也能连键盘敲吗",
      "主播播多久啦",
      "主播坚持播这个多久了",
      "每天播几个小时呀",
      "不露脸播这个好坚持吗",
      "键盘好好看手感好吗",
      "这个记句子方法真好",
      "怎么跟着练呢",
      "小学生能练吗",
      "初中生适合吗",
      "零基础大人能学吗",
      "敲键盘声音好解压",
      "边听边敲记得牢吗",
    ],
  },
  convert_guide: {
    id: "convert_guide",
    label: "稳定期抖音群转化包",
    hint: "多样化问答带节奏，自然指路左上角进抖音粉丝群",
    lines: [
      "点左上角头像进抖音群✨",
      "左上角点主播头像进抖音粉丝群😊",
      "主播这是啥软件呀怎么领",
      "同款入口在左上角抖音群里哦✨",
      "怎么连接在一起的？键盘和平板",
      "平板连键盘方法在抖音粉丝群里👋",
      "主播播多久啦经验真足",
      "主播怎么变现的呀想了解",
      "想做同款的点左上角进抖音群聊✨",
      "点头像进抖音粉丝群看群公告😊",
      "普通人宝妈在家也能播这个吗",
      "啥软件呀电脑平板都能练吗",
      "刚进左上角抖音群领到入口啦✨",
      "键盘哪里买的看着真顺手",
      "进主播抖音群一起打卡练句子💪",
      "想学的家人点左上角进抖音群呀😊",
    ],
  },
}

// 控制台底部一键插话胶囊（方便合伙人看直播时随手点发抛梗或引流抖音群）
export const QUICK_MANUAL_CHIPS: Record<LiveStage, string[]> = {
  cold_start: [
    "怎么连接在一起的？键盘和平板",
    "主播播多久啦",
    "平板连蓝牙键盘就行吗",
    "边听边敲记句子真牢✨",
    "喜欢这方法的家人点个关注👋",
  ],
  traffic_convert: [
    "点左上角头像进抖音粉丝群✨",
    "主播这是啥软件呀",
    "怎么连接在一起的？键盘和平板",
    "主播播多久啦",
    "主播怎么变现的呀",
    "同款工具和连法都在左上角抖音群😊",
  ],
}

export const DEFAULT_GIFT_TEMPLATES = [
  "谢谢{昵称}的{礼物}💖",
  "感谢{昵称}送的{礼物}🎉",
  "谢谢{昵称}投喂的{礼物}✨",
]

export const DEFAULT_LIKE_TEMPLATES = [
  "谢谢{昵称}点赞❤️",
  "感谢{昵称}支持✨",
  "谢谢{昵称}点亮小心心💖",
]

export type KeywordGroupId =
  | "device_connect"
  | "streamer_tenure"
  | "monetize_coop"
  | "tool_entry"
  | "grade_textbook"
  | "pain_effect"
  | "price_plan"

export interface KeywordRuleGroup {
  id: KeywordGroupId
  label: string
  pattern: RegExp
  coldStartReplies: string[]
  convertReplies: string[]
}

// 高频问答秒回库（7 大核心场景、60+ 多样化短句轮换，本地毫秒级匹配，零服务器请求）
export const KEYWORD_GROUPS: KeywordRuleGroup[] = [
  {
    id: "device_connect",
    label: "键盘连平板 / 设备配置",
    pattern:
      /怎么连|连接|连在?一起|键盘.*(?:平板|手机|\bipad)|(?:平板|手机|\bipad).*键盘|蓝牙键盘|有线键盘|转换头|转接头|拓展坞|\botg\b|什么键盘|啥键盘|键盘哪[里儿]?买|同款键盘/i,
    coldStartReplies: [
      "蓝牙直接配对就能连平板敲，超方便✨",
      "平板开蓝牙连上外接键盘就能跟着打字啦😊",
      "蓝牙键盘或插个小转接头都能连平板手机👋",
      "普通蓝牙键盘一连就能敲，手感特别解压💪",
    ],
    convertReplies: [
      "蓝牙直接连平板就能敲，同款配置点左上角进抖音粉丝群看✨",
      "蓝牙配对或插个转接头就行，点头像进抖音群看设备清单😊",
      "平板开蓝牙一秒连上键盘，同款型号放在左上角抖音群里啦👋",
      "手机平板都能连蓝牙键盘敲，点左上角头像进抖音粉丝群看教程🌟",
      "不用复杂设置，蓝牙连上就能打，进左上角主播抖音群有实拍图💫",
    ],
  },
  {
    id: "streamer_tenure",
    label: "主播播多久 / 开播日常",
    pattern:
      /播了?多久|播几个?月|播几[天年周]|开播多久|做这[个行]多久|干这[个行]?多久|坚持播了?多久|主播.*(?:练|学|坚持)了?多久|每天播多久|播几[个小]?时|几点开?播|什么时候开?播|播得久/,
    coldStartReplies: [
      "每天固定抽空边练边播，喜欢点个关注一起坚持呀✨",
      "也是从零开始一步步播起来的，点关注一起见证进步😊",
      "不露脸敲句子挺好坚持的，每天播一两个小时当打卡👋",
      "刚坚持播了一阵子越敲越顺，点个关注每天一起练💪",
    ],
    convertReplies: [
      "一步步坚持播过来的，想交流开播经验点左上角进抖音粉丝群✨",
      "每天抽一两个小时边练边播，点头像进主播抖音群一起聊呀😊",
      "也是从零摸索出来的，不露脸很好坚持，进左上角抖音群看分享🌟",
      "平时下班带娃空隙播一播，感兴趣点左上角头像进抖音粉丝群交流👋",
      "播了一段时间慢慢跑顺啦，想了解日常节奏进左上角抖音群看哦💫",
    ],
  },
  {
    id: "monetize_coop",
    label: "怎么变现 / 同款副业合作",
    pattern:
      /变现|赚米|挣米|赚钱|挣钱|搞钱|有收益|什么收益|怎么赚|靠什么赚|副业|做同款|播同款|同款直播|怎么带货|能跟着做|跟着播|宝妈能做|普通人能做|怎么合作|合伙人|代理|加盟|授权/,
    coldStartReplies: [
      "先把英语练扎实最重要，喜欢这种不露脸模式点个关注呀✨",
      "边自己充电边分享好方法，点关注后面慢慢交流😊",
      "不露脸敲键盘很适合普通人长期坚持，先点个关注吧👋",
    ],
    convertReplies: [
      "边练英语边分享同款工具呀，点左上角头像进抖音粉丝群细聊✨",
      "公屏上说不完哈哈，点左上角进主播抖音群看详细模式说明😊",
      "不露脸敲键盘分享学习工具，点头像进抖音群了解同款玩法🌟",
      "自己用得好顺带分享合作，点左上角头像进抖音粉丝群找主播聊👋",
      "普通人和宝妈在家也能播同款，具体怎么起步进左上角抖音群看💫",
      "直播间不方便展开讲变现细节，点左上角进抖音粉丝群里看置顶哦😊",
    ],
  },
  {
    id: "tool_entry",
    label: "啥软件 / 练习入口",
    pattern:
      /什么软件|哪款软件|啥软件|什么工具|啥工具|叫什么|啥名字|怎么练|在哪练|在哪学|在哪用|怎么进|怎么领|入口|平板能用|\bipad能用|电脑能用|手机能用|苹果能用/i,
    coldStartReplies: [
      "看中文敲英文练整句，点个关注一起练✨",
      "中译英闯关练语感，点关注不迷路👋",
      "边听边敲记句子特别牢，喜欢点个关注呀😊",
      "按课本进度一句句敲，点关注每天一起打卡🌟",
    ],
    convertReplies: [
      "电脑平板手机都能练，点左上角头像进抖音粉丝群看入口✨",
      "点左上角主播头像进抖音群，群公告里有整理好的入口😊",
      "左上角点头像进主播抖音粉丝群，进去就能看到怎么用啦👋",
      "不用折腾复杂配置，点左上角进抖音群直接领同款练习🌟",
      "同款工具入口放在左上角抖音粉丝群啦，点头像直接进💫",
      "苹果安卓电脑都能用，点左上角主播头像进抖音群一步步看😊",
    ],
  },
  {
    id: "grade_textbook",
    label: "学段与同步教材",
    pattern:
      /小学|初中|高中|三年级|四年级|五年级|六年级|初一|初二|初三|高一|高二|高三|中考|高考|新概念|人教版|外研版|牛津|沪教|零基础|音标|自然拼读|\bket\b|\bpet\b|四级|六级|雅思/i,
    coldStartReplies: [
      "小初高和新概念都能练，家里娃几年级呀？",
      "各年级同步课本句子都有，点关注慢慢看🌟",
      "从零基础音标到中高考四六级都有，点个关注一起练✨",
      "课本每一课的句子都拆好了，喜欢点个关注呀😊",
    ],
    convertReplies: [
      "小初高同步教材句子都有，娃几年级呀？点头像进抖音粉丝群看😊",
      "全学段课本和新概念都能练，点左上角进抖音群看课程表✨",
      "人教外研新概念全配齐啦，点左上角头像进抖音粉丝群体验🌟",
      "零基础音标到中高考同步都有，点头像进主播抖音群领资料👋",
      "对应年级的课本句子直接跟着敲，进左上角抖音粉丝群就能选课💫",
    ],
  },
  {
    id: "pain_effect",
    label: "记不住 / 语法差痛点",
    pattern: /记不住|背了就忘|忘得快|语法差|不会造句|作文写不出|哑巴英语|有用吗|效果怎么样|能提分吗|怎么背单词/,
    coldStartReplies: [
      "边听边敲整句，比干背单词表牢多啦💪",
      "亲手把句子敲出来，语感和拼写一起练✨",
      "遮住英文自己拼整句，错词还会自动收集复习😊",
      "把单词放进句子里敲几遍，写作文顺手多了🌟",
    ],
    convertReplies: [
      "敲整句+错题自动复习记得超牢，点头像进抖音粉丝群试试💫",
      "动手敲比光看书牢多了，点左上角头像进抖音群体验一下😊",
      "在句子里练拼写和语感不容易忘，进左上角主播抖音群看看✨",
      "听音敲句+开口跟读闭环练，点左上角进抖音粉丝群了解方法👋",
      "很多家长都用这个带娃抓基础，点头像进抖音群看大家打卡🌟",
    ],
  },
  {
    id: "price_plan",
    label: "价格费用与开通",
    pattern: /多少钱|收费吗|免费吗|怎么买|会员|价格|贵不贵|怎么开通|一年多少|终身/,
    coldStartReplies: [
      "先看看练习方法合不合适，喜欢点个关注呀❤️",
      "先把学习习惯养起来最重要，觉得好使点个关注✨",
      "每天跟着直播听一听敲一敲，先点关注不迷路😊",
    ],
    convertReplies: [
      "性价比挺高的，还能先免费体验，点左上角头像进抖音粉丝群看详情😊",
      "可以先免费试练感受一下，点左上角进主播抖音群领体验入口✨",
      "一顿饭钱能练很久，点左上角头像进抖音粉丝群看具体方案🌟",
      "支持先试练再决定，点头像进抖音群看群公告说明就好👋",
      "比线下报班省太多啦，点左上角进抖音粉丝群了解详情💫",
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
