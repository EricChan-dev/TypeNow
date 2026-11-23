/**
 * 会员权益的唯一事实源。
 *
 * ── 为什么要单独一个模块 ──────────────────────────────────────────────────────
 *
 * 价格页曾经把同一批权益在 4 处各写一份（`PricingClient` 的 7 条卡片卖点、
 * `pricing/page` 的对比表、`page` 首页的 6 条、`terms` 的措辞），结果漂移成
 * 「7 条里 4 条是代码里不存在的功能」（听说读写全覆盖 / 自定义上传 / 报告导出 /
 * 会员徽章），另 3 条则是「功能真实存在，但不属于会员专属」（音素级纠音、
 * FSRS、AI 私教）—— 后者同样有害：用户会以为买到了差异化，实际人人都有。
 *
 * 这与仓库里已经踩过的两个坑同形，所以用同一套解法：
 *   - 管理端鉴权曾有三份判定，后来收敛到 `lib/admin-identity`；
 *   - `TRIAL_DAYS` 曾散落多处，后来收敛到 `lib/trial-days`。
 *
 * ── 三条设计约束 ────────────────────────────────────────────────────────────
 *
 * 1. **额度数字既被接口强制、也被文案展示，所以必须是同一份常量。**
 *    接口（evaluate / chat / analyze）从这里 import 上限值，文案也用同样的值渲染 ——
 *    改一个数就两边同时生效，不存在「文案写 30 次、代码只给 3 次」的可能。
 *
 * 2. **每条权益必须声明 `gate`（兑付方式）。** 这是防漂移的核心：
 *    `quota` 要求会员额度严格大于免费额度，`content` 对应唯一真实的内容门禁，
 *    而「免费用户也有」的能力**不允许**出现在 PRO_BENEFITS 里 ——
 *    它们统一进 INCLUDED_FOR_EVERYONE，由单测把关（见
 *    `src/__tests__/membership-benefits.test.ts`）。
 *
 * 3. **推广权益重新装回付费档（2026-10-10，⚠️ 未经律师复核）。**
 *    2026-09-29 曾把推广权益从付费档拆出（拆成 LIFETIME_BENEFITS 学习权益 +
 *    PROMOTER_BENEFITS 免费权益），理由是《禁止传销条例》第七条(二)「变相入门费」。
 *
 * 2026-10-10 为对齐现行合伙人版，这条解绑**被改了回来**：
 *    合伙人版（¥699）重新包含推广/佣金权益。这与
 *    `docs/distribution-compliance.md:27-28` 的复核触发条件
 *    （「把推广资格与任何付费商品重新绑定」→ 改代码前先找律师）**直接冲突**，
 *    该复核尚未进行。决策方已书面确认承担风险。
 *
 *    风险评估与完整的反向改动清单见 docs/membership-alignment-risk-2026-10.md。
 *
 * 本模块**不得引入 db / drizzle**：价格页是客户端组件，拖进服务端依赖会污染
 * 浏览器 bundle（与 `lib/trial-days` 同样的理由）。
 */

import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"
import {
  ATTRIBUTION_LABEL,
  COMMISSION_RATE,
  commissionPercent,
} from "@/lib/partner-rules"
import { COINS_PER_MEMBER_DAY, MAX_MEMBER_DAYS_PER_MONTH } from "@/lib/coins"
import { findPlan, formatYuan, type PlanKey } from "@/lib/pricing"

/** 一天的毫秒数。额度按「上海日历日」重置，与打卡、钻石统计同一口径。 */
export const DAY_MS = 24 * 60 * 60 * 1000

/**
 * 会员档位（额度口径）。
 *
 * 免费 / 会员卡（月·季·年）/ 合伙人版（¥699 终身买断）。
 * 合伙人**不是**「会员 + 推广资格」这么简单：它在 AI 口语额度上单独一档
 * （见下方 aiTalkDailyLimit）；跟读评分则**不分档** —— 会员与合伙人都真正
 * 不限次数（见 pronunciationDailyLimit）。判定必须从这里出，
 * 各路由不要自己写 `isPro ? A : B`。
 */
export type MembershipTier = "free" | "pro" | "partner"

/** 由用户身份推出档位。合伙人一定是会员（买断时同时置 isPro），所以先看 isPro。 */
export function membershipTier(isPro: boolean, isPartner = false): MembershipTier {
  if (!isPro) return "free"
  return isPartner ? "partner" : "pro"
}

/**
 * 跟读评分（有道语音评测）的每日额度。
 *
 * **2026-10 重定标（原 3/30）：** 3 次连一句都练不到位 —— 一次跟读会话的自然用量
 * 约是「一节课 10 句 × 每句 2–3 遍 ≈ 20–30 次」，免费 3 次/天违背了
 * 「免费档要给完整体验单元」的原则（与免费时长同理：每天 30 分钟内全站课程完整可用）。
 *
 * **2026-11-19 再次调整：会员（含合伙人版）改为不限次数。**
 * 用户原话「我们会员卡和合伙人都不限使用次数」。此前会员是 100 次/天，超额还要
 * 扣钻石 —— 那是把"已付费"的人挡在门外，体验上说不通：跟读评分本来就是练习动作，
 * 一句读 3 遍是常态，100 次对认真练的人只够半小时。
 *
 * 现在：免费 10 次/天（维持硬停，他们没有钻石，想扣也没得扣）；
 * 会员/合伙人 **不限**（`pronunciationDailyLimit()` 返回 null）。
 * 会员既然不限次数，原先"超额扣钻石"的兜底对会员也就不可能触发了 ——
 * evaluate 路由仍保留那段代码：它对**免费用户**永远不成立，但一旦将来有人把
 * 会员额度改回有限值，兜底能立刻接上，不需要重新设计。
 *
 * 成本口径：有道按量约 ¥0.005/次（资源包 5 万次 ¥212 ≈ ¥0.0042/次）。
 * 不限次数后单会员成本不再有上限，所以只在**技术层**留了按 IP 的防滥用闸
 * （见 evaluate 路由的 MAX_EVALUATE_PER_IP_HOUR，会员档另有一个更宽的值）——
 * 那不是产品额度，正常人用不到，脚本刷才会撞上。
 */
export const FREE_PRONUNCIATION_PER_DAY = 10

/** 会员/合伙人的跟读评分不限次数 —— 这个常量只是给文案与测试一个可引用的名字。 */
export const PRO_PRONUNCIATION_UNLIMITED = true

/** 不限次数的展示文案（价格页、对比表、额度卡片共用，避免各处写法不一致）。 */
export const UNLIMITED_LABEL = "不限次数"

/**
 * 跟读评分的每日上限：**null 表示不限次数**。
 *
 * 用 null 而不是 `Number.MAX_SAFE_INTEGER`：调用方（evaluate / limit 路由）
 * 用 `=== null` 判断就能整段跳过计数，不会悄悄往 rate-limit 桶里写一个天文数字。
 */
export function pronunciationDailyLimit(isMember: boolean): number | null {
  return isMember ? null : FREE_PRONUNCIATION_PER_DAY
}

/**
 * AI 私教助手（DeepSeek）的每日免费提问次数。
 *
 * **2026-09-29 修正：原值 free=0 / pro=2 是一次误抄。**
 * 免费用户一次都用不了，而会员也才 2 次 —— 免费/付费的梯度完全失衡。
 *
 * 现在：免费 3 次/天，会员 20 次/天。
 * 会员真正的 AI 优势还有第二层：每日赠送钻石（见 MEMBER_DAILY_DIAMONDS）。
 *
 * 成本口径：会员每天 20 次免费 + 30 钻（÷5 钻/次 = 6 次）= 26 次，
 * 按单次约 ¥0.007 估算 ≈ **¥5.5/月**，占 ¥29 月卡约 19%。
 */
export const FREE_AI_CHAT_PER_DAY = 3
export const PRO_AI_CHAT_PER_DAY = 20

/**
 * AI 口语对练的每日对话局数。
 *
 * 口径是「一局」而不是「一轮」：一次练习通常 5 轮，按轮计会把权益页的
 * 「每天 N 次」放大 5 倍，用户看到的次数与实际开口次数对不上。
 *
 * **2026-11 提额：会员 20 → 30 局，合伙人单列 50 局。**
 * 成本依据：一局 5 轮 ≈ LLM ¥0.003/轮 + 朗读 TTS ¥0.012/轮 ≈ ¥0.075/局，
 * 打满 30 局 ≈ ¥2.25/天。看起来比月卡的一天 ¥0.97 高，但 30 局 ≈ 150 轮
 * 真实开口、等于连说 1.5 小时 —— 现实中不存在天天打满的用户
 * （全站历史累计只有 79 次 ai-talk-turn 调用）。提额的实质成本接近于零，
 * 换来一个可量化、可比较的卖点。
 *
 * 合伙人 50 局是**公开差异点**（不像跟读软闸那样隐藏），所以文案里照实写。
 */
export const FREE_AI_TALK_PER_DAY = 3
export const PRO_AI_TALK_PER_DAY = 30
export const PARTNER_AI_TALK_PER_DAY = 50

/** AI 口语对话的每日生效上限。路由一律通过它取值。 */
export function aiTalkDailyLimit(tier: MembershipTier): number {
  if (tier === "partner") return PARTNER_AI_TALK_PER_DAY
  if (tier === "pro") return PRO_AI_TALK_PER_DAY
  return FREE_AI_TALK_PER_DAY
}

/**
 * 会员每日赠送的钻石。
 *
 * 我们**不**用「每月 1 号发一大笔」：那需要定时任务，而本仓库没有定时任务
 * （见 `lib/commission-safety.ts` 的说明，它也是靠懒补偿规避的）。
 * 改为**按需懒发放** —— 用户每次进站时补发当日份，靠 `diamond_logs` 上的
 * 唯一索引（`uk_diamond_grant_day`）保证一天只发一次，不需要任何调度器。
 *
 * 钻石只用于 AI 私教 / 跟读评分 / AI 讲解**超出每日免费额度之后**的消耗，
 * 即真金白银的调用，所以这个数字直接决定成本上限：30 钻 ÷ 5 钻/次 = 6 次/天。
 */
export const MEMBER_DAILY_DIAMONDS = 30

/**
 * AI 类功能**超出每日免费额度之后**的钻石单价（私教 / 跟读评分 / 讲解统一）。
 *
 * 曾经只有 chat 路由硬编码这个数（`const COST = 5`），跟读评分与讲解的超额
 * 则是「当天硬停」—— 三个路径统一接钻石兜底后，这里成为唯一事实源：
 * 30 钻（MEMBER_DAILY_DIAMONDS）÷ 5 钻/次 = 每天 6 次额外调用，成本上限不变。
 *
 * 只对会员生效：免费用户的钻石恒为 0（钻石只能由 member_grant 或未来充值获得，
 * 见 db/schema.ts 的 users.diamonds 注释），所以免费用户超额仍然是硬停。
 */
export const AI_OVERAGE_DIAMOND_COST = 5

/**
 * AI 句子讲解（内部实现是 /api/knowledge/analyze）的每日额度。
 *
 * 与上两项不同，这一项**免费用户也有**（它有全局缓存兜底：同一个句子只要有
 * 任何人解析过，后续所有人命中缓存都不计费也不限流）。所以这里不是"免费没有"，
 * 而是"免费够用、会员更宽"：
 *
 *   免费 30 次/天 —— 一个学习者一天认真读 30 句新句子的解析，已经远超正常使用；
 *   会员 200 次/天 —— 给批量精读/刷题的人留出空间。
 *
 * 为什么要设每日上限：单次解析的 prompt 与响应都很长，是真金白银的调用。
 * 此前只有「20 次/小时」的窗口 —— 折算下来一天最多 480 次，且**没有任何每日封顶**。
 */
export const FREE_AI_ANALYZE_PER_DAY = 30
export const PRO_AI_ANALYZE_PER_DAY = 200

// ── 超额提示文案（429 与只读额度接口共用，防「卡片说的」与「被拒时说的」漂移）──
//
// evaluate 路由的 429 与 /api/youdao/evaluate/limit 的额度卡片曾各自拼一份模板串：
// 数值虽然同源，措辞却可能各自演化 —— limit 路由的注释里明确记着这个担忧。
// 收敛成函数后，「同一身份 + 同一钻石余额」必然得到同一句话。
// 接钻石兜底后，会员的提示多一层口径：钻石够 → 引导消耗钻石继续，不足 → 明天再来。

/**
 * 跟读评分额度用尽的提示（evaluate 路由 429 与 limit 接口共用）。
 *
 * 2026-11-19 起会员不限次数，所以这条文案**实际只会出现在免费档**。会员分支
 * 保留下来是防御性的：万一哪天额度又改回有限值，这里的措辞不需要重写；
 * 同时它也提醒后来人"会员不该走到这个分支"。
 */
export function pronunciationQuotaExhaustedMessage(isMember = false): string {
  if (!isMember) {
    return `今日免费评测次数已用完（每天 ${FREE_PRONUNCIATION_PER_DAY} 次），开通会员可不限次数`
  }
  return `今日评测次数已用完，请明天再试；如为会员请联系客服（会员应为不限次数）`
}

/** AI 口语对练每日额度用尽的提示（ai-talk/turn 429 与 limit 接口共用）。 */
export function aiTalkQuotaExhaustedMessage(tier: MembershipTier): string {
  if (tier === "free") {
    return `今日免费 AI 口语对话次数已用完（每天 ${FREE_AI_TALK_PER_DAY} 局），开通会员可提升至每天 ${PRO_AI_TALK_PER_DAY} 局`
  }
  const limit = aiTalkDailyLimit(tier)
  return `今日 AI 口语对话次数已用完（${tier === "partner" ? "合伙人版" : "会员"}每天 ${limit} 局），明天 00:00 后恢复`
}

/** AI 句子讲解每日额度用尽的提示（analyze 路由 429 用）。 */
export function analyzeQuotaExhaustedMessage(isPro: boolean, diamondBalance = 0): string {
  if (!isPro) {
    return `今日讲解额度已用完（每天 ${FREE_AI_ANALYZE_PER_DAY} 次），开通会员可提升至每天 ${PRO_AI_ANALYZE_PER_DAY} 次`
  }
  if (diamondBalance >= AI_OVERAGE_DIAMOND_COST) {
    return `今日讲解额度已用完（会员每天 ${PRO_AI_ANALYZE_PER_DAY} 次），可消耗 ${AI_OVERAGE_DIAMOND_COST} 颗钻石继续（剩余 ${diamondBalance} 颗）`
  }
  return `今日讲解额度已用完（会员每天 ${PRO_AI_ANALYZE_PER_DAY} 次），钻石也不足（每次需 ${AI_OVERAGE_DIAMOND_COST} 颗），请明天再来`
}

/**
 * 权益的兑付方式。`kind` 决定了它能不能算作会员卖点：
 *   - `content` ：内容解锁（本项目唯一真实门禁 = 免费档练习时长，见 lib/free-time）
 *   - `quota`   ：同一能力，会员每日次数更多（必须 pro > free）
 *   - `grant`   ：会员每日固定发放的资源（钻石）。免费用户拿不到，但不是"次数更多"
 *   - `lifetime`：合伙人版的学习权益（一次买断，永久有效）
 *   - `promoter`：**合伙人版专属**推广权益（2026-10-10 起重新与付费绑定）
 */
export type BenefitGate =
  | { kind: "content" }
  /** `proPerDay: null` = 会员不限次数（跟读评分自 2026-11-19 起如此）。 */
  | { kind: "quota"; freePerDay: number; proPerDay: number | null }
  | { kind: "grant"; diamondsPerDay: number }
  | { kind: "lifetime" }
  | { kind: "promoter" }

export interface Benefit {
  /** 稳定标识，供单测与埋点引用 */
  id: string
  label: string
  claim: string
  gate: BenefitGate
}

/**
 * **会员专属**（免费用户没有或明显更少）。
 * 这张表就是价格页上要展示的 Pro 权益清单。
 */
export const PRO_BENEFITS: readonly Benefit[] = [
  {
    id: "all-courses",
    label: "解锁全部课程内容",
    claim: `全部课程的完整句子，不限练习时长（免费档每天 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟）`,
    gate: { kind: "content" },
  },
  {
    id: "pronunciation",
    label: "跟读评分",
    claim: `语音评测${UNLIMITED_LABEL}（免费用户每天 ${FREE_PRONUNCIATION_PER_DAY} 次）`,
    gate: {
      kind: "quota",
      freePerDay: FREE_PRONUNCIATION_PER_DAY,
      // null = 不限次数，见 pronunciationDailyLimit()
      proPerDay: null,
    },
  },
  {
    id: "ai-chat",
    label: "AI 私教助手",
    claim: `每天 ${PRO_AI_CHAT_PER_DAY} 次免费提问（免费用户每天 ${FREE_AI_CHAT_PER_DAY} 次），超出后消耗钻石`,
    gate: { kind: "quota", freePerDay: FREE_AI_CHAT_PER_DAY, proPerDay: PRO_AI_CHAT_PER_DAY },
  },
  {
    id: "ai-talk",
    label: "AI 口语对话",
    // 用「局」而不是「次」：一局约 5 轮真实开口，这个数字才对得上用户的体感。
    claim: `每天 ${PRO_AI_TALK_PER_DAY} 局 AI 口语对话，一局约 5 轮开口（免费用户每天 ${FREE_AI_TALK_PER_DAY} 局）`,
    gate: {
      kind: "quota",
      freePerDay: FREE_AI_TALK_PER_DAY,
      proPerDay: PRO_AI_TALK_PER_DAY,
    },
  },
  {
    id: "ai-analyze",
    // 用户面统一叫「讲解」：内部代码里叫 analyze/解析，但那是对实现的描述。
    // 曾经价格页写「解析」、功能介绍页写「讲解」，同一个能力两个名字。
    label: "AI 句子讲解",
    claim: `每天 ${PRO_AI_ANALYZE_PER_DAY} 次讲解（免费用户每天 ${FREE_AI_ANALYZE_PER_DAY} 次）`,
    gate: {
      kind: "quota",
      freePerDay: FREE_AI_ANALYZE_PER_DAY,
      proPerDay: PRO_AI_ANALYZE_PER_DAY,
    },
  },
  {
    id: "member-diamonds",
    label: "每日赠送钻石",
    claim: `会员每天获得 ${MEMBER_DAILY_DIAMONDS} 颗钻石，用于 AI 助手与语音评测的超额消耗`,
    gate: { kind: "grant", diamondsPerDay: MEMBER_DAILY_DIAMONDS },
  },
]

/**
 * **所有用户都有**（含免费）。
 *
 * 它们**不是**会员卖点：写进 Pro 清单会让人以为"买了才有"，实际免费就能用 ——
 * 这正是价格页改版前犯的错。单独列出来的用途是「如实展示免费能拿到什么」，
 * 让用户明白付费买的是**更多内容与额度**，而不是解锁基本功能。
 */
export const INCLUDED_FOR_EVERYONE: readonly string[] = [
  "中译英打字练习（整句与分块）",
  "间隔重复复习，全部历史无上限",
  "深度学习统计与进步曲线",
  "生词本与句子笔记",
  "每日打卡与任务奖励",
  "练习即得金币",
  `金币兑换会员天数（${COINS_PER_MEMBER_DAY} 金币 = 1 天，每月最多 ${MAX_MEMBER_DAYS_PER_MONTH} 天）与道具`,
]

/**
 * 合伙人版专属的**学习**权益。
 *
 * ⚠️ 2026-10-10 起，合伙人版还包含推广权益（见 PROMOTER_BENEFITS）。
 * 两者分开表达只是为了 UI 分区，**不再表示「推广与付费无关」**。
 */
export const LIFETIME_BENEFITS: readonly Benefit[] = [
  {
    id: "lifetime-access",
    label: "永久免费解锁全部会员功能",
    claim: "一次买断，终身有效，不再续费",
    gate: { kind: "lifetime" },
  },
  {
    // 2026-11：合伙人需要一条**可比较**的额度差异，否则 ¥699 与 ¥199 的
    // 学习权益读起来完全一样（只差推广资格，而推广资格按合规要求不上购买页）。
    // AI 口语的局数是公开数字，拿它当差异点最干净；跟读评分对会员与合伙人
    // 都是**真正的不限次数**（服务端没有任何日额度），所以那一项只写「不限次数」。
    id: "lifetime-quota",
    label: "更高的 AI 口语额度",
    claim: `AI 口语对话每天 ${PARTNER_AI_TALK_PER_DAY} 局（会员卡 ${PRO_AI_TALK_PER_DAY} 局）；跟读评测${UNLIMITED_LABEL}`,
    gate: { kind: "lifetime" },
  },
]

/**
 * 推广权益：**合伙人版专属**。
 *
 * ⚠️ **2026-10-10 变更，未经律师复核。**
 * 这张表此前是「免费，任何注册用户均可加入」（2026-09-29 合规改造），
 * 现改为随合伙人版（¥699）附赠 —— 即「付费取得推广资格」。
 *
 * 这直接命中《禁止传销条例》第七条(二)「变相入门费」，也是
 * `docs/distribution-compliance.md:27-28` 列明的「改代码前先找律师」触发条件。
 * 决策方已书面确认承担风险；风险评估见
 * docs/membership-alignment-risk-2026-10.md。
 */
export const PROMOTER_BENEFITS: readonly Benefit[] = [
  {
    id: "promoter-invite",
    label: "专属邀请链接 / 二维码 / 海报",
    claim: "生成专属邀请链接与分享海报",
    gate: { kind: "promoter" },
  },
  {
    id: "promoter-commission-first",
    label: `会员卡首单佣金 ${commissionPercent(COMMISSION_RATE.subscription.first)}`,
    claim: `邀请关系${ATTRIBUTION_LABEL}：被推荐人注册后购买会员卡（月/季/年）并按实际成交金额计佣，没有时间期限`,
    gate: { kind: "promoter" },
  },
  {
    id: "promoter-commission-renew",
    label: `会员卡续签佣金 ${commissionPercent(COMMISSION_RATE.subscription.renewal)}`,
    claim: `被推荐人续签会员卡按实际成交金额计佣；合伙人版订单固定 ${commissionPercent(COMMISSION_RATE.partner.first)}（终身买断、无续签）`,
    gate: { kind: "promoter" },
  },
  {
    id: "promoter-withdraw",
    label: "提现",
    // 口径按代码事实：partner/withdraw 只支持**全额提现**，没有"¥50 起"这个门槛。
    claim: "全额提现至微信零钱",
    gate: { kind: "promoter" },
  },
  {
    id: "promoter-dashboard",
    label: "实时数据看板",
    claim: "邀请数、转化率、待结算收益",
    gate: { kind: "promoter" },
  },
]

/**
 * 价格页对比表的列。
 *
 * `lifetime` 与 `quarterly` 是 2026-09-29 新增；此前只有 free/monthly/yearly/partner。
 * 列名从 `partner` 改为 `lifetime`：key 可以保留历史名（数据库 enum 不动），
 * 但**展示层的字段名应当表达语义**，否则下一个人会以为这一列卖的是推广资格。
 */
export interface ComparisonRow {
  feature: string
  free: string
  monthly: string
  quarterly: string
  yearly: string
  lifetime: string
}

/** 价格页对比表的「无此项」标记：渲染层据此显示为横杠。 */
export const NOT_APPLICABLE = "-"

/**
 * 价格单元格：**首期优惠价**（新用户首次购买）+ 标准价。
 *
 * 单价一律取自 `lib/pricing`，不在这里另写一份数字。
 *
 * 标签**分档措辞**，因为两类卡的「第二个价格」性质不同：
 *   - 月/季/年卡：首购与续费同价 → 标「续费同价」，并展示划线原价（listAmount）；
 *   - 终身卡：没有续费这回事 → 标「原价」，指向划线锚点。
 *
 * ⚠️ 2026-11-02 起**四种卡的划线价都是纯展示锚点**（`standardAmount` 已改为
 * 与 `firstAmount` 同值），因此不再有「老用户价」这种说法 —— 任何人买合伙人版
 * 都是 ¥699。此前这里写「老用户 ¥1999」描述的是一个**已经不存在的收费规则**
 * （2026-11 就因此出过「老用户升级被报 ¥1999」的事故），留着只会被当成真的。
 * 风险与决策留痕见 lib/pricing 文件头。
 */
function priceCell(key: PlanKey, unit: string): string {
  const plan = findPlan(key)
  if (!plan) return NOT_APPLICABLE
  // 划线价一律取 listAmount；只有它没设时才回落到 standardAmount（当前两者
  // 对订阅档同值，回落分支实际不会被走到，留作加档时的兜底）。
  const listFen = plan.listAmount ?? plan.standardAmount
  const anchor = listFen > plan.firstAmount ? ` · 划线原价 ${formatYuan(listFen)}` : ""
  if (plan.lifetime) {
    return `${formatYuan(plan.firstAmount)} 终身${anchor}`
  }
  return `${formatYuan(plan.firstAmount)}${unit}（续费同价${anchor}）`
}

/**
 * 价格页的功能对比表。
 *
 * 与改版前的关键差别是**多了「免费」这一列**：没有它，这张表只能回答
 * 「买哪个付费档」，永远回答不了「为什么要付费」。免费列的内容与
 * INCLUDED_FOR_EVERYONE / PRO_BENEFITS 保持一致。
 *
 * **2026-10-10：把推广类 4 行装回「合伙人版」列。**
 * 它们原本挂在合伙人列（2026-09-29 因合规改造删除），现在重新加回，
 * 与 PROMOTER_BENEFITS 改为合伙人版专属保持一致。
 * ⚠️ 未经律师复核，见 docs/membership-alignment-risk-2026-10.md。
 */
export const COMPARISON_ROWS: readonly ComparisonRow[] = [
  {
    feature: "课程内容",
    free: `每天可练 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟（内容完整）`,
    monthly: "全部课程不限时长",
    quarterly: "全部课程不限时长",
    yearly: "全部课程不限时长",
    lifetime: "全部课程不限时长",
  },
  {
    feature: "打字练习",
    free: "无限",
    monthly: "无限",
    quarterly: "无限",
    yearly: "无限",
    lifetime: "无限",
  },
  {
    feature: "跟读评分",
    free: `每天 ${FREE_PRONUNCIATION_PER_DAY} 次`,
    monthly: UNLIMITED_LABEL,
    quarterly: UNLIMITED_LABEL,
    yearly: UNLIMITED_LABEL,
    lifetime: UNLIMITED_LABEL,
  },
  {
    feature: "AI 私教助手",
    free: `每天 ${FREE_AI_CHAT_PER_DAY} 次`,
    monthly: `每天 ${PRO_AI_CHAT_PER_DAY} 次`,
    quarterly: `每天 ${PRO_AI_CHAT_PER_DAY} 次`,
    yearly: `每天 ${PRO_AI_CHAT_PER_DAY} 次`,
    lifetime: `每天 ${PRO_AI_CHAT_PER_DAY} 次`,
  },
  {
    feature: "AI 口语对话",
    free: `每天 ${FREE_AI_TALK_PER_DAY} 局`,
    monthly: `每天 ${PRO_AI_TALK_PER_DAY} 局`,
    quarterly: `每天 ${PRO_AI_TALK_PER_DAY} 局`,
    yearly: `每天 ${PRO_AI_TALK_PER_DAY} 局`,
    // 合伙人单列更高额度：这是 ¥699 相对 ¥199 唯一能量化的学习权益差异
    lifetime: `每天 ${PARTNER_AI_TALK_PER_DAY} 局`,
  },
  {
    feature: "AI 句子讲解",
    free: `每天 ${FREE_AI_ANALYZE_PER_DAY} 次`,
    monthly: `每天 ${PRO_AI_ANALYZE_PER_DAY} 次`,
    quarterly: `每天 ${PRO_AI_ANALYZE_PER_DAY} 次`,
    yearly: `每天 ${PRO_AI_ANALYZE_PER_DAY} 次`,
    lifetime: `每天 ${PRO_AI_ANALYZE_PER_DAY} 次`,
  },
  {
    feature: "会员每日钻石",
    free: NOT_APPLICABLE,
    monthly: `${MEMBER_DAILY_DIAMONDS} 颗/天`,
    quarterly: `${MEMBER_DAILY_DIAMONDS} 颗/天`,
    yearly: `${MEMBER_DAILY_DIAMONDS} 颗/天`,
    lifetime: `${MEMBER_DAILY_DIAMONDS} 颗/天`,
  },
  {
    feature: "间隔重复复习",
    free: "全部历史",
    monthly: "全部历史",
    quarterly: "全部历史",
    yearly: "全部历史",
    lifetime: "全部历史",
  },
  {
    feature: "学习统计",
    free: "深度统计",
    monthly: "深度统计",
    quarterly: "深度统计",
    yearly: "深度统计",
    lifetime: "深度统计",
  },
  {
    feature: "会员有效期",
    free: NOT_APPLICABLE,
    monthly: "按月",
    quarterly: "按季",
    yearly: "按年",
    lifetime: "永久终身",
  },
  // ── 2026-10-10 装回合伙人版列的推广类 4 行（2026-09-29 曾因合规删除）──────
  {
    feature: "专属邀请链接 / 二维码 / 海报",
    free: NOT_APPLICABLE,
    monthly: NOT_APPLICABLE,
    quarterly: NOT_APPLICABLE,
    yearly: NOT_APPLICABLE,
    lifetime: "尊享",
  },
  {
    feature: "首次付款佣金",
    free: NOT_APPLICABLE,
    monthly: NOT_APPLICABLE,
    quarterly: NOT_APPLICABLE,
    yearly: NOT_APPLICABLE,
    lifetime: `会员卡 ${commissionPercent(COMMISSION_RATE.subscription.first)} · 合伙人版 ${commissionPercent(COMMISSION_RATE.partner.first)}`,
  },
  {
    feature: "续费佣金",
    free: NOT_APPLICABLE,
    monthly: NOT_APPLICABLE,
    quarterly: NOT_APPLICABLE,
    yearly: NOT_APPLICABLE,
    lifetime: `会员卡 ${commissionPercent(COMMISSION_RATE.subscription.renewal)}（合伙人版无续签）`,
  },
  {
    feature: "收益提现",
    free: NOT_APPLICABLE,
    monthly: NOT_APPLICABLE,
    quarterly: NOT_APPLICABLE,
    yearly: NOT_APPLICABLE,
    lifetime: "全额提现至微信零钱",
  },
  {
    feature: "价格",
    free: "¥0",
    monthly: priceCell("monthly", "/月"),
    quarterly: priceCell("quarterly", "/季"),
    yearly: priceCell("yearly", "/年"),
    lifetime: priceCell("partner", ""),
  },
]

/**
 * 价格页对比表下方的一句说明。
 *
 * ⚠️ **2026-10-10 反向改动**：这句话此前是「推广权益与任何付费档无关：
 * 所有注册用户都可以免费加入推广计划」。现在推广权益回到合伙人版，
 * 该口径不再成立，故改写为区分「学习权益人人相同」与「推广为合伙人版专属」。
 *
 * 注意这里**不能**出现「赚钱 / 零风险 / 躺赚」类话术 ——
 * 见 docs/distribution-compliance.md §七 禁用词。
 */
export const COMPARISON_NOTE =
  "月卡 / 季卡 / 年卡的学习权益完全一致，只差时长与价格；合伙人版（¥699）在此基础上额外享有更高的 AI 口语额度与推广权益：专属邀请链接、按被推荐人实际付费金额计算的佣金，以及收益提现。"
