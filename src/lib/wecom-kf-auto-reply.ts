import type { WecomKfIncomingMessage } from "@/lib/wecom-kf"

/**
 * 微信客服的自动应答规则（纯函数，不碰数据库、不发请求）。
 *
 * 产品形态：用户从任意微信入口（公众号菜单、二维码、网页）进来，落在微信客服
 * 对话框里。没人在线时至少要能回答四类问题 —— 学什么、多少钱、怎么练、怎么退。
 * 其余的引导到菜单或转人工，绝不放任用户对着空气说话。
 *
 * 菜单用的是企业微信的 msgmenu 消息类型：用户点一项，客户端回传一条
 * msgtype=msgmenu、msgmenu.id=我们给的 id 的消息。所以「菜单」既是一条消息，
 * 也是一个**状态载体** —— 用户点完之后我们不需要记住他停在哪一步，
 * 只看 id 就知道该答什么。这也是选菜单式而不是多轮问答的原因：
 * 无状态、可重放、断了重进也能用。
 */

export interface AutoReplyMenuItem {
  /** 点击回传的 id，必须以 menu: 开头，route 据此区分「点菜单」与「打字」 */
  id: string
  /** 菜单上显示的文字（微信客服限制较短，控制在 20 字内） */
  content: string
}

export interface AutoReplyMenu {
  headContent: string
  items: AutoReplyMenuItem[]
  tailContent?: string
}

/** 主菜单：用户发「菜单/帮助/在吗」时的入口 */
export const MAIN_MENU: AutoReplyMenu = {
  headContent: "你好呀，我是喵学未来的客服小助手 👋 可以点下面的问题，也可以直接打字问我。",
  items: [
    { id: "menu:course", content: "你们有什么课程" },
    { id: "menu:price", content: "会员多少钱" },
    { id: "menu:learn", content: "怎么开始练" },
    { id: "menu:refund", content: "如何退款" },
    { id: "menu:human", content: "转人工客服" },
  ],
  tailContent: "学习问题也可以直接问，我看到就回。",
}

/** 菜单点击 → 回答。key 与 MAIN_MENU 的 id 对应，改动时两处一起改。 */
export const MENU_ANSWERS: Record<string, string> = {
  "menu:course":
    "喵学未来主推中译英练习：听写、拼图、逐句精讲、口语跟读，配 AI 私教答疑和每日打卡。\n" +
    "电脑上打开 miaoxueshe.cn 就能试，手机可以用微信登录。",
  "menu:price":
    "会员在 App 里「我的 → 会员中心」查看当前价格，支持按月/按年；新注册用户会先送 7 天体验会员。\n" +
    "学校或机构批量采购，回复「人工」我让同事对接。",
  "menu:learn":
    "建议从「跟读练习」开始：听一句、跟读一句，系统会给出音素级评分，卡住的音标可以点开看口型视频。\n" +
    "每天 10 分钟比一次练一小时有效。",
  "menu:refund":
    "会员购买后 7 天内、且未大量使用课程内容的，可以申请退款。\n" +
    "请回复「人工」，并把订单号或注册手机号发给我，我这边帮你处理。",
  "menu:human":
    "好的，已经帮你标记为需要人工处理，工作时间内会有同事接手。\n" +
    "你可以先把问题、订单号或手机号发在这里，能快不少。",
}

export interface AutoReplyRule {
  id: string
  /** 命中任一关键词即触发（包含匹配，英文已统一转小写） */
  keywords: string[]
  /** 文本回复 */
  reply: string
}

/**
 * 关键词规则。顺序即优先级：越靠前越具体。
 *
 * 「人工」类必须排在很前面 —— 用户说「我要退款，转人工」时，最怕的是机器人
 * 继续背退款条款而不叫人。
 */
export const AUTO_REPLY_RULES: AutoReplyRule[] = [
  {
    id: "human",
    keywords: ["人工", "客服", "投诉", "举报", "你们电话", "电话多少", "微信是多少"],
    reply: MENU_ANSWERS["menu:human"],
  },
  {
    id: "refund",
    keywords: ["退款", "退钱", "退费", "不想要了", "取消订阅", "自动续费"],
    reply: MENU_ANSWERS["menu:refund"],
  },
  {
    id: "price",
    keywords: ["多少钱", "价格", "收费", "费用", "会员", "年费", "月费", "便宜", "优惠", "折扣", "团购"],
    reply: MENU_ANSWERS["menu:price"],
  },
  {
    id: "login",
    keywords: ["登录", "登陆", "验证码", "收不到短信", "密码", "进不去", "打不开", "白屏", "闪退"],
    reply:
      "登录问题先试这三步：\n" +
      "1）短信验证码收不到：等 60 秒再点一次，注意有没有被手机管家拦截；\n" +
      "2）微信登录没反应：换个网络或清一下微信缓存；\n" +
      "3）还是不行，回复「人工」并把手机号发我，我查后台。",
  },
  {
    id: "pronunciation",
    keywords: ["发音", "评测", "打分", "评分", "录音", "麦克风", "音标", "口型"],
    reply:
      "发音评测做在「跟读练习」里：录完音会给出音素级评分，标红的音就是没读准的。\n" +
      "麦克风没声音的话，先在浏览器/微信里允许录音权限，再试一次。",
  },
  {
    id: "course",
    keywords: ["课程", "学什么", "内容", "教材", "单词", "句子", "四级", "雅思", "口语", "音标课"],
    reply: MENU_ANSWERS["menu:course"],
  },
  {
    id: "learn",
    keywords: ["怎么学", "怎么练", "从哪开始", "零基础", "计划", "方法"],
    reply: MENU_ANSWERS["menu:learn"],
  },
]

/** 兜底：什么规则都没命中时只发一次，避免用户每说一句都被机械回复。 */
export const FALLBACK_REPLY =
  "这条我可能答不好，先把常见问题发给你 👇 也可以直接说「转人工」，我看到后接手。"

/** 同一用户在这个窗口内重复触发兜底就不再发，防止刷屏。 */
export const FALLBACK_COOLDOWN_MS = 10 * 60 * 1000

export type AutoReplyDecision =
  | { kind: "text"; text: string; ruleId: string }
  | { kind: "menu"; menu: AutoReplyMenu; ruleId: string }
  | { kind: "none"; reason: "event" | "unsupported" }

/** 触发主菜单的关键词（「在吗」这类开场白占多数） */
const MENU_TRIGGERS = ["菜单", "帮助", "在吗", "在么", "hello", "hi", "你好", "哈喽", "help", "开始"]

function normalize(text: string): string {
  return text.trim().toLowerCase()
}

/**
 * 决定怎么回。
 *
 * 只看消息本身，不看历史 —— 无状态是刻意的：企业微信可能重复投递、可能乱序，
 * 带状态的规则一旦错位就会连环答错。需要「只回一次」的兜底交给调用方按时间节流。
 */
export function decideAutoReply(msg: WecomKfIncomingMessage): AutoReplyDecision {
  // 事件消息（进入会话、转接等）不自动搭话：enter_session 一进来就弹菜单
  // 在微信里显得很吵，用户往往是带着问题来的，先让他说。
  if (msg.msgtype === "event") return { kind: "none", reason: "event" }

  // 点菜单：id 直接映射答案
  if (msg.msgtype === "msgmenu") {
    const id = msg.msgmenu?.id ?? ""
    if (id === "menu:root" || id === "") {
      return { kind: "menu", menu: MAIN_MENU, ruleId: "menu:root" }
    }
    const answer = MENU_ANSWERS[id]
    if (answer) return { kind: "text", text: answer, ruleId: id }
    return { kind: "none", reason: "unsupported" }
  }

  const content = normalize(msg.text?.content ?? "")
  if (!content) return { kind: "none", reason: "unsupported" }

  // 显式要菜单
  if (MENU_TRIGGERS.some((k) => content.includes(k.toLowerCase()))) {
    return { kind: "menu", menu: MAIN_MENU, ruleId: "menu:root" }
  }

  for (const rule of AUTO_REPLY_RULES) {
    if (rule.keywords.some((k) => content.includes(k.toLowerCase()))) {
      return { kind: "text", text: rule.reply, ruleId: rule.id }
    }
  }

  return { kind: "text", text: FALLBACK_REPLY, ruleId: "fallback" }
}
