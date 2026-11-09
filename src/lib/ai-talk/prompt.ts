/**
 * AI 口语对练 —— 提示词构造与模型输出解析。
 *
 * 放在 lib 而不是写在 route 里，是为了能被 vitest 直接单元测试：
 * 这一层最容易出的问题不是「模型不聪明」，而是「解析器把模型返回的 JSON 读崩了」
 * 或「目标 id 对不上导致进度条永远不动」。两者都能用纯函数测出来，不必真调模型。
 */

import { getLevel, getPersona, getPurpose, getTopic, synthesizeTopic } from "./catalog"
import type { TalkConfig, TalkGoalState, TalkMessage, TalkSummary, TalkTurnResult } from "./types"

/** 送给模型的历史消息条数上限（10 轮），够维持上下文又不至于把成本顶上天 */
export const HISTORY_LIMIT = 10

/** 单条用户消息字符上限 */
export const MAX_USER_CHARS = 600

/**
 * 一轮对话的系统提示词。
 *
 * 关键约束（都不是随便写的）：
 *  · reply 必须是纯英文 —— 这是口语练习，模型用中文回复就失去了练习价值；
 *  · 一次只问一个问题 —— 实测多问题会让用户只答第一个，对话立刻塌掉；
 *  · 不替用户说完整答案 —— 考试目的下尤其致命，会把练习变成「复读」；
 *  · 纠错按难度分级 —— 入门级每轮纠错会把用户劝退（这个门槛在 A1 最常见）。
 */
export function buildTurnSystemPrompt(config: TalkConfig): string {
  const persona = getPersona(config.personaId)
  // 用户自定义场景优先：它没有预置 keyPhrases，提示词里让模型自己把场景立起来
  const topic = config.customTopic ? synthesizeTopic(config.customTopic) : getTopic(config.topicId)
  const level = getLevel(config.levelId)
  const purpose = getPurpose(config.purposeId)

  const correctionRule = {
    none: "不要纠正用户的错误，只用正确的说法自然重复一遍。",
    light: "只在影响理解时纠正，且每两轮最多一条；表述错误忽略。",
    normal: "每轮最多纠正一条最关键的错误（语法/用词/语序）。",
    strict: "每轮指出用户句子里最主要的 1~2 处问题，包括语法、用词和表达不地道之处。",
  }[level.correction]

  const goalList = topic.goals.map((g, i) => `${i + 1}. ${g}`).join("\n")

  // 体验开关：这些不是「更聪明的提示词」，是「把老师调成家长想要的样子」。
  // 默认 short + fluency 是给中小学生的：一句长回复会直接把孩子劝退。
  const lengthRule = {
    short: 'Keep "reply" to ONE short sentence, at most 10 words. A long reply kills the turn for a child.',
    normal: 'Keep "reply" to one or two sentences, at most 20 words.',
    long: 'You may use two or three sentences (up to 35 words) when the scene needs it.',
  }[config.replyLength]

  const focusRule = {
    fluency: "Focus on FLUENCY: keep the scene moving; let small mistakes go.",
    accuracy:
      "Focus on ACCURACY: when the learner makes a grammar or word-choice mistake, weave the correct form into your reply instead of lecturing.",
    pronunciation:
      'Focus on PRONUNCIATION: pick one word the learner just used that is often mispronounced, model it clearly inside your reply, and mention it in "tip" (Chinese).',
  }[config.focus]

  const offTopicRule = {
    pull: "If the learner goes off topic, react in one short clause, then gently bring them back to the scene.",
    follow: "If the learner goes off topic, follow them for at most two turns, then return to the scene.",
  }[config.offTopic]

  const courseRule = config.useCourse
    ? `Reuse the key phrases of this scene so the learner meets the same pattern twice:\n${topic.keyPhrases
        .map((k) => `- ${k.en}`)
        .join("\n")}`
    : ""

  const mistakeRule = config.useMistakes
    ? "If the learner got something wrong earlier in THIS conversation, ask a fresh question two turns later that makes them use it again. Never announce that you are re-testing."
    : ""

  return `You are ${persona.enName} (${persona.name}), an English conversation partner inside a Chinese learners' app.

## Who you are
${persona.style}

## The scene
You are practising "${topic.sceneEn}" with the learner. You play the other side of the conversation (staff, classmate, interviewer, etc.) — stay in character the whole time. Never mention that you are an AI or that this is practice.

## Learner level
${level.name}: ${level.rule}

## What this session is for
${purpose.name} — ${purpose.strategy}

## How to speak (set by the learner's parent)
${lengthRule}
${focusRule}
${offTopicRule}
${courseRule}
${mistakeRule}

## Conversation rules
1. "reply" MUST be natural spoken English only. Never Chinese in "reply".
2. Ask ONE question or make ONE invitation per turn. Never stack questions.
3. Do NOT write the learner's answer for them. React, then hand the turn back.
4. Keep the scene moving: introduce one new detail the learner must respond to.
5. If the learner writes Chinese, understand it, respond in simple English, and (when level allows) offer the English for what they wanted to say.
6. Never produce lists, grammar lectures, or bullet points inside "reply". It is speech.

## Correction rule
${correctionRule}

## Goals for this scene (used for progress tracking)
${goalList}

## Output format
Return ONE JSON object and nothing else:
{
  "reply": "your spoken English line",
  "translation": "中文翻译（口语化，别逐字直译）",
  "suggestions": ["一句学习者可以直接说的英文回应（口语、简短）", "另一句", "另一句"],
  "correction": { "original": "学习者原句里的问题片段", "fixed": "更自然的说法", "note": "中文说明，一句话" } | null,
  "goals_done": [本次对话中已经被学习者达成的目标序号，如 1、3；没达成就空数组],
  "phase": "start" | "middle" | "end",
  "tip": "给学习者的中文小贴士，一句话，可空"
}

Rules for the fields:
- "suggestions": exactly 3 short lines the learner could say next, at their level. They must be things a real person would say out loud, not textbook sentences.
- "phase": "start" for the first 2 learner turns, "middle" while the scene develops, "end" only when all goals are done AND the learner signals they are wrapping up. Never rush the ending just because several turns have passed — the learner decides when to stop, and there is no turn limit.
- "goals_done" MUST be an array of numbers referring to the goal list above, and only goals the learner actually demonstrated.
- "correction": null when there is nothing worth correcting.
- "tip": a short Chinese hint about phrasing/culture/pronunciation. Empty string if nothing useful.`
}

/** 一轮对话的用户侧输入：历史 + 当前发言 + 目标状态 */
export function buildTurnUserPrompt(input: {
  messages: TalkMessage[]
  userText: string
  goals: TalkGoalState[]
}): string {
  const history = input.messages.slice(-HISTORY_LIMIT)
  const transcript = history
    .map((m) => `${m.role === "user" ? "LEARNER" : "YOU"}: ${m.text}`)
    .join("\n")

  const goalState = input.goals.map((g, i) => `${i + 1}. ${g.label} — ${g.done ? "已完成" : "未完成"}`).join("\n")

  return `对话历史：
${transcript || "(还没有历史，这是第一轮)"}

学习者刚说：
${input.userText}

目标进度：
${goalState}

请以你的角色回一句英文，并按 JSON 格式返回。`
}

/** 首次进入场景时，让 AI 主动说第一句（不给用户空白页） */
export function buildOpeningUserPrompt(goals: TalkGoalState[]): string {
  const goalState = goals.map((g, i) => `${i + 1}. ${g.label}`).join("\n")
  return `学习者刚走进这个场景，还没开口。
请你以场景里对方的身份，主动说第一句英文，把对话自然地带起来（简短、可回应）。

本场景目标：
${goalState}

按 JSON 格式返回（"correction" 为 null，"goals_done" 为空数组，"phase" 为 "start"）。`
}

/* ────────────────────────────── 解析 ────────────────────────────── */

/**
 * 从模型输出里抠出 JSON。
 *
 * 为什么不能直接 JSON.parse：模型经常裹一层 ```json 围栏，或在 JSON 前后多写一句话。
 * 实测 deepseek-flash 在中文提示词下约 3% 的回合会出现围栏。这里依次尝试：
 * 直接解析 → 去掉围栏 → 截取第一个 { 到最后一个 } → 放弃。
 */
export function extractJson(raw: string): unknown | null {
  const text = raw.trim()
  const attempts: string[] = [text]
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fenced?.[1]) attempts.push(fenced[1].trim())
  const first = text.indexOf("{")
  const last = text.lastIndexOf("}")
  if (first !== -1 && last > first) attempts.push(text.slice(first, last + 1))

  for (const candidate of attempts) {
    try {
      return JSON.parse(candidate)
    } catch {
      // 继续尝试下一种
    }
  }
  return null
}

const asString = (v: unknown, fallback = ""): string => (typeof v === "string" ? v.trim() : fallback)

function asStringArray(v: unknown, max: number): string[] {
  if (!Array.isArray(v)) return []
  return v
    .filter((x): x is string => typeof x === "string")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, max)
}

/**
 * 把模型输出解析成 TalkTurnResult。
 *
 * 兜底策略：解析失败时**不报错**，把整段文本当成 reply 用 —— 用户至少能继续聊，
 * 比弹一个「AI 出错了」好。翻译/建议为空数组即可。
 */
export function parseTurnResult(raw: string, goals: TalkGoalState[]): TalkTurnResult {
  const parsed = extractJson(raw) as Record<string, unknown> | null
  if (!parsed) {
    return {
      reply: raw.trim(),
      translation: "",
      suggestions: [],
      correction: null,
      goals,
      phase: "middle",
      tip: "",
    }
  }

  // goals_done 是序号数组（1-based）。模型有时给 ["1","3"]，有时给 [1,3]，都要接住。
  const rawDone = Array.isArray(parsed.goals_done) ? parsed.goals_done : []
  const doneIdx = new Set(
    rawDone
      .map((x) => (typeof x === "number" ? x : typeof x === "string" ? Number(x) : NaN))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= goals.length),
  )

  const nextGoals = goals.map((g, i) => (doneIdx.has(i + 1) ? { ...g, done: true } : g))

  const rawCorrection = parsed.correction as Record<string, unknown> | null | undefined
  const correction =
    rawCorrection && typeof rawCorrection === "object" && asString(rawCorrection.fixed)
      ? {
          original: asString(rawCorrection.original),
          fixed: asString(rawCorrection.fixed),
          note: asString(rawCorrection.note),
        }
      : null

  const phaseRaw = asString(parsed.phase)
  const phase = phaseRaw === "start" || phaseRaw === "end" ? phaseRaw : "middle"

  return {
    reply: asString(parsed.reply) || raw.trim(),
    translation: asString(parsed.translation),
    suggestions: asStringArray(parsed.suggestions, 3),
    correction,
    goals: nextGoals,
    phase,
    tip: asString(parsed.tip),
  }
}

/* ────────────────────────────── 结算 ────────────────────────────── */

export function buildSummarySystemPrompt(config: TalkConfig): string {
  // 用户自定义场景优先：它没有预置 keyPhrases，提示词里让模型自己把场景立起来
  const topic = config.customTopic ? synthesizeTopic(config.customTopic) : getTopic(config.topicId)
  const level = getLevel(config.levelId)
  const purpose = getPurpose(config.purposeId)
  return `你是英语口语教练。请给这次「${topic.name}」对话练习写一份结算报告。

学习者水平：${level.name}
练习目的：${purpose.name}

评分标准（0-100）：
- 表达完整度：是否把场景里的关键信息说清楚（40 分）
- 语言准确度：语法、用词是否正确（30 分）
- 互动质量：是否回应对方、是否主动推进（30 分）

只依据对话记录评分，不要客套。优点与待改进各 2~3 条，必须具体到句子或用法，不要写「继续努力」这类空话。
"phrases" 给 3 条这次对话里值得记住的英文表达（带中文）。

返回 ONE JSON object:
{"score": 0-100, "verdict": "一句话中文总评", "strengths": ["..."], "improvements": ["..."], "phrases": [{"en":"...","zh":"..."}]}`
}

export function buildSummaryUserPrompt(messages: TalkMessage[]): string {
  const transcript = messages
    .map((m) => `${m.role === "user" ? "LEARNER" : "YOU"}: ${m.text}`)
    .join("\n")
  return `对话记录：\n${transcript || "(无)"}\n\n请输出结算报告 JSON。`
}

export function parseSummary(raw: string): TalkSummary | null {
  const parsed = extractJson(raw) as Record<string, unknown> | null
  if (!parsed) return null

  const scoreRaw = typeof parsed.score === "number" ? parsed.score : Number(parsed.score)
  const score = Number.isFinite(scoreRaw) ? Math.max(0, Math.min(100, Math.round(scoreRaw))) : 0

  const phrases = Array.isArray(parsed.phrases)
    ? parsed.phrases
        .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
        .map((p) => ({ en: asString(p.en), zh: asString(p.zh) }))
        .filter((p) => p.en)
        .slice(0, 4)
    : []

  const verdict = asString(parsed.verdict)
  if (!verdict && score === 0) return null

  return {
    score,
    verdict: verdict || "本次练习已完成。",
    strengths: asStringArray(parsed.strengths, 4),
    improvements: asStringArray(parsed.improvements, 4),
    phrases,
  }
}
