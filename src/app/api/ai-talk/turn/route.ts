/**
 * POST /api/ai-talk/turn —— AI 口语对练的一轮。
 *
 * 两种用法（同一个端点，靠有没有 userText 区分）：
 *  · 不带 userText：生成开场白（用户刚进场景，不该看到空白页）；
 *  · 带 userText：用户说完一句，返回 AI 的回应 + 翻译 + 可说的话 + 纠错 + 目标进度。
 *
 * 为什么不复用 /api/chat：那个端点是「站内问答助手」，带知识库、反馈落库和额度扣减；
 * 这里是角色扮演陪练，提示词、输出结构、计费口径都不同。混在一起会让两边的
 * 系统提示词互相污染 —— 小咪的「只能依据站内手册回答」会直接把角色扮演掐死。
 */

import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { isProActive } from "@/lib/subscription"
import {
  aiTalkDailyLimit,
  aiTalkQuotaExhaustedMessage,
  membershipTier,
} from "@/lib/membership-benefits"
import {
  getUsedAiTalkToday,
  hasAiTalkConversation,
  recordAiTalkConversation,
} from "@/lib/ai-talk/quota"
import { llmCall } from "@/lib/llm"
import { normalizeConfig, getTopic, synthesizeTopic } from "@/lib/ai-talk/catalog"
import {
  MAX_USER_CHARS,
  buildOpeningUserPrompt,
  buildTurnSystemPrompt,
  buildTurnUserPrompt,
  parseTurnResult,
} from "@/lib/ai-talk/prompt"
import type { TalkGoalState, TalkMessage } from "@/lib/ai-talk/types"

/** 客户端传上来的历史条数上限（10 轮），超出截断 */
const MAX_HISTORY = 20

export interface TurnRequestBody {
  config?: unknown
  /** 历史消息（不含本次发言） */
  messages?: unknown
  /** 本次用户发言；缺省 = 请求开场白 */
  userText?: unknown
  /** 当前目标状态（客户端持有，服务端只做回填） */
  goals?: unknown
  /** 客户端生成的一局 id；用于额度去重与首轮判定 */
  conversationId?: unknown
}

function sanitizeMessages(raw: unknown): TalkMessage[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((m): m is Record<string, unknown> => !!m && typeof m === "object")
    .map((m) => ({
      id: typeof m.id === "string" ? m.id : "",
      role: m.role === "user" ? ("user" as const) : ("assistant" as const),
      text: typeof m.text === "string" ? m.text.slice(0, MAX_USER_CHARS) : "",
      translation: typeof m.translation === "string" ? m.translation : undefined,
      at: typeof m.at === "number" ? m.at : 0,
    }))
    .filter((m) => m.text.trim().length > 0)
    .slice(-MAX_HISTORY)
}

function sanitizeGoals(raw: unknown): TalkGoalState[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((g): g is Record<string, unknown> => !!g && typeof g === "object")
    .map((g, i) => ({
      id: typeof g.id === "string" && g.id ? g.id : `g${i + 1}`,
      label: typeof g.label === "string" ? g.label.slice(0, 120) : "",
      done: g.done === true,
    }))
    .filter((g) => g.label.length > 0)
}

export async function POST(request: Request) {
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  let body: TurnRequestBody
  try {
    body = (await request.json()) as TurnRequestBody
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 })
  }

  const config = normalizeConfig(body.config)
  const topic = config.customTopic ? synthesizeTopic(config.customTopic) : getTopic(config.topicId)
  const history = sanitizeMessages(body.messages)

  // 目标以客户端为准；客户端没传就用主题自带的三个（保证进度条永远有内容）
  const incomingGoals = sanitizeGoals(body.goals)
  const goals: TalkGoalState[] =
    incomingGoals.length > 0
      ? incomingGoals
      : topic.goals.map((label, i) => ({ id: `g${i + 1}`, label, done: false }))

  const rawUserText = typeof body.userText === "string" ? body.userText.trim() : ""
  const userText = rawUserText.slice(0, MAX_USER_CHARS)
  const isOpening = userText.length === 0

  // 只有「这一局的第一条用户发言」消耗额度；开场白和后续追问都不再计数。
  // 旧版 /ai-talk 独立页没有登录态，保持可用（不做额度）；/home 下必带 session。
  const session = await getSession()
  const userId = session?.userId ?? null
  const rawConversationId =
    typeof body.conversationId === "string" ? body.conversationId.trim() : ""
  const conversationId = /^[0-9a-f-]{16,36}$/i.test(rawConversationId)
    ? rawConversationId
    : crypto.randomUUID()
  const isFirstTurn =
    !isOpening && userId !== null && !history.some((m) => m.role === "user")

  if (isFirstTurn && userId) {
    const alreadyCounted = await hasAiTalkConversation(userId, conversationId)
    if (!alreadyCounted) {
      const [viewer] = await db
        .select({
          isPro: users.isPro,
          proExpires: users.proExpires,
          isPartner: users.isPartner,
          trialClaimedAt: users.trialClaimedAt,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
      const isPro = isProActive(viewer)
      // 三档取额度（免费 3 / 会员 30 / 合伙人 50），判定收敛在 membership-benefits
      const tier = membershipTier(isPro, Boolean(viewer?.isPartner))
      const limit = aiTalkDailyLimit(tier)
      const used = await getUsedAiTalkToday(userId)
      if (used >= limit) {
        return NextResponse.json(
          {
            error: "ai_talk_quota",
            code: "quota_exhausted",
            message: aiTalkQuotaExhaustedMessage(tier),
          },
          { status: 429 },
        )
      }
    }
  }

  try {
    const raw = await llmCall({
      systemPrompt: buildTurnSystemPrompt(config),
      userMessage: isOpening
        ? buildOpeningUserPrompt(goals)
        : buildTurnUserPrompt({ messages: history, userText, goals }),
      // 0.85：口语陪练要有点随机性，同一句话每次回应都一样会很假
      temperature: 0.85,
      feature: "ai-talk-turn",
      userId,
    })

    const result = parseTurnResult(raw, goals)

    // 成功后再落额度，失败（LLM 异常）不扣次数；唯一键保证重试同一局不重复。
    if (isFirstTurn && userId) {
      await recordAiTalkConversation({
        userId,
        conversationId,
        topicId: config.topicId,
        personaId: config.personaId,
        levelId: config.levelId,
      })
    }

    return NextResponse.json({ ok: true, result, opening: isOpening, conversationId })
  } catch (e) {
    console.error("[api/ai-talk/turn]", e)
    const upstream = e instanceof Error && e.message.startsWith("LLM API error")
    return NextResponse.json(
      { error: upstream ? "ai_talk_upstream" : "ai_talk_failed" },
      { status: upstream ? 502 : 500 },
    )
  }
}
