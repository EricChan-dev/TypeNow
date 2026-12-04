/**
 * POST /api/ai-talk/summary —— 一次对话结束后的结算报告。
 *
 * 独立端点而不是塞进 turn：结算只在用户点「结束/看报告」时调一次，
 * 而 turn 是每轮都调。合在一起会让每轮都多付一次「评分提示词」的钱。
 *
 * 失败时返回 ok:false + 空报告，客户端给一个本地兜底报告（见 useAiTalk 的
 * buildLocalSummary）—— 结算页本身不能因为模型抖动就白屏，用户已经练完了。
 */

import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { checkRateLimit, getClientIP } from "@/lib/rate-limit"
import { llmCall } from "@/lib/llm"
import { normalizeConfig } from "@/lib/ai-talk/catalog"
import {
  MAX_USER_CHARS,
  buildSummarySystemPrompt,
  buildSummaryUserPrompt,
  parseSummary,
} from "@/lib/ai-talk/prompt"
import type { TalkMessage } from "@/lib/ai-talk/types"

const MAX_HISTORY = 40

export async function POST(request: Request) {
  const session = await getSession()
  const userId = session?.userId ?? null
  const rate = userId
    ? checkRateLimit("ai-talk-summary-user", userId, 20, 3600_000)
    : checkRateLimit("ai-talk-summary-ip", getClientIP(request), 6, 3600_000)
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "rate_limited", message: "生成报告过于频繁，请稍后再试" },
      { status: 429 },
    )
  }

  let body: { config?: unknown; messages?: unknown }
  try {
    body = (await request.json()) as { config?: unknown; messages?: unknown }
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 })
  }

  const config = normalizeConfig(body.config)
  const messages: TalkMessage[] = Array.isArray(body.messages)
    ? (body.messages as TalkMessage[])
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string")
        .map((m) => ({ ...m, text: m.text.slice(0, MAX_USER_CHARS) }))
        .slice(-MAX_HISTORY)
    : []

  // 用户一句没说（只有开场白）时没有任何可评的内容，直接告知
  if (!messages.some((m) => m.role === "user" && m.text.trim().length > 0)) {
    return NextResponse.json({ ok: false, error: "no_user_turns" }, { status: 400 })
  }

  try {
    const raw = await llmCall({
      systemPrompt: buildSummarySystemPrompt(config),
      userMessage: buildSummaryUserPrompt(messages),
      // 评分要稳定：同一段对话两次评分不该差 20 分
      temperature: 0.3,
      feature: "ai-talk-summary",
      userId,
    })
    const summary = parseSummary(raw)
    if (!summary) {
      console.error("[api/ai-talk/summary] unparsable:", raw.slice(0, 200))
      return NextResponse.json({ ok: false, error: "ai_talk_unparsable" }, { status: 502 })
    }
    return NextResponse.json({ ok: true, summary })
  } catch (e) {
    console.error("[api/ai-talk/summary]", e)
    const upstream = e instanceof Error && e.message.startsWith("LLM API error")
    return NextResponse.json(
      { ok: false, error: upstream ? "ai_talk_upstream" : "ai_talk_failed" },
      { status: upstream ? 502 : 500 },
    )
  }
}
