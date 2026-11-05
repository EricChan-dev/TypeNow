/**
 * AI 口语对练 —— 模型不可用时的本地兜底。
 *
 * 为什么需要：这套功能的所有「智能」都在一次 LLM 调用上。模型超时、额度耗尽、
 * 上游 5xx 时如果直接白屏，用户练到一半的对话就断了。这里给两件事兜底：
 *  · 开场白：直接用目录里的静态句子，进场景永远有话说；
 *  · 结算报告：按「轮数 + 目标完成度」给一个诚实的粗略评分，并明示这是离线估算。
 *
 * 兜底绝不能伪装成 AI 输出 —— 结算页会带 offline 标记，UI 上写清「离线估算」。
 */

import { buildOpeningLine, getPersona, getTopic } from "./catalog"
import type { TalkConfig, TalkGoalState, TalkMessage, TalkSummary, TalkTurnResult } from "./types"

/** 本地开场白（与 API 返回同构，直接塞进消息流） */
export function buildLocalTurn(config: TalkConfig, goals: TalkGoalState[]): TalkTurnResult {
  const persona = getPersona(config.personaId)
  const topic = getTopic(config.topicId)
  return {
    reply: buildOpeningLine(topic, { id: config.levelId } as never, persona),
    translation: `嗨，我是${persona.name}。今天我们来练「${topic.name}」。准备好了吗？`,
    suggestions: topic.keyPhrases.slice(0, 3).map((p) => p.en),
    correction: null,
    goals,
    phase: "start",
    tip: `网络不太顺，先用离线开场白开始。你可以照着下面的句子说一句试试。`,
  }
}

/**
 * 离线结算：轮数与目标完成度各占一半权重。
 *
 * 刻意不给高分：离线时没有任何语言质量信息，虚高的分数会误导用户。
 * 只拒绝「没说过话也算完成」——没有用户发言时调用方不会走到这里。
 */
export function buildLocalSummary(messages: TalkMessage[], goals: TalkGoalState[]): TalkSummary {
  const userTurns = messages.filter((m) => m.role === "user" && m.text.trim().length > 0)
  const rounds = userTurns.length
  const doneGoals = goals.filter((g) => g.done).length
  const goalRatio = goals.length > 0 ? doneGoals / goals.length : 0

  // 4 轮打满「开口分」，目标完成度占另一半
  const volumeScore = Math.min(50, Math.round((rounds / 4) * 50))
  const score = Math.max(10, Math.min(95, volumeScore + Math.round(goalRatio * 45)))

  const longest = userTurns.reduce((best, m) => (m.text.length > best.length ? m.text : best), "")

  return {
    score,
    verdict: `本次完成 ${rounds} 轮对话，达成 ${doneGoals}/${goals.length} 个场景目标。这是离线估算，网络恢复后可重新结算获得逐句点评。`,
    strengths: [
      rounds >= 3 ? `连续开口 ${rounds} 轮，对话没有中断` : "已经迈出开口这一步",
      doneGoals > 0 ? `完成了 ${doneGoals} 个场景目标` : "围绕场景做了尝试",
    ],
    improvements: [
      "下次可以主动多问一句，把对话往前推",
      longest ? `最长一句是「${longest.slice(0, 40)}」，试着用连接词把它说完整` : "试着一次说两句，而不是单词作答",
    ],
    phrases: [],
  }
}
