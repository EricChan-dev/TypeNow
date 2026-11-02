import { NextResponse } from "next/server"
import { and, eq, inArray, isNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { incubatorProjects, sentences as officialSentences, wordDictionaryCache } from "@/lib/db/schema"
import type { StudioSentenceDraft } from "@/lib/db/schema"
import { hasStudioAccess } from "@/lib/studio-auth"
import {
  finishJob,
  projectBudget,
  startJob,
  studioTokenBudget,
  usageAccumulator,
} from "@/lib/studio-jobs"
import { needsBudgetConfirm } from "@/lib/studio-cost"
import { repairStudioSentences } from "@/lib/studio"
import {
  applyMerge,
  applySplit,
  planMerges,
  planSplits,
  SPLIT_LONGER_THAN,
} from "@/lib/studio-split"
import {
  applyDictionaryFill,
  mergeRepairResults,
  normalizeSentenceKey,
  normalizeWordKey,
  pickRepairIndexes,
  repairStats,
  REPAIR_MAX_SENTENCES,
  type DictEntry,
  type RepairResult,
  type RepairScope,
  type RepairSentence,
} from "@/lib/studio-repair"

/**
 * 孵化间：批量修复（设计稿 §7 / 2026-11）。
 *
 * 两种动作，成本边界完全不同，所以分成两个 action 而不是一个"智能修复"：
 *
 *   dictionary —— 只查 `word_dictionary_cache`，**0 次 LLM**，即时返回；
 *   ai         —— 对选中的句子重跑「翻译 + 词析」，走 LLM，有硬上限。
 *
 * 三条成本闸：
 *   1. 单次最多 `REPAIR_MAX_SENTENCES` 句（超出的返回 remaining，让用户自己再点）；
 *   2. 先查官方 75 万句的同句缓存，命中即 0 成本；
 *   3. 调用的 feature 固定为 `studio_repair`，成本看板能单独看这一项。
 *
 * 只允许 `draft` / `rejected`：审核中改内容会让审核员看到的东西和提交时不一致，
 * 已上架则必须走"新建项目"（与 PATCH 同一口径）。
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

interface RepairBody {
  /**
   * dictionary  补音标/词性（查词库，0 成本）
   * ai          重跑翻译 + 词析（LLM）
   * split       拆分长句（规则，0 成本）
   * merge       合并碎句（规则，0 成本）
   */
  action?: "dictionary" | "ai" | "split" | "merge"
  scope?: RepairScope
  /**
   * 超预算后的**二次确认**（设计稿 §6「超了必须人工确认才能继续」）。
   * 前端在收到 409 `budget_exceeded` 后，让用户再点一次并带上它。
   */
  force?: boolean
}

/** 词库里的词性是中英混用的源数据（"noun"/"verb"），统一下来给中文课程用。 */
const POS_EN_TO_ZH: Record<string, string> = {
  noun: "名词",
  verb: "动词",
  adjective: "形容词",
  adverb: "副词",
  pronoun: "代词",
  preposition: "介词",
  conjunction: "连词",
  numeral: "数词",
  article: "冠词",
  interjection: "感叹词",
  determiner: "限定词",
  auxiliary: "助动词",
}

function toRepairSentences(raw: unknown): RepairSentence[] {
  const list = Array.isArray(raw) ? (raw as StudioSentenceDraft[]) : []
  return list.map((s) => ({
    english: String(s.english ?? ""),
    chinese: String(s.chinese ?? ""),
    difficulty: Number(s.difficulty) || 1,
    words: Array.isArray(s.words)
      ? s.words.map((w) => ({
          english: String(w.english ?? ""),
          chinese: String(w.chinese ?? ""),
          phonetic: String(w.phonetic ?? ""),
          pos: String(w.pos ?? ""),
        }))
      : [],
  }))
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const access = await hasStudioAccess()
  if (!access) return NextResponse.json({ error: "无权限" }, { status: 403 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await ctx.params
  const [row] = await db
    .select()
    .from(incubatorProjects)
    .where(and(eq(incubatorProjects.id, id), eq(incubatorProjects.ownerId, access.userId)))
    .limit(1)
  if (!row) return NextResponse.json({ error: "项目不存在" }, { status: 404 })
  if (row.status !== "draft" && row.status !== "rejected") {
    return NextResponse.json({ error: "该项目当前不可编辑" }, { status: 409 })
  }

  const body = (await request.json().catch(() => ({}))) as RepairBody
  const action = body.action
  if (action !== "dictionary" && action !== "ai" && action !== "split" && action !== "merge") {
    return NextResponse.json(
      { error: "action 必须是 dictionary、ai、split 或 merge" },
      { status: 400 },
    )
  }

  const before = toRepairSentences(row.sentencesJson)
  if (before.length === 0) {
    return NextResponse.json({ error: "草稿里还没有句子" }, { status: 422 })
  }

  // ── 免费的：结构修复（拆长句 / 合碎句，纯规则）────────────────────────
  if (action === "split" || action === "merge") {
    // 两个动作的计划形状不同（split 是"一句切成几段"、merge 是"哪两句并"），
    // 分开算、分开应用；下面只共用"写库 + 回包"那段。
    const splitPlans = action === "split" ? planSplits(before) : []
    const mergePlans = action === "merge" ? planMerges(before) : []
    const planCount = action === "split" ? splitPlans.length : mergePlans.length
    if (planCount === 0) {
      return NextResponse.json({
        ok: true,
        sentences: before,
        changed: 0,
        message:
          action === "split"
            ? `没有超过 ${SPLIT_LONGER_THAN} 词且能按标点拆开的长句`
            : "没有可以合并的碎片（碎片指没有句末标点的半句）",
      })
    }

    /*
      两个动作都直接写库并回传整份句子：
      · 拆分后半句中文为空，紧接着就该跑「AI 补齐」，所以不能让用户再手动保存；
      · 合并会减少句数，sentenceCount 必须同步。
    */
    // 拆分会留下空中文（后半句无法机械对齐），合并不会 —— 结果形状在这里统一
    const applied =
      action === "split"
        ? applySplit(before, splitPlans)
        : { ...applyMerge(before, mergePlans), emptyChinese: 0 }
    const emptyChinese = applied.emptyChinese

    await db
      .update(incubatorProjects)
      .set({
        sentencesJson: applied.sentences as unknown as StudioSentenceDraft[],
        sentenceCount: applied.sentences.length,
        status: row.status === "rejected" ? "draft" : row.status,
      })
      .where(eq(incubatorProjects.id, id))

    return NextResponse.json({
      ok: true,
      sentences: applied.sentences,
      changed: applied.changed,
      emptyChinese,
      sentenceCount: applied.sentences.length,
      message:
        action === "split"
          ? `已拆分 ${applied.changed} 句，新增 ${applied.sentences.length - before.length} 句${
              emptyChinese > 0 ? `；其中 ${emptyChinese} 句缺少中文，建议点「AI 补齐词表」` : ""
            }`
          : `已合并 ${applied.changed} 处碎片，现在共 ${applied.sentences.length} 句`,
    })
  }

  // ── 免费的：查词库补音标 / 词性 ───────────────────────────────────────
  if (action === "dictionary") {
    const stats = repairStats(before)
    if (stats.missingPhonetic === 0 && stats.missingPos === 0) {
      return NextResponse.json({
        ok: true,
        sentences: before,
        filledPhonetic: 0,
        filledPos: 0,
        missing: 0,
        message: "词表已经完整，没有需要补的",
      })
    }

    // 只查真正缺的词（去重后一次 IN 查询，避免按句循环打库）
    const wanted = new Set<string>()
    for (const s of before) {
      for (const w of s.words) {
        if (!w.phonetic || !w.pos) {
          const key = normalizeWordKey(w.english)
          if (key) wanted.add(key)
        }
      }
    }
    const keys = [...wanted].slice(0, 500)
    const dict: Record<string, DictEntry> = {}
    if (keys.length > 0) {
      const rows = await db
        .select({
          word: wordDictionaryCache.word,
          phonetic: wordDictionaryCache.phonetic,
          phoneticUk: wordDictionaryCache.phoneticUk,
          pos: wordDictionaryCache.pos,
        })
        .from(wordDictionaryCache)
        .where(inArray(wordDictionaryCache.word, keys))
      for (const r of rows) {
        const rawPos = Array.isArray(r.pos) && r.pos.length > 0 ? r.pos[0]?.pos ?? "" : ""
        dict[normalizeWordKey(r.word)] = {
          phonetic: (r.phonetic || r.phoneticUk || "").trim() || undefined,
          pos: POS_EN_TO_ZH[rawPos.toLowerCase()] ?? undefined,
        }
      }
    }

    const filled = applyDictionaryFill(before, dict)
    const afterStats = repairStats(filled.sentences)
    const missing = afterStats.missingPhonetic + afterStats.missingPos

    await db
      .update(incubatorProjects)
      .set({
        sentencesJson: filled.sentences as unknown as StudioSentenceDraft[],
        status: row.status === "rejected" ? "draft" : row.status,
      })
      .where(eq(incubatorProjects.id, id))

    return NextResponse.json({
      ok: true,
      sentences: filled.sentences,
      filledPhonetic: filled.filledPhonetic,
      filledPos: filled.filledPos,
      missing,
      message:
        filled.filledPhonetic + filled.filledPos > 0
          ? `已补 ${filled.filledPhonetic} 个音标、${filled.filledPos} 个词性`
          : "词库里没有这些词，可以用「AI 补齐」",
    })
  }

  // ── 花钱的：AI 重跑翻译 + 词析 ─────────────────────────────────────────
  const scope: RepairScope = body.scope === "all" || body.scope === "issues" ? body.scope : "gaps"
  const { indexes, remaining } = pickRepairIndexes(before, scope)
  if (indexes.length === 0) {
    return NextResponse.json({
      ok: true,
      sentences: before,
      changed: 0,
      cached: 0,
      llmCalls: 0,
      remaining: 0,
      message: "没有需要修的句子",
    })
  }

  /*
    先查同句缓存：官方 75 万句里重复率不低，命中一句就省一次调用。
    只做**原文精确匹配**（大小写/标点差异不命中）—— 把归一化匹配下推到 SQL 需要
    额外的生成列与索引，属于另一件事；这里的下限已经能覆盖"同一批句子被反复导入"。
  */
  const results: RepairResult[] = []
  const cachedByIndex = new Map<number, RepairResult>()
  const rawList = indexes.map((i) => before[i].english.trim())
  const cachedRows = await db
    .select({
      english: officialSentences.english,
      chinese: officialSentences.chinese,
      words: officialSentences.words,
    })
    .from(officialSentences)
    .where(
      and(
        inArray(officialSentences.english, rawList),
        isNull(officialSentences.deletedAt),
      ),
    )
    .limit(rawList.length * 2)

  if (cachedRows.length > 0) {
    const byKey = new Map<string, (typeof cachedRows)[number]>()
    for (const r of cachedRows) {
      const key = normalizeSentenceKey(r.english)
      if (!byKey.has(key)) byKey.set(key, r)
    }
    for (const i of indexes) {
      const hit = byKey.get(normalizeSentenceKey(before[i].english))
      if (!hit) continue
      const words = Array.isArray(hit.words)
        ? (hit.words as Array<Record<string, unknown>>).map((w) => ({
            english: String(w.english ?? ""),
            chinese: String(w.chinese ?? ""),
            phonetic: String(w.phonetic ?? ""),
            pos: String(w.pos ?? ""),
          }))
        : []
      const result: RepairResult = { index: i, chinese: hit.chinese ?? "", words }
      cachedByIndex.set(i, result)
      results.push(result)
    }
  }

  const needAi = indexes.filter((i) => !cachedByIndex.has(i))

  /*
    预算闸（设计稿 §6）：先把「已经花了多少」算出来，再决定这次要不要问人。
    只挡花钱的动作 —— 查词库/拆句/合句不花 token，拿预算挡它们只会让人困惑。
  */
  if (needAi.length > 0) {
    const { usage, budget, state } = await projectBudget(id)
    if (needsBudgetConfirm("ai", state) && body.force !== true) {
      return NextResponse.json(
        {
          error: `本课 AI 预算已用尽（${usage.tokensIn + usage.tokensOut} / ${budget} tokens），确认后仍可继续`,
          code: "budget_exceeded",
          usage,
          budget,
        },
        { status: 409 },
      )
    }
  }

  let llmCalls = 0
  const usageAcc = usageAccumulator()
  let jobId: string | null = null
  if (needAi.length > 0) {
    jobId = await startJob(id, "repair")
    try {
      const out = await repairStudioSentences(
        needAi.map((i) => ({ index: i, english: before[i].english.trim() })),
        { feature: "studio_repair", userId: access.userId, onUsage: usageAcc.onUsage },
      )
      llmCalls = out.llmCalls
      // 只收我们主动请求过的 index：模型若自作主张多返回，直接丢掉
      const allowed = new Set(needAi)
      results.push(...out.results.filter((r) => allowed.has(r.index)))
    } catch (err) {
      const msg = err instanceof Error ? err.message : "AI 修复失败"
      await finishJob(jobId, { ...usageAcc.result, error: msg })
      const unconfigured = /not configured/i.test(msg)
      return NextResponse.json(
        { error: unconfigured ? "AI 服务未配置，补音标/词性仍可用" : msg, code: unconfigured ? "unconfigured" : undefined },
        { status: unconfigured ? 503 : 502 },
      )
    }
    await finishJob(jobId, usageAcc.result)
  }

  const merged = mergeRepairResults(before, results)

  await db
    .update(incubatorProjects)
    .set({
      sentencesJson: merged.sentences as unknown as StudioSentenceDraft[],
      status: row.status === "rejected" ? "draft" : row.status,
      // 累计调用次数：项目页显示"AI 调用 N 次"，成本可追溯
      llmCalls: (row.llmCalls ?? 0) + llmCalls,
    })
    .where(eq(incubatorProjects.id, id))

  const after = await projectBudget(id)

  return NextResponse.json({
    ok: true,
    sentences: merged.sentences,
    changed: merged.changed,
    cached: cachedByIndex.size,
    llmCalls,
    remaining,
    max: REPAIR_MAX_SENTENCES,
    usage: after.usage,
    budget: studioTokenBudget(),
    message:
      merged.changed > 0
        ? `已修复 ${merged.changed} 句（缓存命中 ${cachedByIndex.size} 句，AI 调用 ${llmCalls} 次）${
            remaining > 0 ? `，还有 ${remaining} 句未处理，可再点一次` : ""
          }`
        : "没有产生改动",
  })
}
