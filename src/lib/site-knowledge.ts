/**
 * AI 小咪的「站内手册」—— 它能回答网站使用问题的唯一事实来源。
 *
 * 为什么需要这个模块：小咪原先的系统提示词是纯英语老师（"与英语学习无关的话题
 * 礼貌拒绝"），于是用户问"怎么领体验会员""为什么只让我练 5 句""钻石怎么来的"
 * 一律被推走。把事实喂给模型之前，还得先保证事实**本身**不会漂移 ——
 * 所以这里的价格、额度、天数全部从 lib/pricing / lib/membership-benefits /
 * lib/free-time / lib/coins / lib/invite-rules 取，绝不手写数字。
 *
 * 选择策略：按关键词命中挑 top-N（默认 3 条），而不是整本塞进提示词 ——
 * 手册全量约 2k+ token，每条消息都带上会明显抬高成本与首字延迟；而用户一次
 * 通常只问一件事。没命中任何关键词时回退到最常问的三条（领取体验 / 免费时长规则 /
 * 反馈渠道），保证模型至少有几条硬事实可用。
 *
 * 维护约定：新增一条 = 在 SITE_KNOWLEDGE 里加一项（id 唯一、keywords 覆盖用户
 * 可能用的词）。这里**只写站内确定的事实**；退款、发票这类我们没有明确政策的东西
 * 不要凭感觉写，统一引导到人工反馈。
 *
 * 旧名别名：付费档 2026-11 由「畅学版」改名「会员卡」，但存量用户、客服话术、
 * 已发出去的推广素材仍会用旧名 —— 所以 pricing / member-benefits 两条的关键词
 * 里保留「畅学版」，否则用户问「畅学版多少钱」时助手会答「没有这个产品」。
 */
import { formatYuan, planPeriodSuffix, PLANS } from "@/lib/pricing"
import {
  AI_OVERAGE_DIAMOND_COST,
  FREE_AI_ANALYZE_PER_DAY,
  FREE_AI_CHAT_PER_DAY,
  FREE_AI_TALK_PER_DAY,
  FREE_PRONUNCIATION_PER_DAY,
  MEMBER_DAILY_DIAMONDS,
  PARTNER_AI_TALK_PER_DAY,
  PRO_AI_ANALYZE_PER_DAY,
  PRO_AI_CHAT_PER_DAY,
  PRO_AI_TALK_PER_DAY,
  UNLIMITED_LABEL,
} from "@/lib/membership-benefits"
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"
import { COMMISSION_RATE, commissionPercent } from "@/lib/partner-rules"
import { TRIAL_DAYS } from "@/lib/trial-days"
import { COINS_PER_MEMBER_DAY, MAX_MEMBER_DAYS_PER_MONTH } from "@/lib/coins"
import { INVITE_REGISTER_DAYS, purchaseReward } from "@/lib/invite-rules"

/**
 * 小咪回复下方可以直接点的操作。
 *
 * 为什么由服务端下发而不是让模型自由生成链接：链接一旦由模型编，就会出现
 * 不存在的路由或错误参数。这里按命中的手册条目**确定性地**附上入口，
 * 模型只负责解释，点哪里由代码决定。
 */
export interface KnowledgeAction {
  /** 稳定 id：前端按 id 分派行为（如 claim-trial 直接弹确认框） */
  id: string
  label: string
  /** 站内路由；claim-trial 这类由前端执行动作的可以为空 */
  href?: string
  /** 有值则点击前弹确认框 */
  confirm?: string
}

export interface KnowledgeEntry {
  id: string
  title: string
  /** 用户可能用到的词；命中即计分（不区分大小写） */
  keywords: readonly string[]
  /** 给模型看的事实正文，纯文本、短句 */
  body: string
  /** 命中该条目时，回复气泡下方附带的可点击操作 */
  actions?: readonly KnowledgeAction[]
}

/** 价格四档（数字全部来自 lib/pricing，改价自动跟随）。 */
function priceLine(key: "monthly" | "quarterly" | "yearly" | "partner"): string {
  const plan = PLANS.find((p) => p.key === key)
  if (!plan) return ""
  if (plan.lifetime) {
    return `${plan.label}：${formatYuan(plan.firstAmount)} 终身（老用户 ${formatYuan(plan.standardAmount)}）`
  }
  const suffix = planPeriodSuffix(key)
  // 2026-10-21 起订阅档首购与续费同价；「原价」是划线展示锚点，不对应真实收费。
  return `${plan.label}：${formatYuan(plan.firstAmount)}${suffix}，续费同价（原价 ${formatYuan(plan.listAmount ?? plan.standardAmount)}）`
}

export const SITE_KNOWLEDGE: readonly KnowledgeEntry[] = [
  {
    id: "trial",
    title: `免费体验会员（${TRIAL_DAYS} 天）`,
    keywords: ["体验会员", "试用", "免费领", "领取", "3天", "三天", "体验", "trial"],
    body:
      `每位未领过的用户可领取 ${TRIAL_DAYS} 天体验会员，一次性，领取后立即生效。\n` +
      "入口有两处：① 登录后页面顶部的黄色横幅「立即领取」；② 会员中心（/home/membership）顶部的领取按钮。\n" +
      "领取之后两个「领取」入口自动消失，顶部横幅改为显示「体验会员 · 剩余 N 天」的倒计时，可以随时去会员中心升级。",
    actions: [
      {
        id: "claim-trial",
        label: `领取 ${TRIAL_DAYS} 天体验会员`,
        confirm: `确认领取 ${TRIAL_DAYS} 天体验会员？领取后立即生效。`,
      },
      { id: "membership", label: "去会员中心看看", href: "/home/membership" },
    ],
  },
  {
    id: "free-daily-time",
    title: `免费额度：每天 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟，每节课不限句数`,
    keywords: [
      "时长", "多久", "多少时间", "30分钟", "半小时", "免费能练", "只能练", "限制", "解锁", "用完",
      // 2026-11 线上翻车：用户问「免费用户每节课能练多少句？」，关键词全落空，
      // 模型只能答「手册里没有规定」。句数问法必须命中本条。
      "免费用户", "每节课", "多少句", "句数", "几句话", "不限句", "随便练",
    ],
    body:
      `免费账户每天可练 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟，额度内**随便练**：不限句数、不限课程，` +
      "每节课想练多少句都行，全站所有课程的完整内容都可用。\n" +
      `体验会员（${TRIAL_DAYS} 天）和付费会员一样不限练习时长。\n` +
      "额度用完当天暂停练习，次日 0 点（北京时间）自动重置；练习页底栏会实时显示今天的剩余时长。",
    actions: [
      { id: "membership", label: "查看会员方案（不限时长）", href: "/home/membership" },
      { id: "courses", label: "去我的课程开始练", href: "/home/courses" },
    ],
  },
  {
    id: "pricing",
    title: "会员价格",
    keywords: ["价格", "多少钱", "会员卡", "畅学版", "月卡", "季卡", "年卡", "合伙人", "收费", "费用", "299", "199"],
    body:
      [priceLine("monthly"), priceLine("quarterly"), priceLine("yearly"), priceLine("partner")].join("\n") +
      "\n当前为推广期价格，首购与续费同价；划线价只用于价格对比，不参与实际收费。价格为人民币。",
    actions: [{ id: "membership", label: "去开通会员", href: "/home/membership" }],
  },
  {
    id: "member-benefits",
    title: "会员权益",
    keywords: ["会员权益", "会员有什么", "权益", "好处", "特权", "会员卡", "畅学版"],
    body:
      `会员卡（月/季/年）包含：解锁全部课程完整内容、跟读评分${UNLIMITED_LABEL}、` +
      `AI 私教助手每天 ${PRO_AI_CHAT_PER_DAY} 次、AI 口语对话每天 ${PRO_AI_TALK_PER_DAY} 局（一局约 5 轮开口）、` +
      `AI 句子讲解每天 ${PRO_AI_ANALYZE_PER_DAY} 次、` +
      `每天赠送 ${MEMBER_DAILY_DIAMONDS} 颗钻石。\n` +
      "合伙人版（终身）包含上述全部学习权益，且 AI 口语对话提到每天 " +
      PARTNER_AI_TALK_PER_DAY +
      " 局；另加推广分佣资格（推荐会员卡首单 " +
      commissionPercent(COMMISSION_RATE.subscription.first) + " / 续签 " + commissionPercent(COMMISSION_RATE.subscription.renewal) +
      "、合伙人版固定 " + commissionPercent(COMMISSION_RATE.partner.first) + "、专属邀请链接与海报）。",
  },
  {
    id: "free-quota",
    title: "免费用户的每日额度",
    keywords: ["额度", "次数", "每天几次", "跟读次数", "讲解次数", "提问次数", "用完"],
    body:
      `免费用户：跟读评分每天 ${FREE_PRONUNCIATION_PER_DAY} 次、AI 私教助手每天 ${FREE_AI_CHAT_PER_DAY} 次、` +
      `AI 口语对话每天 ${FREE_AI_TALK_PER_DAY} 局、AI 句子讲解每天 ${FREE_AI_ANALYZE_PER_DAY} 次。\n` +
      `免费用户额度用完当天就停；会员的跟读评分${UNLIMITED_LABEL}，AI 私教/讲解/口语超出后每次消耗 ${AI_OVERAGE_DIAMOND_COST} 颗钻石继续。\n` +
      "同一天内的次数在 0 点（北京时间）重置。",
  },
  {
    id: "diamonds",
    title: "钻石与金币",
    keywords: ["钻石", "金币", "怎么获得", "充值", "兑换", "会员天数"],
    body:
      `钻石（付费货币）：会员每天自动赠送 ${MEMBER_DAILY_DIAMONDS} 颗，用于 AI 私教 / 跟读评分 / AI 讲解` +
      `超过每日额度后的消耗，每次 ${AI_OVERAGE_DIAMOND_COST} 颗。免费用户没有钻石。\n` +
      `金币（免费货币）：靠练习与打卡获得，${COINS_PER_MEMBER_DAY} 金币可兑换 1 天会员，` +
      `每月最多兑换 ${MAX_MEMBER_DAYS_PER_MONTH} 天。两种货币用途不交叉：金币不能换 AI 调用。`,
  },
  {
    id: "practice-modes",
    title: "练习模式",
    keywords: ["练习模式", "听写", "拼图", "学习模式", "口语", "指法", "怎么练"],
    body:
      "进入课节前会先选模式，之后也能在练习页右上角切换：\n" +
      "1. 听写：看中文打英文，空格跳到下一个词，Enter 提交；\n" +
      "2. 拼图：点词块拼成句子，适合熟悉语序；\n" +
      "3. 学习：逐句展示单词、音标、释义与语法结构，先学后练；\n" +
      "4. 口语：跟读整句，AI 给出准确度/流畅度评分；\n" +
      "5. 指法：键位跟打，练速度与准确率。",
    actions: [{ id: "courses", label: "去我的课程开始练", href: "/home/courses" }],
  },
  {
    id: "course-structure",
    title: "课程 / 课节 / 句子，以及进度保存",
    keywords: ["课程结构", "课时", "课节", "进度", "换设备", "保存", "继续学习", "学到哪"],
    body:
      "结构是「课程 → 课节 → 句子」；课节列表里的数字是句子数。\n" +
      "练习进度自动保存在服务端：同一账号换设备登录后，在课程详情点「继续学习」会回到上次的位置。\n" +
      "「我的课程」= 你获取过的课 ∪ 练习过的课，入口在左侧菜单。",
    actions: [{ id: "courses", label: "打开我的课程", href: "/home/courses" }],
  },
  {
    id: "bind-phone",
    title: "绑定或更换手机号",
    keywords: ["手机号", "绑定", "换号", "解绑", "微信登录", "账号"],
    body:
      "微信登录后建议在「我的 → 账户设置 → 账号安全」里绑定手机号，绑定后用微信或手机号都能进同一个账号。\n" +
      "换绑电话也在这里：手机号右侧点「更换」，收新号码的验证码即可，换完原手机号立即不能再登录，" +
      "学习记录、会员权益、分销关系都不受影响。\n" +
      "解绑和账号合并需要人工核对，请走首页底部「客户服务与支持 → 建议反馈」。",
  },
  {
    id: "invite",
    title: "邀请好友",
    keywords: ["邀请", "好友", "分享", "奖励", "推广", "佣金"],
    body:
      `好友通过你的邀请链接注册，会直接获得 ${INVITE_REGISTER_DAYS} 天体验会员（与主动领取的 ${TRIAL_DAYS} 天相同，只是注册时自动到账，不用再点领取）。\n` +
      `好友首次购买会员时，**只有你**获得会员天数奖励（月/季卡 ${purchaseReward("monthly")?.inviterDays} 天、年卡 ${purchaseReward("yearly")?.inviterDays} 天）；被邀请人不再额外赠送天数。邀请关系终身有效，好友什么时候首购都发。\n` +
      "「推广中心」里的合伙人分佣是另一套：现金佣金，需要合伙人版。",
    actions: [{ id: "home-invite", label: "去首页生成邀请海报", href: "/home" }],
  },
  {
    id: "feedback",
    title: "反馈问题 / 联系客服",
    keywords: ["反馈", "客服", "投诉", "建议", "bug", "报错", "联系", "人工", "退款", "发票"],
    body:
      "两个渠道：① 首页底部「客户服务与支持」里的「建议反馈」；② 用户菜单里的「问题反馈」。\n" +
      "反馈会进入后台工单并推送给管理员微信，通常 24 小时内处理。\n" +
      "退款、发票、账号合并等需要人工核对的事项，请通过反馈提交，并附上订单号或手机号。\n" +
      "你也可以直接点本对话下方的「提交反馈」，它会自动带上最近的问答记录。",
    actions: [{ id: "home-feedback", label: "去首页提一条建议", href: "/home" }],
  },
  {
    id: "review",
    title: "错题复习与单词本",
    keywords: ["错题", "复习", "间隔", "单词本", "生词", "收藏"],
    body:
      "错题会进入间隔重复队列，入口在左侧「复习」；答错的句子会按 SM-2 的节奏安排下次出现。\n" +
      "练习中点任意单词可查看释义、音标并加入单词本；单词本入口在左侧「单词本」。",
    actions: [{ id: "review", label: "去复习错题", href: "/home/review" }],
  },
]

/** 没有任何关键词命中时，至少把最常问的三件事交给模型。 */
const DEFAULT_IDS = ["trial", "free-daily-time", "feedback"] as const

/**
 * 按用户这句话挑出手册条目（命中关键词越多越靠前，最多 limit 条）。
 * 纯函数，便于单测；不做分词，中文按子串匹配即可覆盖日常问法。
 */
export function selectSiteKnowledge(message: string, limit = 3): KnowledgeEntry[] {
  const q = message.toLowerCase()
  const scored = SITE_KNOWLEDGE.map((entry) => ({
    entry,
    score: entry.keywords.reduce((n, k) => (q.includes(k.toLowerCase()) ? n + 1 : n), 0),
  }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)

  if (scored.length > 0) return scored.slice(0, limit).map((x) => x.entry)
  return SITE_KNOWLEDGE.filter((e) => (DEFAULT_IDS as readonly string[]).includes(e.id))
}

/**
 * 按命中的手册条目收集可点击操作（按 id 去重，最多 limit 个）。
 *
 * 与 `selectSiteKnowledge` 分开导出的原因：提示词要用「条目正文」，前端要用
 * 「操作」，两件事都从同一份命中结果派生，避免各算一次导致正文说不支持、
 * 按钮却出现（或反过来）。
 */
export function selectKnowledgeActions(message: string, limit = 3): KnowledgeAction[] {
  const seen = new Set<string>()
  const out: KnowledgeAction[] = []
  for (const entry of selectSiteKnowledge(message)) {
    for (const action of entry.actions ?? []) {
      if (seen.has(action.id)) continue
      seen.add(action.id)
      out.push(action)
      if (out.length >= limit) return out
    }
  }
  return out
}

/** 拼成给模型看的「站内手册」段落。 */
export function renderSiteKnowledge(entries: readonly KnowledgeEntry[]): string {
  return entries.map((e) => `### ${e.title}\n${e.body}`).join("\n\n")
}
