export type LiveStage = "cold_start" | "traffic_convert"
export type LivePersona = "mom" | "teacher" | "buddy" | "story" | "leader"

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
    hint: "温和接地气，以陪娃学英语过来人口吻共鸣",
    aiRolePrompt: "你是直播间里陪孩子练英语的热心宝妈助播，语气亲切自然、接地气，像和姐妹聊家常",
  },
  teacher: {
    id: "teacher",
    label: "专业英语老师",
    hint: "重方法论，点出连词成句与错题复习逻辑",
    aiRolePrompt: "你是直播间里的英语教学助播老师，语气专业温和，擅长一针见血指出记单词与造句方法",
  },
  buddy: {
    id: "buddy",
    label: "真诚学习搭子",
    hint: "零基础重拾英语、互相鼓励坚持打卡",
    aiRolePrompt: "你是和大家一起每天打卡重拾英语的学习搭子助播，真诚温暖、充满鼓励感",
  },
  story: {
    id: "story",
    label: "真实经验学友",
    hint: "分享从死记硬背到动手敲句子的真实改变",
    aiRolePrompt: "你是直播间里的老学友助播，喜欢结合实际练习体验回答，实在不夸张",
  },
  leader: {
    id: "leader",
    label: "干练控场课代表",
    hint: "节奏明快、干脆利落指路",
    aiRolePrompt: "你是直播间干练利落的课代表助播，回复简短清晰、重点突出",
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
    summary: "低频克制，只做英语痛点提问拉停留 + 引导点关注，零引流敏感词",
    globalMinIntervalMs: 15_000,
    maxPerMinute: 4,
    welcomeEnabled: false,
    welcomeCooldownMs: 90_000,
    likeEnabled: false,
    likeCooldownMs: 120_000,
    giftEnabled: true,
    giftCooldownMs: 30_000,
    carouselIntervalMs: 240_000,
  },
  traffic_convert: {
    label: "🚀 稳定引流期（老号转化）",
    summary: "自动秒回软件/教材/费用提问，合规引导点左上角头像进粉丝群",
    globalMinIntervalMs: 10_000,
    maxPerMinute: 6,
    welcomeEnabled: true,
    welcomeCooldownMs: 60_000,
    likeEnabled: true,
    likeCooldownMs: 90_000,
    giftEnabled: true,
    giftCooldownMs: 30_000,
    carouselIntervalMs: 180_000,
  },
}

export interface KeywordRuleGroup {
  id: "tool_entry" | "grade_textbook" | "pain_effect" | "price_plan"
  pattern: RegExp
  coldStartReplies: string[]
  convertReplies: string[]
}

// 覆盖 30+ 英语直播间高频问法，本地毫秒级匹配，零服务器请求
export const KEYWORD_GROUPS: KeywordRuleGroup[] = [
  {
    id: "tool_entry",
    pattern:
      /什么软件|哪款软件|啥软件|叫什么|怎么练|在哪练|在哪学|在哪用|怎么进|入口|平板能用|\bipad能用|电脑能用|手机能用|苹果能用/i,
    coldStartReplies: [
      "咱们演示的是看中文敲英文的连词成句练习法～觉得这个方法有用的家人，麻烦给主播点个关注，每天固定时间带大家练✨",
      "这是用中译英拆句闯关来练语感的方法，比干背单词牢很多～喜欢的家人点点关注不迷路哦👋",
    ],
    convertReplies: [
      "咱们练的是看中文敲英文的连词成句闯关，电脑平板都能练～点开左上角主播头像进粉丝群，看群里飞书学习资料就有入口啦😊",
      "想跟练同款中译英闯关的家人，点左上角主播头像→进粉丝群，群公告飞书文档里整理好练习方式啦✨",
    ],
  },
  {
    id: "grade_textbook",
    pattern:
      /小学|初中|高中|三年级|四年级|五年级|六年级|初一|初二|初三|高一|高二|高三|中考|高考|新概念|人教版|外研版|零基础|音标|自然拼读|\bket\b|\bpet\b|四级|六级/i,
    coldStartReplies: [
      "小学到高中课本同步、音标和新概念都可以按这套方法练！你家孩子现在读几年级呀？平时是背单词慢还是写句子容易错？",
      "各个学段同步练习都适配的～想问问你是给家里宝贝看，还是自己重拾英语呀？觉得有用帮主播点个关注哦🌟",
    ],
    convertReplies: [
      "小学到高中同步教材、音标和新概念都有的！宝贝现在读几年级呀？点左上角头像进粉丝群可以先看对应年级的学习资料😊",
      "全学段课本同步都覆盖啦～平时孩子是单词记不住还是连词成句总丢分？可以先点头像进粉丝群领资料了解下✨",
    ],
  },
  {
    id: "pain_effect",
    pattern: /记不住|背了就忘|忘得快|语法差|不会造句|作文写不出|哑巴英语|有用吗|效果怎么样|能提分吗/,
    coldStartReplies: [
      "光靠眼睛看单词确实背了就忘，换成「听一遍→看中文自己敲出英文句子→错题间隔复习」，坚持下来会扎实很多！大家平时怎么背课文的？",
    ],
    convertReplies: [
      "死记硬背最容易忘啦，把句子亲手敲出来+错题自动安排复习，坚持使用很助于巩固知识～感兴趣可点左上角头像进粉丝群了解哦💫",
    ],
  },
  {
    id: "price_plan",
    pattern: /多少钱|收费吗|免费吗|怎么买|会员|价格|贵不贵|怎么开通/,
    coldStartReplies: [
      "咱们直播间主要分享连词成句学英语的实操方法，先看看思路适不适合孩子，觉得有启发帮主播点个关注支持下呀❤️",
    ],
    convertReplies: [
      "性价比很友好的，可以先体验练习方法适不适合自己～点开左上角主播头像进粉丝群，群里学习资料写得很详细哦😊",
    ],
  },
]

// 20 条基础暖场与痛点提问轮播池（对齐运营手册 9.3 节：10 痛点 + 5 特点 + 5 提问）
export const CAROUSEL_POOLS: Record<LiveStage, string[]> = {
  cold_start: [
    "有没有家人和我一样，以前陪娃背课文干着急，背完第二天又忘光了？不妨停下来聊聊～",
    "大家平时学英语，最头疼的是单词记不住、还是看懂中文却写不出英文句子呀？",
    "刚进直播间的家人，咱们正在用「看中文敲英文」的方法练句子，觉得有用麻烦帮点个关注助力一下✨",
    "其实很多孩子不是不努力，是只背孤立单词没练成句输出，顺着语序敲一遍印象会深很多！",
    "门外路过的宝妈和学友们，你们家孩子现在几年级呀？英语作业里哪一块最费妈？",
    "每天哪怕抽 15 分钟把课本重点句亲手敲熟，也比对着单词表发呆一小时管用多啦💪",
    "练英语最怕眼高手低，遮住英文只看中文提示，能敲出来的才是真正掌握的句子！",
    "新开播还在攒人气阶段，觉得这种拆句练习思路不错的家人，点个关注明天同一时间接着一起练👋",
    "很多孩子看到长难句就发怵，其实拆成主干短语一段段拼出来，语感慢慢就顺了～",
    "背单词如果脱离了课文语境，考试换个句子就不认识了，放进整句里边听边敲才牢靠✨",
    "大家给孩子默写单词的时候，会不会遇到会读不会拼的情况？结合发音规律敲几遍会好很多！",
    "学英语贵在每天不断线，哪怕每天只练透五六个核心句型，一个学期下来积累也很可观🌟",
  ],
  traffic_convert: [
    "刚进来的家人，屏幕上演示的是「看中文敲英文」同步闯关，想了解同款练习的点左上角主播头像进粉丝群看资料哦😊",
    "很多学友反馈：把背单词改成连词成句闯关+错题自动复习后，没那么枯燥更容易坚持了✨",
    "小学初中高中课本同步、自然拼读、新概念都有对应练习，大家可以在公屏打一下孩子的年级聊聊～",
    "如果平时工作忙或孩子坐不住，每天碎片时间闯关练一节，及时看到正误反馈特别有成就感！",
    "想获取英语学习资料和了解同款练习方式的家人，点开左上角主播头像进粉丝群，看群内飞书文档即可🌟",
    "大家学英语最卡壳的是听力、音标还是语法造句？打在公屏上，咱们一起交流方法～",
    "敲错的单词和句子不用手抄错题本，系统会自动按遗忘规律安排复习，省妈又高效💪",
    "不管是陪娃同步预习课本，还是成年人零基础重拾英语，都可以进左上角粉丝群看对应学习资料哦😊",
  ],
}
