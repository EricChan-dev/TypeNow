/**
 * 微信客服里「回什么」—— 复用站内小咪的手册，换一套更短的规矩。
 *
 * 与站内小咪（api/chat）的差别，都是为了「微信里只有一条纯文本气泡」：
 *   · 不带 markdown（微信文本消息不渲染 **加粗** 和列表符号，只会显示成星号）；
 *   · 更短（默认 120 字以内，超了用户要划三屏）；
 *   · 不能给按钮，所以「去哪点」必须写成一句能照做的话；
 *   · 没有登录态，看不到用户是谁、还剩几次 —— 不能答账户相关的具体数值。
 *
 * 事实仍然只有一个来源：`lib/site-knowledge`（价格、额度都从业务常量生成）。
 * 手册里没有的，一律引导人工，绝不编。
 */

import { llmCall } from "@/lib/llm"
import { renderSiteKnowledge, selectSiteKnowledge } from "@/lib/site-knowledge"
import { BRAND } from "@/lib/brand"

/**
 * 命中这些词直接走人工，不问模型。
 *
 * 为什么用关键词而不是让模型判断：退款、发票、投诉这类一旦答错就是承诺，
 * 而模型在「客服人设」下天生倾向于答应用户。硬拦截比提示词可靠。
 */
const ESCALATE_KEYWORDS = [
  "退款", "退费", "退钱", "发票", "开发票",
  "投诉", "举报", "起诉", "律师", "报警", "诈骗",
  "重复扣", "扣了两次", "没到账", "充值没", "付不了", "支付失败",
  "注销账号", "封号", "解封", "人工", "转人工", "找人工",
]

/** 单用户回复频率上限：10 分钟内 8 条。防的是「机器人自己和自己聊」与刷屏。 */
const RATE_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT = 8

const hits = new Map<string, number[]>()

export function isRateLimited(externalUserId: string, now = Date.now()): boolean {
  const recent = (hits.get(externalUserId) ?? []).filter((t) => now - t < RATE_WINDOW_MS)
  if (recent.length >= RATE_LIMIT) {
    hits.set(externalUserId, recent)
    return true
  }
  recent.push(now)
  hits.set(externalUserId, recent)
  // 顺手清理，避免 Map 无限增长（客服量级下这就是几百个 key）
  if (hits.size > 500) {
    for (const [k, v] of hits) {
      if (v.every((t) => now - t > RATE_WINDOW_MS)) hits.delete(k)
    }
  }
  return false
}

export function shouldEscalate(message: string): boolean {
  const m = message.toLowerCase()
  return ESCALATE_KEYWORDS.some((k) => m.includes(k))
}

/** 没配 LLM、或模型调用失败时的兜底：不装作答上了，直接给能走通的人工入口。 */
export const FALLBACK_REPLY =
  "这条我暂时答不好，别耽误你 —— 在会话里点「转人工」由同事接着看，" +
  "或到 typenow.cn 首页右上角「联系我们」扫码。"

export const HUMAN_HINT =
  "需要人工的话，在会话里点「转人工」，或到 typenow.cn 首页「联系我们」扫码，同事会接手。"

const SYSTEM_PROMPT = `你是「${BRAND.nameZh}」（TypeNow，中译英打字练习网站）的微信客服助手。

规矩：
1. 只依据下面的【站内手册】回答产品、价格、额度、课程、进度类问题；手册里没有的，
   直接说「这个我不确定」，并用一句话给出人工入口，不要猜。
2. 价格、额度、天数一律照手册说，不四舍五入、不承诺优惠何时结束。
3. 不承诺退款、赔偿、发票、账号合并 —— 这类一律请用户找人工。
4. 用户在微信里，看不到网页按钮，所以「去哪点」要写成能照做的一句话
   （例如「登录 typenow.cn，左侧菜单点『我的课程』」）。
5. 纯文本回复：不要 markdown、不要表格、不要编号符号堆叠，最多 120 字，
   语气像同事回消息，不要客服腔（"亲爱的用户"这种）。
6. 用户说「人工」「投诉」时，只回一句人工入口，不要继续解释。

【站内手册】
{{KNOWLEDGE}}`

export interface KfReply {
  text: string
  escalate: boolean
}

/**
 * 生成一条回复。永不抛错 —— 客服链路里，抛错等于用户收不到任何消息。
 */
export async function buildKfReply(input: {
  message: string
  externalUserId: string
}): Promise<KfReply> {
  if (shouldEscalate(input.message)) {
    return {
      text: `收到，这就帮你转同事。${HUMAN_HINT}`,
      escalate: true,
    }
  }

  if (isRateLimited(input.externalUserId)) {
    return {
      text: `消息有点密，我先歇一下。${HUMAN_HINT}`,
      escalate: true,
    }
  }

  const knowledge = selectSiteKnowledge(input.message, 4)
  const systemPrompt = SYSTEM_PROMPT.replace("{{KNOWLEDGE}}", renderSiteKnowledge(knowledge))

  try {
    const text = await llmCall({
      systemPrompt,
      userMessage: input.message,
      temperature: 0.3,
      feature: "wechat_kf",
    })
    const trimmed = text.trim().slice(0, 900)
    if (!trimmed) return { text: FALLBACK_REPLY, escalate: true }
    return { text: trimmed, escalate: false }
  } catch (e) {
    console.error("[wechat-kf] 生成回复失败:", e)
    return { text: FALLBACK_REPLY, escalate: true }
  }
}
