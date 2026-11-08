/**
 * AI 口语对练 —— 可选项目录（助教音色 / 主题 / 难度 / 目的）。
 *
 * 为什么目录要放在 lib 而不是组件里：服务端组提示词要读同一份数据。
 * 如果客户端与服务端各写一份，用户选了「B1 进阶」，提示词里写的却是「入门」，
 * 表现就是「难度开关不起作用」——这类漂移在站内已经踩过一次（tts-defaults.ts 的
 * 注释记录了音色两边不一致的事故），所以这里保持单一来源。
 */

import type {
  TalkLevel,
  TalkLevelId,
  TalkPersona,
  TalkPurpose,
  TalkPurposeId,
  TalkTopic,
  TalkTopicId,
} from "./types"

/* ────────────────────────────── 助教（音色 / 人设） ────────────────────────────── */

export const PERSONAS: TalkPersona[] = [
  {
    id: "mia",
    name: "小美",
    enName: "Mia",
    avatar: "🌸",
    avatarImage: "/avatars/personas/mia.jpg",
    accent: "en-US",
    sampleLine: "Hi! I'm Mia. What would you like to drink today?",
    voice: "youyating",
    voiceLabel: "美式 · 女声 · 温柔",
    tagline: "语速慢、句子短，你说错了她会先接住你的意思再示范",
    style:
      "温柔耐心，语速偏慢，句子短。用户说错时先回应内容，再用一句更自然的话重复一遍作为示范；不打断、不批评。",
    rate: 0.86,
    bestFor: ["daily", "travel", "pronunciation"],
  },
  {
    id: "james",
    name: "詹姆士老师",
    enName: "James",
    avatar: "🎩",
    avatarImage: "/avatars/personas/james.jpg",
    accent: "en-GB",
    sampleLine: "Good morning. Could you tell me a little about your last project?",
    voice: "youxiaoguan",
    voiceLabel: "英式 · 男声 · 严谨",
    tagline: "考官式提问，追问理由和细节，适合考前热身",
    style:
      "严谨克制，英式表达，爱追问理由与细节（Why? How exactly?）。每轮至多问一个问题，语速适中，不用俚语。",
    rate: 0.95,
    bestFor: ["exam", "interview"],
  },
  {
    id: "susan",
    name: "苏珊",
    enName: "Susan",
    avatar: "🎧",
    avatarImage: "/avatars/personas/susan.jpg",
    accent: "en-GB",
    sampleLine: "Oh hey! You will not believe what happened at school today.",
    voice: "youxiaoying",
    voiceLabel: "英式 · 女声 · 活泼",
    tagline: "像朋友聊天，会给反应、会接梗，练日常最放松",
    style:
      "活泼外向，像朋友闲聊，会惊讶、会笑、会分享自己的看法，喜欢用口语化表达和口头语（Oh really? That's wild!）。",
    rate: 1.0,
    bestFor: ["daily", "travel"],
  },
  {
    id: "anna",
    name: "安娜",
    enName: "Anna",
    avatar: "💼",
    avatarImage: "/avatars/personas/anna.jpg",
    accent: "en-US",
    sampleLine: "Thanks for joining. Let's confirm the numbers before Friday.",
    voice: "youxiaomei",
    voiceLabel: "美式 · 女声 · 干练",
    tagline: "商务场景同事口吻，会推进议程、确认结论",
    style:
      "干练专业，商务沟通口吻，会确认理解（Just to confirm…）、推进议程、给出下一步，不用口语缩写。",
    rate: 1.0,
    bestFor: ["business", "interview"],
  },
]

/* ────────────────────────────── 主题（场景） ────────────────────────────── */

export const TOPICS: TalkTopic[] = [
  {
    id: "cafe",
    name: "咖啡店点单",
    icon: "☕️",
    sceneEn: "ordering at a coffee shop",
    brief: "你在街角咖啡店排队点单，店员会问你杯型、冷热、堂食还是带走。",
    keyPhrases: [
      { en: "Could I get a medium latte, please?", zh: "我要一杯中杯拿铁。" },
      { en: "For here or to go?", zh: "堂食还是带走？" },
      { en: "Can I have it with oat milk?", zh: "可以换燕麦奶吗？" },
    ],
    goals: ["点一杯饮品并说清杯型和冷热", "回答堂食/带走并能加一句要求", "结束对话时礼貌收尾"],
  },
  {
    id: "airport",
    name: "机场值机",
    icon: "✈️",
    sceneEn: "checking in at the airport",
    brief: "你在值机柜台，需要托运行李、选座位，可能还要问登机口。",
    keyPhrases: [
      { en: "I'd like to check in for my flight to London.", zh: "我要办理飞伦敦的值机。" },
      { en: "Any bags to check?", zh: "有行李要托运吗？" },
      { en: "Which gate does it leave from?", zh: "在哪个登机口？" },
    ],
    goals: ["说明航班目的地并办值机", "处理行李托运", "问清登机口或时间"],
  },
  {
    id: "restaurant",
    name: "餐厅点餐",
    icon: "🍽️",
    sceneEn: "ordering food at a restaurant",
    brief: "服务员带你入座、递菜单，你需要点菜、提忌口、结账。",
    keyPhrases: [
      { en: "What do you recommend?", zh: "你有什么推荐？" },
      { en: "I'm allergic to peanuts.", zh: "我对花生过敏。" },
      { en: "Could we have the bill, please?", zh: "可以结账吗？" },
    ],
    goals: ["点一道主菜并说明偏好", "提出一个忌口或特殊要求", "结账并礼貌告别"],
  },
  {
    id: "interview",
    name: "求职面试",
    icon: "🧑‍💻",
    sceneEn: "a job interview",
    brief: "面试官会问你的经历、优势和为什么想来这家公司。",
    keyPhrases: [
      { en: "Could you tell me about yourself?", zh: "能做个自我介绍吗？" },
      { en: "I have three years of experience in…", zh: "我有三年……经验。" },
      { en: "What are your strengths?", zh: "你的优势是什么？" },
    ],
    goals: ["用两三句介绍自己的背景", "说明一项与岗位相关的优势", "问一个关于岗位的问题"],
  },
  {
    id: "hospital",
    name: "医院问诊",
    icon: "🏥",
    sceneEn: "seeing a doctor",
    brief: "你不舒服来看医生，需要描述症状、持续时间、过敏史。",
    keyPhrases: [
      { en: "I've had a sore throat for three days.", zh: "我嗓子疼了三天。" },
      { en: "It hurts when I swallow.", zh: "吞咽的时候疼。" },
      { en: "Do I need any medicine?", zh: "需要吃药吗？" },
    ],
    goals: ["说清主要症状", "说明持续时间和严重程度", "问清处理方式或用药"],
  },
  {
    id: "shopping",
    name: "购物退换",
    icon: "🛍️",
    sceneEn: "returning an item at a shop",
    brief: "你买了件衣服想退换，需要说明原因、出示小票、协商方案。",
    keyPhrases: [
      { en: "I'd like to return this, please.", zh: "我想退这个。" },
      { en: "It doesn't fit — can I exchange it?", zh: "尺码不合适，能换吗？" },
      { en: "Do you need the receipt?", zh: "需要小票吗？" },
    ],
    goals: ["说明想退换的商品和原因", "回答店员关于小票/时间的问题", "确认退款或换货方式"],
  },
  {
    id: "hotel",
    name: "酒店入住",
    icon: "🏨",
    sceneEn: "checking in at a hotel",
    brief: "前台办理入住，需要确认订单、问早餐时间和 Wi-Fi。",
    keyPhrases: [
      { en: "I have a reservation under Li.", zh: "我用李的名字订了房。" },
      { en: "What time is breakfast?", zh: "早餐几点？" },
      { en: "Could I get a late checkout?", zh: "可以延迟退房吗？" },
    ],
    goals: ["确认预订并办理入住", "问一项设施或服务信息", "提出一个额外需求"],
  },
  {
    id: "campus",
    name: "校园生活",
    icon: "🎓",
    sceneEn: "talking with a classmate on campus",
    brief: "和同学聊课程、作业截止日、社团活动，约一起自习。",
    keyPhrases: [
      { en: "When is the assignment due?", zh: "作业什么时候交？" },
      { en: "Do you want to study together?", zh: "要一起学习吗？" },
      { en: "I'm swamped this week.", zh: "我这周忙死了。" },
    ],
    goals: ["聊清一项课程或作业信息", "表达自己的时间安排", "约成一件具体的事"],
  },
  {
    id: "travel",
    name: "旅行问路",
    icon: "🗺️",
    sceneEn: "asking for directions while travelling",
    brief: "你在陌生城市迷路了，需要问路、确认交通方式和时间。",
    keyPhrases: [
      { en: "Excuse me, how do I get to the museum?", zh: "请问去博物馆怎么走？" },
      { en: "Is it within walking distance?", zh: "走路能到吗？" },
      { en: "Which line should I take?", zh: "我该坐哪条线？" },
    ],
    goals: ["礼貌开口并说明目的地", "听懂并复述一条路线关键信息", "确认交通方式或时间"],
  },
  {
    id: "gym",
    name: "健身咨询",
    icon: "🏋️",
    sceneEn: "signing up at a gym",
    brief: "教练问你目标、频率、伤病史，给你安排训练计划。",
    keyPhrases: [
      { en: "I want to build some muscle.", zh: "我想增肌。" },
      { en: "How often should I train?", zh: "我该多久练一次？" },
      { en: "I have a bad knee.", zh: "我膝盖不太好。" },
    ],
    goals: ["说清健身目标", "说明可训练频率或限制", "问清一次训练安排"],
  },
  {
    id: "rent",
    name: "租房看房",
    icon: "🏠",
    sceneEn: "viewing an apartment",
    brief: "中介带你看房，你要问租金、押金、水电、入住时间。",
    keyPhrases: [
      { en: "How much is the rent per month?", zh: "月租多少？" },
      { en: "Is utilities included?", zh: "水电费包含在内吗？" },
      { en: "When can I move in?", zh: "什么时候能入住？" },
    ],
    goals: ["问清租金与押金", "确认费用包含范围", "确定入住时间或看下一套"],
  },
  {
    id: "tech",
    name: "科技闲聊",
    icon: "🤖",
    sceneEn: "chatting about technology",
    brief: "和朋友聊 AI、手机、新出的应用，表达喜好和担忧。",
    keyPhrases: [
      { en: "Have you tried the new AI assistant?", zh: "你试过那个新 AI 助手吗？" },
      { en: "I'm a bit worried about privacy.", zh: "我有点担心隐私。" },
      { en: "It saves me so much time.", zh: "它帮我省了很多时间。" },
    ],
    goals: ["表明自己的观点", "给出一个理由或例子", "回应对方的看法"],
  },
]

/* ────────────────────────────── 难度 ────────────────────────────── */

export const LEVELS: TalkLevel[] = [
  {
    id: "a1",
    name: "入门 A1",
    desc: "短句 + 常见词，听不懂会换说法",
    rule:
      "只用最基础的词汇和一般现在时/过去时；单句不超过 12 个词；每次回复不超过 2 句；用户听不懂时用更简单的话重复一遍。",
    maxWords: 25,
    correction: "light",
  },
  {
    id: "a2",
    name: "基础 A2",
    desc: "日常表达，会补充细节",
    rule:
      "使用日常高频词和常见时态；单句不超过 18 个词；每次回复 2~3 句；可以用简单的连接词（because, but, so）。",
    maxWords: 45,
    correction: "normal",
  },
  {
    id: "b1",
    name: "进阶 B1",
    desc: "自然语速，会追问和延伸",
    rule:
      "使用自然的口语表达，允许从句和常见短语动词；每次回复 2~3 句；主动追问一个细节把话题往前推。",
    maxWords: 60,
    correction: "normal",
  },
  {
    id: "b2",
    name: "挑战 B2",
    desc: "接近母语，会有观点和反驳",
    rule:
      "使用接近母语的自然表达、习语和复杂句式；每次回复 2~4 句；会表达观点、提出不同看法或反问。",
    maxWords: 80,
    correction: "strict",
  },
]

/* ────────────────────────────── 目的 ────────────────────────────── */

export const PURPOSES: TalkPurpose[] = [
  {
    id: "daily",
    name: "日常聊天",
    icon: "💬",
    desc: "放松地聊，重点是敢开口",
    strategy:
      "以轻松聊天为主，多回应情绪、多分享自己的看法，让对话自然流动；不要考试式提问。",
  },
  {
    id: "exam",
    name: "考试口语",
    icon: "📝",
    desc: "雅思/托福式提问，练结构与细节",
    strategy:
      "按口语考试节奏提问：先问事实，再追问原因和例子，要求用户给出完整回答；不主动替用户补全答案。",
  },
  {
    id: "business",
    name: "商务职场",
    icon: "📊",
    desc: "会议、汇报、客户沟通",
    strategy:
      "以职场沟通为主：确认信息、推进议程、总结结论；要求表达简洁专业，必要时请用户澄清。",
  },
  {
    id: "pronunciation",
    name: "发音纠音",
    icon: "🔊",
    desc: "逐句示范，盯住发音和重音",
    strategy:
      "重点在发音与语调：每轮挑一个词或短语做慢速示范，指出重音或连读位置，鼓励用户跟读一遍再继续。",
  },
  {
    id: "interview",
    name: "面试准备",
    icon: "🎯",
    desc: "模拟面试官，追问 STAR 细节",
    strategy:
      "扮演面试官：围绕经历、能力、动机提问，追问 STAR 细节（情境、任务、行动、结果），不轻易放过空泛回答。",
  },
  {
    id: "travel",
    name: "旅行应急",
    icon: "🧳",
    desc: "只练能立刻用上的句子",
    strategy:
      "只教能立刻用上的表达：短、准、可复述；每轮给出一个可替换句型，并模拟对方的回应。",
  },
]

/* ────────────────────────────── 查询工具 ────────────────────────────── */

const personaMap = new Map(PERSONAS.map((p) => [p.id, p]))
const topicMap = new Map(TOPICS.map((t) => [t.id, t]))
const levelMap = new Map(LEVELS.map((l) => [l.id, l]))
const purposeMap = new Map(PURPOSES.map((p) => [p.id, p]))

export const DEFAULT_PERSONA_ID = "mia"
export const DEFAULT_TOPIC_ID: TalkTopicId = "cafe"
export const DEFAULT_LEVEL_ID: TalkLevelId = "a2"
export const DEFAULT_PURPOSE_ID: TalkPurposeId = "daily"

export function getPersona(id: string): TalkPersona {
  return personaMap.get(id) ?? personaMap.get(DEFAULT_PERSONA_ID)!
}
/**
 * 把用户自己写的场景补成一份完整的 TalkTopic。
 *
 * 为什么不在 catalog 里预置几百个场景：家长真正想练的往往很具体
 * （「去医院看牙」「退一件毛衣」），与其猜，不如让她自己写一个词，
 * 由模型在这个场景里即兴出题。这里只补齐结构，具体台词交给提示词。
 */
export function synthesizeTopic(custom: { name: string }): TalkTopic {
  const name = custom.name.trim().slice(0, 40) || "自由聊天"
  return {
    id: "custom" as TalkTopicId,
    name,
    icon: "✳️",
    sceneEn: `a real-life scene the learner chose: ${name}`,
    brief: `你自己定的场景：${name}。助教会把自己当成这个场景里的对方，从一句最简单的问话开始。`,
    keyPhrases: [],
    goals: ["接住对方的话", "说清一件事", "把对话推进两轮"],
  }
}

export function getTopic(id: string): TalkTopic {
  return topicMap.get(id as TalkTopicId) ?? topicMap.get(DEFAULT_TOPIC_ID)!
}
export function getLevel(id: string): TalkLevel {
  return levelMap.get(id as TalkLevelId) ?? levelMap.get(DEFAULT_LEVEL_ID)!
}
export function getPurpose(id: string): TalkPurpose {
  return purposeMap.get(id as TalkPurposeId) ?? purposeMap.get(DEFAULT_PURPOSE_ID)!
}

/** 校验一个外部传入的配置（URL / localStorage 可能是脏数据） */
/** 体验开关的取值域与默认值：集中在这里，服务端与客户端读到的是同一份 */
export const REPLY_LENGTHS = ["short", "normal", "long"] as const
export const FOCUSES = ["fluency", "accuracy", "pronunciation"] as const
export const OFF_TOPICS = ["pull", "follow"] as const

function pick<T extends readonly string[]>(list: T, value: unknown, fallback: T[number]): T[number] {
  return typeof value === "string" && (list as readonly string[]).includes(value)
    ? (value as T[number])
    : fallback
}

export function normalizeConfig(raw: unknown) {
  const c = (raw ?? {}) as Record<string, unknown>
  return {
    personaId: typeof c.personaId === "string" && personaMap.has(c.personaId) ? c.personaId : DEFAULT_PERSONA_ID,
    topicId: getTopic(typeof c.topicId === "string" ? c.topicId : "").id,
    levelId: getLevel(typeof c.levelId === "string" ? c.levelId : "").id,
    purposeId: getPurpose(typeof c.purposeId === "string" ? c.purposeId : "").id,
    // 默认「短句 + 流利优先」：面对中小学生，第一句就长会直接把人劝退
    replyLength: pick(REPLY_LENGTHS, c.replyLength, "short"),
    focus: pick(FOCUSES, c.focus, "fluency"),
    offTopic: pick(OFF_TOPICS, c.offTopic, "pull"),
    useCourse: c.useCourse !== false,
    useMistakes: c.useMistakes === true,
    inputMode: c.inputMode === "text" ? ("text" as const) : ("voice" as const),
    // 语速只影响客户端朗读，放 0.5–3 之间兜底，避免旧数据/手改 query 把播放速度拉飞
    speed:
      typeof c.speed === "number" && Number.isFinite(c.speed)
        ? Math.min(3, Math.max(0.5, c.speed))
        : 1,
    // 自定义场景只留一个名字：长度限制在这里做，下游不用再防
    customTopic:
      typeof (c.customTopic as { name?: unknown } | undefined)?.name === "string" &&
      (c.customTopic as { name: string }).name.trim()
        ? { name: (c.customTopic as { name: string }).name.trim().slice(0, 40) }
        : null,
  }
}

/** 助教对某目的是否「推荐」，选择器里打星标用 */
export function isRecommended(persona: TalkPersona, purposeId: TalkPurposeId): boolean {
  return persona.bestFor.includes(purposeId)
}

/** 开场白：静态生成，进页面零延迟、零模型调用 */
export function buildOpeningLine(topic: TalkTopic, level: TalkLevel, persona: TalkPersona): string {
  const scene = topic.sceneEn
  // 按难度给三种颗粒度的开场，都不含具体知识点，保证 AI 下一轮好接。
  if (level.id === "a1" || level.id === "a2") {
    return `Hi! I'm ${persona.enName}. We're ${scene} today. Ready? Let's start — I'll speak first.`
  }
  return `Hi there, I'm ${persona.enName}. Let's practise ${scene}. I'll play the other side and keep it natural — jump in whenever you're ready.`
}
